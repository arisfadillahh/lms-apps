BEGIN;

CREATE OR REPLACE FUNCTION public.guard_archived_class_schedule() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_archived_at timestamptz;
BEGIN
  -- Sessions and enrollments use different enum types for their status columns.
  IF (TG_TABLE_NAME = 'sessions' AND NEW.status::text = 'SCHEDULED')
    OR (TG_TABLE_NAME = 'enrollments' AND NEW.status::text = 'ACTIVE') THEN
    SELECT archived_at INTO v_archived_at FROM public.classes WHERE id = NEW.class_id FOR SHARE;
    IF v_archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'Kelas sudah diarsipkan.' USING ERRCODE = 'PT409';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;
