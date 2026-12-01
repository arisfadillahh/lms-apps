begin;

alter table public.users
  add column if not exists coach_notification_preferences jsonb not null default '{}'::jsonb
  constraint coach_notification_preferences_valid check (
    jsonb_typeof(coach_notification_preferences) = 'object'
    and coach_notification_preferences - array[
      'scheduleChanges', 'substitute', 'classTransfers', 'trial', 'reportRevision',
      'payroll', 'activityReview', 'attendanceCorrection', 'broadcast'
    ] = '{}'::jsonb
    and not jsonb_path_exists(coach_notification_preferences, '$.* ? (@.type() != "boolean")')
  );

comment on column public.users.coach_notification_preferences is
  'Per-account preferences for Coach web push. Missing keys keep the delivery default.';

commit;
