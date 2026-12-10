begin;

create table public.extra_class_series (
  id uuid primary key default gen_random_uuid(),
  starts_on date not null,
  ends_before date check (ends_before >= starts_on),
  start_time time not null,
  duration_minutes integer not null check (duration_minutes between 15 and 240),
  capacity integer not null check (capacity between 1 and 100),
  coach_id uuid not null references public.users(id),
  level_id uuid references public.levels(id),
  created_at timestamptz not null default now()
);

create table public.extra_class_slots (
  id uuid primary key default gen_random_uuid(),
  series_id uuid not null references public.extra_class_series(id),
  occurrence_date date not null,
  starts_at timestamptz not null,
  duration_minutes integer not null check (duration_minutes between 15 and 240),
  capacity integer not null check (capacity between 1 and 100),
  coach_id uuid not null references public.users(id),
  level_id uuid references public.levels(id),
  cancelled_at timestamptz,
  unique (series_id, occurrence_date)
);

create table public.extra_class_bookings (
  id uuid primary key default gen_random_uuid(),
  slot_id uuid not null references public.extra_class_slots(id),
  attendance_id uuid not null references public.attendance(id) on delete cascade,
  coder_id uuid not null references public.users(id),
  lesson_title text not null,
  slide_url text,
  status text not null default 'BOOKED' check (status in ('BOOKED','PRESENT','ABSENT','CANCELLED','UNRECORDED')),
  created_at timestamptz not null default now(),
  marked_at timestamptz,
  marked_by uuid references public.users(id),
  notified_start timestamptz
);

create index extra_class_slots_open on public.extra_class_slots (starts_at) where cancelled_at is null;
create index extra_class_slots_coach on public.extra_class_slots (coach_id, starts_at);
create index extra_class_bookings_slot on public.extra_class_bookings (slot_id, status);
create index extra_class_bookings_coder on public.extra_class_bookings (coder_id, created_at desc);
create index extra_class_bookings_attendance on public.extra_class_bookings (attendance_id);
create unique index extra_class_one_per_missed_meeting
  on public.extra_class_bookings (attendance_id) where status in ('BOOKED','PRESENT');
create unique index extra_class_one_seat_per_student
  on public.extra_class_bookings (slot_id, coder_id) where status in ('BOOKED','PRESENT');

alter table public.extra_class_series enable row level security;
alter table public.extra_class_slots enable row level security;
alter table public.extra_class_bookings enable row level security;
revoke all on public.extra_class_series, public.extra_class_slots, public.extra_class_bookings from public, anon, authenticated;
grant select, insert, update on public.extra_class_series, public.extra_class_slots, public.extra_class_bookings to service_role;

create function public.extra_class_sync_slots() returns void
language sql set search_path = '' as $$
  insert into public.extra_class_slots (series_id, occurrence_date, starts_at, duration_minutes, capacity, coach_id, level_id)
  select r.id, d.day, (d.day + r.start_time) at time zone 'Asia/Jakarta', r.duration_minutes, r.capacity, r.coach_id, r.level_id
  from public.extra_class_series r
  cross join lateral (
    select r.starts_on + (w.n * 7) as day
    from pg_catalog.generate_series(
      greatest(0, ((now() at time zone 'Asia/Jakarta')::date - r.starts_on) / 7),
      ((now() at time zone 'Asia/Jakarta')::date + 56 - r.starts_on) / 7
    ) as w(n)
  ) d
  where (d.day + r.start_time) at time zone 'Asia/Jakarta' > now()
    and d.day <= (now() at time zone 'Asia/Jakarta')::date + 56
    and (r.ends_before is null or d.day < r.ends_before)
  on conflict (series_id, occurrence_date) do nothing;
$$;

create function public.extra_class_tick() returns void
language plpgsql set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(171299, 1);
  perform public.extra_class_sync_slots();
  update public.extra_class_bookings b
  set status = 'UNRECORDED'
  from public.extra_class_slots x
  where b.slot_id = x.id and b.status = 'BOOKED'
    and x.starts_at + x.duration_minutes * interval '1 minute' <= now();

  with due as (
    update public.extra_class_bookings b set notified_start = x.starts_at
    from public.extra_class_slots x
    where b.slot_id = x.id and b.status = 'BOOKED' and x.cancelled_at is null
      and x.starts_at > now() and x.starts_at <= now() + interval '1 hour'
      and b.notified_start is distinct from x.starts_at
    returning b.coder_id, b.lesson_title, x.starts_at
  )
  insert into public.notifications (user_id, title, message, type, category, action_url)
  select coder_id, 'Extra Class segera dimulai',
    lesson_title || ' · ' || to_char(starts_at at time zone 'Asia/Jakarta', 'DD/MM/YYYY HH24:MI') || ' WIB. Pelajari materi di LMS sebelum bergabung.',
    'SYSTEM', 'SCHEDULE', '/coder/extra-class' from due;
end;
$$;

create function public.extra_class_admin_slot(
  p_slot uuid, p_starts_at timestamptz, p_duration integer, p_capacity integer, p_coach uuid, p_cancel boolean
) returns void language plpgsql set search_path = '' as $$
declare
  current_slot public.extra_class_slots;
begin
  perform pg_catalog.pg_advisory_xact_lock(171299, 1);
  select * into current_slot from public.extra_class_slots where id = p_slot for update;
  if not found or current_slot.cancelled_at is not null or current_slot.starts_at <= now() then
    raise exception 'Jadwal ini sudah dimulai atau dibatalkan.';
  end if;

  if p_cancel then
    update public.extra_class_slots set cancelled_at = now() where id = p_slot;
    with released as (
      update public.extra_class_bookings set status = 'CANCELLED' where slot_id = p_slot and status = 'BOOKED'
      returning coder_id, lesson_title
    )
    insert into public.notifications (user_id, title, message, type, category, action_url)
    select coder_id, 'Extra Class dibatalkan', 'Pilih jadwal baru untuk ' || lesson_title || '.',
      'SYSTEM', 'SCHEDULE', '/coder/extra-class' from released;
    return;
  end if;

  if p_starts_at is null or p_starts_at <= now() then raise exception 'Pilih waktu di masa mendatang.'; end if;
  if not exists (select 1 from public.users where id = p_coach and role = 'COACH' and is_active) then
    raise exception 'Pilih Coach yang aktif.';
  end if;
  if p_capacity < (select count(*) from public.extra_class_bookings where slot_id = p_slot and status = 'BOOKED') then
    raise exception 'Kuota tidak boleh kurang dari jumlah peserta terdaftar.';
  end if;
  if (current_slot.starts_at, current_slot.duration_minutes, current_slot.capacity, current_slot.coach_id)
    is not distinct from (p_starts_at, p_duration, p_capacity, p_coach) then return; end if;

  update public.extra_class_slots set starts_at = p_starts_at, duration_minutes = p_duration, capacity = p_capacity, coach_id = p_coach
  where id = p_slot;
  if (current_slot.starts_at, current_slot.duration_minutes, current_slot.coach_id)
    is distinct from (p_starts_at, p_duration, p_coach) then
    insert into public.notifications (user_id, title, message, type, category, action_url)
    select coder_id, 'Jadwal Extra Class diperbarui',
      lesson_title || ' · ' || to_char(p_starts_at at time zone 'Asia/Jakarta', 'DD/MM/YYYY HH24:MI') || ' WIB.',
      'SYSTEM', 'SCHEDULE', '/coder/extra-class'
    from public.extra_class_bookings where slot_id = p_slot and status = 'BOOKED';
  end if;
end;
$$;

create function public.extra_class_admin_series(
  p_previous uuid, p_starts_on date, p_start_time time, p_duration integer, p_capacity integer, p_coach uuid,
  p_level uuid, p_stop boolean
) returns void language plpgsql set search_path = '' as $$
declare
  future_slot uuid;
  previous_rule public.extra_class_series;
begin
  perform pg_catalog.pg_advisory_xact_lock(171299, 1);
  if p_starts_on is null or p_starts_on < (now() at time zone 'Asia/Jakarta')::date then
    raise exception 'Tanggal berlaku sudah lewat.';
  end if;
  if p_previous is not null then
    select * into previous_rule from public.extra_class_series where id = p_previous for update;
    if not found or previous_rule.ends_before is not null then raise exception 'Jadwal rutin ini sudah ditutup.'; end if;
    update public.extra_class_series set ends_before = greatest(starts_on, p_starts_on) where id = p_previous;
    for future_slot in
      select id from public.extra_class_slots where series_id = p_previous and occurrence_date >= p_starts_on
        and starts_at > now() and cancelled_at is null order by id
    loop
      perform public.extra_class_admin_slot(future_slot, null, null, null, null, true);
    end loop;
  end if;

  if not p_stop then
    if p_start_time is null or (p_starts_on + p_start_time) at time zone 'Asia/Jakarta' <= now() then
      raise exception 'Pilih waktu di masa mendatang.';
    end if;
    if not exists (select 1 from public.users where id = p_coach and role = 'COACH' and is_active) then
      raise exception 'Pilih Coach yang aktif.';
    end if;
    insert into public.extra_class_series (starts_on, start_time, duration_minutes, capacity, coach_id, level_id)
    values (p_starts_on, p_start_time, p_duration, p_capacity, p_coach, p_level);
    perform public.extra_class_sync_slots();
  end if;
end;
$$;

create function public.extra_class_book(
  p_coder uuid, p_slot uuid, p_attendance uuid, p_lesson_title text, p_slide_url text
) returns uuid language plpgsql set search_path = '' as $$
declare
  slot public.extra_class_slots;
  existing uuid;
  booking_id uuid;
begin
  select * into slot from public.extra_class_slots where id = p_slot for update;
  if not found or slot.cancelled_at is not null or slot.starts_at <= now()
    or not exists (select 1 from public.users where id = slot.coach_id and role = 'COACH' and is_active) then
    raise exception 'Jadwal ini sudah tidak tersedia.';
  end if;
  perform 1 from public.attendance a
    join public.sessions s on s.id = a.session_id
    join public.classes c on c.id = s.class_id
    join public.users u on u.id = a.coder_id and u.role = 'CODER' and u.is_active
    where a.id = p_attendance and a.coder_id = p_coder and a.status::text in ('ABSENT','EXCUSED')
      and s.status = 'COMPLETED' and s.date_time < slot.starts_at and c.archived_at is null
      and (c.level_id = slot.level_id or (slot.level_id is null and c.level_id is null and c.type = 'EKSKUL'))
      and exists (select 1 from public.enrollments e where e.class_id = c.id and e.coder_id = p_coder
        and e.status = 'ACTIVE' and e.enrolled_at <= s.date_time and (e.ended_at is null or e.ended_at >= s.date_time))
    for update of a;
  if not found then raise exception 'Pertemuan ini tidak memenuhi syarat Extra Class untuk jadwal tersebut.'; end if;

  select id into existing from public.extra_class_bookings
    where attendance_id = p_attendance and slot_id = p_slot and status = 'BOOKED';
  if found then return existing; end if;

  -- Expire a previous booking on demand if nobody recorded its result.
  update public.extra_class_bookings b set status = 'UNRECORDED'
  from public.extra_class_slots previous
  where b.attendance_id = p_attendance and b.status = 'BOOKED' and b.slot_id = previous.id
    and previous.starts_at + previous.duration_minutes * interval '1 minute' <= now();

  if (select count(*) from public.extra_class_bookings where slot_id = p_slot and status = 'BOOKED') >= slot.capacity then
    raise exception 'Kuota Extra Class sudah penuh.';
  end if;
  begin
    insert into public.extra_class_bookings (slot_id, attendance_id, coder_id, lesson_title, slide_url)
    values (p_slot, p_attendance, p_coder, p_lesson_title, p_slide_url)
    returning id into booking_id;
  exception when unique_violation then
    raise exception 'Kamu sudah punya booking aktif untuk pertemuan atau jadwal ini.';
  end;
  insert into public.notifications (user_id, title, message, type, category, action_url)
  values (p_coder, 'Extra Class berhasil dipesan', p_lesson_title || ' · ' ||
    to_char(slot.starts_at at time zone 'Asia/Jakarta', 'DD/MM/YYYY HH24:MI') || ' WIB.',
    'SYSTEM', 'SCHEDULE', '/coder/extra-class');
  return booking_id;
end;
$$;

create function public.extra_class_cancel_booking(p_coder uuid, p_booking uuid) returns void
language plpgsql set search_path = '' as $$
declare
  slot public.extra_class_slots;
begin
  select x.* into slot from public.extra_class_slots x join public.extra_class_bookings b on b.slot_id = x.id
  where b.id = p_booking and b.coder_id = p_coder for update of x;
  if not found or slot.starts_at <= now() then raise exception 'Booking tidak bisa dibatalkan.'; end if;
  update public.extra_class_bookings set status = 'CANCELLED' where id = p_booking and coder_id = p_coder and status = 'BOOKED';
end;
$$;

create function public.extra_class_mark(p_coach uuid, p_booking uuid, p_present boolean) returns void
language plpgsql set search_path = '' as $$
declare
  slot public.extra_class_slots;
begin
  select x.* into slot from public.extra_class_slots x join public.extra_class_bookings b on b.slot_id = x.id
  where b.id = p_booking and x.coach_id = p_coach for update of x;
  if not found or slot.cancelled_at is not null or slot.starts_at > now()
    or not exists (select 1 from public.users where id = p_coach and role = 'COACH' and is_active) then
    raise exception 'Presensi hanya dapat diisi Coach yang bertugas setelah sesi dimulai.';
  end if;
  begin
    update public.extra_class_bookings
    set status = case when p_present then 'PRESENT' else 'ABSENT' end, marked_at = now(), marked_by = p_coach
    where id = p_booking and status != 'CANCELLED';
    if not found then raise exception 'Booking ini sudah dibatalkan.'; end if;
  exception when unique_violation then
    raise exception 'Siswa sudah memiliki booking lain atau sudah hadir di Extra Class untuk materi ini.';
  end;
end;
$$;

create function public.extra_class_availability()
returns table (id uuid, starts_at timestamptz, duration_minutes integer, level_id uuid, coach_name text, available bigint)
language sql stable set search_path = '' as $$
  select x.id, x.starts_at, x.duration_minutes, x.level_id, u.full_name::text, x.capacity - (
    select count(*) from public.extra_class_bookings b where b.slot_id = x.id and b.status = 'BOOKED'
  )
  from public.extra_class_slots x
  join public.users u on u.id = x.coach_id and u.role = 'COACH' and u.is_active
  where x.cancelled_at is null and x.starts_at > now()
  order by x.starts_at, x.id;
$$;

revoke execute on function public.extra_class_sync_slots(), public.extra_class_tick(),
  public.extra_class_admin_slot(uuid,timestamptz,integer,integer,uuid,boolean),
  public.extra_class_admin_series(uuid,date,time,integer,integer,uuid,uuid,boolean),
  public.extra_class_book(uuid,uuid,uuid,text,text), public.extra_class_cancel_booking(uuid,uuid),
  public.extra_class_mark(uuid,uuid,boolean), public.extra_class_availability() from public, anon, authenticated;
grant execute on function public.extra_class_sync_slots(), public.extra_class_tick(),
  public.extra_class_admin_slot(uuid,timestamptz,integer,integer,uuid,boolean),
  public.extra_class_admin_series(uuid,date,time,integer,integer,uuid,uuid,boolean),
  public.extra_class_book(uuid,uuid,uuid,text,text), public.extra_class_cancel_booking(uuid,uuid),
  public.extra_class_mark(uuid,uuid,boolean), public.extra_class_availability() to service_role;

commit;
