begin;

alter table public.users
  drop constraint coach_notification_preferences_valid,
  add constraint coach_notification_preferences_valid check (
    jsonb_typeof(coach_notification_preferences) = 'object'
    and coach_notification_preferences - array[
      'scheduleChanges', 'substitute', 'classTransfers', 'trial', 'extraClass', 'reportRevision',
      'payroll', 'activityReview', 'attendanceCorrection', 'broadcast'
    ] = '{}'::jsonb
    and not jsonb_path_exists(coach_notification_preferences, '$.* ? (@.type() != "boolean")')
  );

create table public.extra_class_coach_push_queue (
  notification_id uuid primary key references public.notifications(id) on delete cascade,
  booking_id uuid not null references public.extra_class_bookings(id) on delete cascade,
  queued_at timestamptz not null default now()
);

create index extra_class_coach_push_queue_booking on public.extra_class_coach_push_queue (booking_id);
create index extra_class_coach_push_queue_queued on public.extra_class_coach_push_queue (queued_at, notification_id);
alter table public.extra_class_coach_push_queue enable row level security;
revoke all on public.extra_class_coach_push_queue from public, anon, authenticated;
grant select, insert, delete on public.extra_class_coach_push_queue to service_role;
grant update (queued_at) on public.extra_class_coach_push_queue to service_role;

create function public.extra_class_enqueue_coach_notification(p_booking uuid)
returns void language sql set search_path = '' as $$
  with created as (
    insert into public.notifications (user_id, title, message, type, category, action_url, dedupe_key)
    select slot.coach_id,
      case when b.status = 'BOOKED' then 'Peserta baru Extra Class' else 'Peserta membatalkan Extra Class' end,
      case when b.status = 'BOOKED' then 'Pendaftaran untuk ' else 'Pembatalan untuk ' end
        || to_char(slot.starts_at at time zone 'Asia/Jakarta', 'DD/MM/YYYY HH24:MI')
        || ' WIB. Lihat daftar peserta di LMS.',
      case when b.status = 'BOOKED' then 'EXTRA_CLASS_BOOKED' else 'EXTRA_CLASS_BOOKING_CANCELLED' end,
      'SCHEDULE', '/coach/extra-class/' || slot.id, 'extra-class-' || lower(b.status) || '-' || b.id
    from public.extra_class_bookings b
    join public.extra_class_slots slot on slot.id = b.slot_id
    join public.users coach on coach.id = slot.coach_id and coach.role = 'COACH' and coach.is_active
    where b.id = p_booking and b.status in ('BOOKED', 'CANCELLED')
      and slot.cancelled_at is null and slot.starts_at > now()
    on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing
    returning id
  )
  insert into public.extra_class_coach_push_queue (notification_id, booking_id)
  select id, p_booking from created;
$$;

create function public.extra_class_record_coach_notification()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'BOOKED' then
      perform public.extra_class_enqueue_coach_notification(new.id);
    end if;
  elsif old.status = 'BOOKED' and new.status = 'CANCELLED' then
    perform public.extra_class_enqueue_coach_notification(new.id);
  end if;
  return new;
end;
$$;

create trigger extra_class_record_coach_notification
after insert or update of status on public.extra_class_bookings
for each row execute function public.extra_class_record_coach_notification();

create function public.extra_class_claim_coach_push(p_booking uuid default null)
returns table (notification_id uuid, user_id uuid, title text, message text, action_url text)
language sql set search_path = '' as $$
  with claimed as (
    delete from public.extra_class_coach_push_queue q
    using (
      select pending.notification_id
      from public.extra_class_coach_push_queue pending
      where p_booking is null or pending.booking_id = p_booking
      order by pending.queued_at, pending.notification_id
      limit 20
      for update skip locked
    ) batch
    where q.notification_id = batch.notification_id
    returning q.notification_id, q.booking_id
  )
  select n.id, n.user_id, n.title, n.message, n.action_url
  from claimed
  join public.notifications n on n.id = claimed.notification_id
  join public.extra_class_bookings b on b.id = claimed.booking_id
  join public.extra_class_slots slot on slot.id = b.slot_id and slot.coach_id = n.user_id
  join public.users coach on coach.id = n.user_id and coach.role = 'COACH' and coach.is_active
  where slot.cancelled_at is null and slot.starts_at > now()
    and ((n.type = 'EXTRA_CLASS_BOOKED' and b.status = 'BOOKED')
      or (n.type = 'EXTRA_CLASS_BOOKING_CANCELLED' and b.status = 'CANCELLED'));
$$;

revoke execute on function public.extra_class_enqueue_coach_notification(uuid),
  public.extra_class_record_coach_notification(), public.extra_class_claim_coach_push(uuid)
  from public, anon, authenticated;
grant execute on function public.extra_class_enqueue_coach_notification(uuid),
  public.extra_class_record_coach_notification(), public.extra_class_claim_coach_push(uuid) to service_role;

-- Recover existing reservations for upcoming sessions only.
select public.extra_class_enqueue_coach_notification(b.id)
from public.extra_class_bookings b
join public.extra_class_slots slot on slot.id = b.slot_id
where b.status = 'BOOKED' and slot.cancelled_at is null and slot.starts_at > now();

commit;
