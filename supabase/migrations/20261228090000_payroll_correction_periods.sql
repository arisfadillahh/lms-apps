BEGIN;

-- One coach correction can span a payroll cutoff. A stale revision rolls back every period.
CREATE OR REPLACE FUNCTION public.payroll_commit_correction(
  p_changes jsonb, p_actor_id uuid, p_reason text
) RETURNS void LANGUAGE plpgsql SECURITY INVOKER
SET search_path TO 'public', 'pg_catalog'
AS $function$
DECLARE change jsonb;
BEGIN
  IF p_actor_id IS NULL OR jsonb_typeof(p_changes->'periods') IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_changes->'periods') < 2 THEN
    RAISE EXCEPTION 'Invalid payroll correction';
  END IF;
  FOR change IN SELECT value FROM jsonb_array_elements(p_changes->'periods') ORDER BY value->>'id' LOOP
    IF change->'document'->>'status' IS DISTINCT FROM 'DRAFT' OR NOT EXISTS (
      SELECT 1 FROM public.payroll_periods WHERE id = change->>'id' AND document->>'status' = 'DRAFT'
    ) THEN
      RAISE EXCEPTION 'PAYROLL_CONFLICT' USING ERRCODE = 'PT409';
    END IF;
    PERFORM public.payroll_commit_period(change->>'id', (change->>'revision')::integer,
      change->'document', p_actor_id, 'REVIEWCORRECTION', p_reason);
  END LOOP;
END;
$function$;
REVOKE ALL ON FUNCTION public.payroll_commit_correction(jsonb,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.payroll_commit_correction(jsonb,uuid,text) TO service_role;

-- Reuse both review RPCs with their existing locks, validation and audit entries.
-- If the draft changed during calculation, roll back the review and the calculation.
CREATE OR REPLACE FUNCTION public.payroll_review_calculated(
  p_kind text, p_id uuid, p_expected_revision integer, p_status text, p_mode text,
  p_reason text, p_actor_id uuid, p_period_revision integer, p_document jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER
SET search_path TO 'public', 'pg_catalog'
AS $function$
DECLARE
  period_key text := p_document->>'id';
  reviewed jsonb;
  current_manual jsonb;
BEGIN
  IF p_actor_id IS NULL OR p_document->>'status' IS DISTINCT FROM 'DRAFT'
    OR p_document->>'calculated_at' IS NULL OR p_period_revision IS NULL THEN
    RAISE EXCEPTION 'Invalid payroll review';
  END IF;
  IF p_kind = 'activity' AND p_mode IS NOT NULL THEN
    PERFORM public.payroll_review_activity(p_id,p_expected_revision,p_status,p_mode,p_reason,period_key,p_actor_id);
  ELSIF p_kind = 'reimbursement' THEN
    reviewed := public.payroll_review_reimbursement(p_id,p_expected_revision,p_status,p_reason,p_actor_id);
    IF reviewed->>'period_id' IS DISTINCT FROM period_key THEN
      RAISE EXCEPTION 'Reimbursement period mismatch';
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid review kind';
  END IF;

  SELECT document->'manual' INTO current_manual FROM public.payroll_periods
    WHERE id = period_key AND revision = p_period_revision + 1;
  IF NOT FOUND OR current_manual IS DISTINCT FROM p_document->'manual' THEN
    RAISE EXCEPTION 'PAYROLL_CONFLICT' USING ERRCODE='PT409';
  END IF;
  PERFORM public.payroll_commit_period(period_key,p_period_revision+1,p_document,p_actor_id,'CALCULATE',p_reason);
  RETURN reviewed;
END;
$function$;
REVOKE ALL ON FUNCTION public.payroll_review_calculated(text,uuid,integer,text,text,text,uuid,integer,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.payroll_review_calculated(text,uuid,integer,text,text,text,uuid,integer,jsonb) TO service_role;
COMMIT;
