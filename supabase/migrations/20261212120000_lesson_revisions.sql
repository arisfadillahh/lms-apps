begin;
set local lock_timeout = '5s';

-- History references stable UUIDs even when the catalog entry is later archived.
create table public.lesson_revisions (
  revision bigint generated always as identity primary key,
  source text not null check (source in ('lesson_templates','class_lessons','ekskul_lessons')),
  source_id uuid not null,
  session_id uuid,
  content jsonb not null,
  recorded_at timestamptz not null default clock_timestamp()
);
alter table public.lesson_revisions enable row level security;
revoke all on public.lesson_revisions from public, anon, authenticated, service_role;
grant select on public.lesson_revisions to service_role;
create index lesson_revision_source on public.lesson_revisions(source, source_id, revision desc);
create index lesson_revision_session on public.lesson_revisions(session_id, revision desc) where session_id is not null;

create function public.record_lesson_revision() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (to_jsonb(old) - 'updated_at' - 'unlock_at') =
                          (to_jsonb(new) - 'updated_at' - 'unlock_at') then
    return new;
  end if;
  insert into public.lesson_revisions(source, source_id, session_id, content)
    values(tg_table_name, new.id, (to_jsonb(new)->>'session_id')::uuid, to_jsonb(new));
  return new;
end $$;
revoke execute on function public.record_lesson_revision() from public, anon, authenticated;
create trigger record_template_revision after insert or update on public.lesson_templates
  for each row execute function public.record_lesson_revision();
create trigger record_ekskul_revision after insert or update on public.ekskul_lessons
  for each row execute function public.record_lesson_revision();
create trigger record_class_revision after insert or update on public.class_lessons
  for each row execute function public.record_lesson_revision();

-- Baseline existing rows as they are. Do not reconcile them with today's catalog.
insert into public.lesson_revisions(source, source_id, session_id, content)
select 'class_lessons', id, session_id, to_jsonb(cl) from public.class_lessons cl
union all select 'lesson_templates', id, null, to_jsonb(t) from public.lesson_templates t
union all select 'ekskul_lessons', id, null, to_jsonb(e) from public.ekskul_lessons e;

create function public.guard_lesson_assignment() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.session_id is not null then
    if (old.class_block_id, old.lesson_template_id, old.title, old.order_index, old.summary, old.make_up_instructions)
       is distinct from
       (new.class_block_id, new.lesson_template_id, new.title, new.order_index, new.summary, new.make_up_instructions) then
      raise exception 'Scheduled content is pinned. Preview the new plan first.';
    end if;
    if old.session_id is distinct from new.session_id and exists (
      select 1 from public.sessions s where s.id=old.session_id and s.status='COMPLETED'
    ) then raise exception 'Completed lesson is locked'; end if;
  end if;
  if new.session_id is not null and not exists (
    select 1 from public.sessions s join public.class_blocks b on b.class_id=s.class_id
    where s.id=new.session_id and b.id=new.class_block_id
  ) then raise exception 'Lesson and session belong to different classes'; end if;
  return new;
end $$;
create trigger guard_lesson_assignment before insert or update on public.class_lessons
  for each row execute function public.guard_lesson_assignment();

create function public.sync_lesson_unlock() returns trigger
language plpgsql set search_path = '' as $$
begin
  update public.class_lessons set unlock_at = new.date_time where session_id = new.id;
  return new;
end $$;
create trigger sync_lesson_unlock after update of date_time on public.sessions
  for each row when (old.date_time is distinct from new.date_time)
  execute function public.sync_lesson_unlock();

-- Lock and compare the entire reviewed window before moving the first lesson.
create function public.apply_lesson_plan(p_class uuid, p_plan jsonb)
returns integer language plpgsql set search_path = '' as $$
declare
  item record;
  assigned integer;
begin
  if jsonb_typeof(p_plan) is distinct from 'array' or jsonb_array_length(p_plan)=0 then
    raise exception 'Empty plan';
  end if;
  perform 1 from public.classes where id=p_class for update;
  for item in select * from jsonb_to_recordset(p_plan) as x(
    sid uuid, at_time timestamptz, previous uuid, lesson uuid, title text, template uuid, revision jsonb
  ) order by at_time, sid loop
    perform 1 from public.sessions where id=item.sid and class_id=p_class
      and date_time=item.at_time and status='SCHEDULED' and date_time>now() for update;
    if not found then raise exception 'Session changed'; end if;
    if item.previous is distinct from (select id from public.class_lessons where session_id=item.sid for update) then
      raise exception 'Assignment changed';
    end if;
    perform 1 from public.class_lessons cl join public.class_blocks b on cl.class_block_id=b.id
      where cl.id=item.lesson and b.class_id=p_class and cl.title=item.title
      and cl.lesson_template_id=item.template
      and (cl.session_id is null or cl.session_id in (select (v->>'sid')::uuid from jsonb_array_elements(p_plan) v))
      for update of cl;
    if not found then raise exception 'Lesson changed'; end if;
    if item.revision is not null then
      perform 1 from public.lesson_templates t where t.id=item.template and not t.is_archived
        and to_jsonb(t) @> item.revision for share;
      if not found then raise exception 'Catalog changed'; end if;
    end if;
  end loop;
  update public.class_lessons set session_id=null, unlock_at=null
    where session_id in (select (v->>'sid')::uuid from jsonb_array_elements(p_plan) v);
  update public.class_lessons cl set session_id=x.sid, unlock_at=x.at_time,
    title=case when x.revision is null then cl.title else x.new_title end,
    summary=case when x.revision is null then cl.summary else x.revision->>'summary' end,
    slide_url=case when x.revision is null then cl.slide_url else x.revision->>'slide_url' end,
    make_up_instructions=case when x.revision is null then cl.make_up_instructions else x.revision->>'make_up_instructions' end,
    coach_example_url=case when x.revision is null then cl.coach_example_url else x.revision->>'example_url' end,
    coach_example_storage_path=case when x.revision is null then cl.coach_example_storage_path else x.revision->>'example_storage_path' end
    from jsonb_to_recordset(p_plan) as x(sid uuid, at_time timestamptz, lesson uuid, new_title text, revision jsonb)
    where cl.id=x.lesson and cl.session_id is null;
  get diagnostics assigned = row_count;
  if assigned <> jsonb_array_length(p_plan) then raise exception 'Incomplete plan'; end if;
  return assigned;
end $$;
revoke all on function public.apply_lesson_plan(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.apply_lesson_plan(uuid,jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
