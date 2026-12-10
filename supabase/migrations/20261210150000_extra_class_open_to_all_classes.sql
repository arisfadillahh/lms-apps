begin;

-- Apply the same eligibility rules to existing and future slots, regardless of level.
create or replace function public.extra_class_book(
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
      and exists (select 1 from public.enrollments e where e.class_id = c.id and e.coder_id = p_coder
        and e.status = 'ACTIVE' and e.enrolled_at <= s.date_time and (e.ended_at is null or e.ended_at >= s.date_time))
    for update of a;
  if not found then raise exception 'Pertemuan ini tidak memenuhi syarat Extra Class.'; end if;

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

commit;
