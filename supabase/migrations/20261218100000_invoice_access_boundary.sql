BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- Checkout owns the invoice dates. Access may begin one day later if the
-- exact preceding period for this class already includes the cycle boundary.
CREATE OR REPLACE FUNCTION public.invoice_checkout_access_dates(p_item uuid)
RETURNS TABLE(billed_start date, billed_end date, duration_months integer, access_start date, coder_id uuid, class_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  item record;
  cycle_start date;
  no_snapshot boolean;
BEGIN
  SELECT i.*, inv.period_year, inv.period_month, inv.period_start_date, inv.period_end_date,
    p.coder_id AS owner_id, p.class_id AS anchor_class_id, p.start_date AS anchor_start,
    p.end_date AS anchor_end, p.status AS anchor_status, plan.duration_months AS plan_duration
  INTO STRICT item
  FROM public.invoice_items i
  JOIN public.invoices inv ON inv.id=i.invoice_id
  LEFT JOIN public.coder_payment_periods p ON p.id=i.payment_period_id
  LEFT JOIN public.payment_plans plan ON plan.id=p.payment_plan_id
  WHERE i.id=p_item;

  coder_id := item.coder_id;
  class_id := item.anchor_class_id;
  duration_months := coalesce(item.billing_duration_months, item.plan_duration);
  billed_start := coalesce(item.billing_start_date, item.period_start_date);
  billed_end := coalesce(item.billing_end_date, (billed_start + make_interval(months=>duration_months) - interval '1 day')::date);
  no_snapshot := item.billing_start_date IS NULL AND item.billing_end_date IS NULL AND item.billing_duration_months IS NULL;

  IF item.period_year BETWEEN 2020 AND 2100 AND item.period_month BETWEEN 1 AND 12 THEN
    cycle_start := make_date(item.period_year, item.period_month, 26);
  END IF;

  -- Preserve compatibility with older labels such as Oct 25–Jan 24. Those
  -- labels predate stored item dates and are not fixed 26th-to-25th cycles.
  IF no_snapshot AND billed_start IS DISTINCT FROM cycle_start
    AND duration_months BETWEEN 1 AND 24 AND item.anchor_end >= item.anchor_start
    AND item.period_start_date = item.anchor_end
    AND item.period_end_date = billed_end THEN
    billed_start := item.anchor_end + 1;
    billed_end := (billed_start + make_interval(months=>duration_months) - interval '1 day')::date;
  END IF;

  IF coder_id IS NULL OR class_id IS NULL OR coder_id IS DISTINCT FROM item.owner_id
    OR item.anchor_start IS NULL OR item.anchor_end < item.anchor_start
    OR billed_start IS NULL OR billed_end IS NULL OR billed_start <= item.anchor_start
    OR duration_months IS NULL OR duration_months NOT BETWEEN 1 AND 24
    OR billed_end <> (billed_start + make_interval(months=>duration_months) - interval '1 day')::date THEN
    RAISE EXCEPTION 'CHECKOUT_PERIOD_REVIEW_REQUIRED';
  END IF;

  access_start := billed_start;
  IF billed_start = cycle_start AND billed_start = item.anchor_end
    AND item.anchor_status IN ('ACTIVE', 'EXPIRED')
    AND (no_snapshot OR (item.billing_start_date IS NOT NULL
      AND item.billing_end_date IS NOT NULL AND item.billing_duration_months IS NOT NULL)) THEN
    access_start := billed_start + 1;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.coder_payment_periods p
    WHERE p.coder_id = item.coder_id AND p.class_id = item.anchor_class_id
      AND p.status IN ('ACTIVE', 'EXPIRED') AND p.start_date <= billed_end AND p.end_date >= access_start
  ) THEN
    RAISE EXCEPTION 'CHECKOUT_PERIOD_OVERLAP';
  END IF;

  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION public.validate_invoice_checkout_periods(p_ids uuid[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  item record;
  access_dates record;
  selected_ranges jsonb := '[]';
BEGIN
  FOR item IN SELECT * FROM public.invoice_items WHERE invoice_id = ANY(p_ids) ORDER BY id LOOP
    SELECT * INTO STRICT access_dates FROM public.invoice_checkout_access_dates(item.id);
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(selected_ranges) r
      WHERE r->>'coder' = access_dates.coder_id::text AND r->>'class' = access_dates.class_id::text
        AND (r->>'start')::date <= access_dates.billed_end AND (r->>'end')::date >= access_dates.access_start
    ) THEN
      RAISE EXCEPTION 'CHECKOUT_PERIOD_OVERLAP';
    END IF;
    selected_ranges := selected_ranges || jsonb_build_object(
      'coder', access_dates.coder_id, 'class', access_dates.class_id,
      'start', access_dates.access_start, 'end', access_dates.billed_end
    );
    IF item.billing_start_date IS NULL OR item.billing_end_date IS NULL OR item.billing_duration_months IS NULL THEN
      UPDATE public.invoice_items
      SET billing_start_date = access_dates.billed_start, billing_end_date = access_dates.billed_end,
        billing_duration_months = access_dates.duration_months
      WHERE id = item.id;
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.finish_invoice_checkout(p_order text, p_outcome text, p_total integer, p_paid_at timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_intent public.invoice_checkout_intents; v_invoice public.invoices; v_item record;
  v_period public.coder_payment_periods; v_access record; v_new uuid; v_reason text;
BEGIN
  PERFORM pg_advisory_xact_lock(20261021,1);
  SELECT * INTO STRICT v_intent FROM public.invoice_checkout_intents WHERE order_id=p_order FOR UPDATE;
  IF p_total<>v_intent.total_amount THEN RAISE EXCEPTION 'CHECKOUT_GATEWAY_AMOUNT_MISMATCH'; END IF;
  IF v_intent.state='PAID' THEN RETURN jsonb_build_object('state','PAID','duplicate',true); END IF;
  IF p_outcome='PENDING' THEN RETURN jsonb_build_object('state',v_intent.state); END IF;
  IF p_outcome='CANCELLED' AND v_intent.state<>'REVIEW' THEN
    UPDATE public.invoice_checkout_intents SET state='CANCELLED' WHERE order_id=p_order;
    DELETE FROM public.invoice_checkout_claims WHERE order_id=p_order;
    RETURN jsonb_build_object('state','CANCELLED');
  END IF;
  IF p_outcome<>'PAID' OR p_paid_at IS NULL THEN RAISE EXCEPTION 'CHECKOUT_INVALID_OUTCOME'; END IF;
  -- A late settlement after cancellation/release must be reconciled, not overwrite
  -- a replacement order or silently extend access a second time.
  BEGIN
    IF v_intent.state='CANCELLED' OR (SELECT count(*) FROM public.invoice_checkout_claims WHERE order_id=p_order)<>(SELECT count(*) FROM public.invoice_checkout_allocations WHERE order_id=p_order) THEN RAISE EXCEPTION 'CHECKOUT_CLAIM_CHANGED'; END IF;
    PERFORM set_config('lms.checkout_settling_order',p_order,true);
    FOR v_invoice IN SELECT i.* FROM public.invoices i JOIN public.invoice_checkout_allocations a ON a.invoice_id=i.id WHERE a.order_id=p_order ORDER BY i.period_year,i.period_month,i.id FOR UPDATE OF i LOOP
      IF v_invoice.status='PAID' OR v_invoice.total_amount<>(SELECT amount FROM public.invoice_checkout_allocations WHERE order_id=p_order AND invoice_id=v_invoice.id) THEN RAISE EXCEPTION 'CHECKOUT_INVOICE_CHANGED'; END IF;
      FOR v_item IN SELECT * FROM public.invoice_items WHERE invoice_id=v_invoice.id ORDER BY id LOOP
        IF v_item.coder_id IS NULL OR v_item.payment_period_id IS NULL THEN RAISE EXCEPTION 'CHECKOUT_MISSING_BILLING_REFERENCE'; END IF;
        SELECT * INTO STRICT v_period FROM public.coder_payment_periods WHERE id=v_item.payment_period_id;
        IF v_period.coder_id IS DISTINCT FROM v_item.coder_id OR v_period.class_id IS NULL THEN RAISE EXCEPTION 'CHECKOUT_PERIOD_OWNER_CHANGED'; END IF;
        SELECT * INTO STRICT v_access FROM public.invoice_checkout_access_dates(v_item.id);
        UPDATE public.coder_payment_periods SET status='EXPIRED' WHERE coder_id=v_item.coder_id AND class_id=v_period.class_id AND status='ACTIVE' AND end_date<(now() AT TIME ZONE 'Asia/Jakarta')::date;
        INSERT INTO public.coder_payment_periods(coder_id,class_id,payment_plan_id,pricing_id,start_date,end_date,total_amount,status)
          VALUES(v_item.coder_id,v_period.class_id,v_period.payment_plan_id,v_period.pricing_id,v_access.access_start,v_access.billed_end,v_item.final_price,
            CASE WHEN v_access.billed_end<(now() AT TIME ZONE 'Asia/Jakarta')::date THEN 'EXPIRED' ELSE 'ACTIVE' END) RETURNING id INTO v_new;
        INSERT INTO public.invoice_checkout_grants(invoice_item_id,invoice_id,order_id,payment_period_id) VALUES(v_item.id,v_invoice.id,p_order,v_new);
      END LOOP;
      UPDATE public.invoices SET status='PAID',paid_at=p_paid_at,paid_notes=coalesce(v_intent.confirmation_notes,CASE WHEN v_intent.method='manual' THEN 'Dikonfirmasi manual ' ELSE 'Dibayar via Midtrans ' END||p_order) WHERE id=v_invoice.id;
    END LOOP;
    UPDATE public.invoice_checkout_intents SET state='PAID',paid_at=p_paid_at,review_reason=NULL WHERE order_id=p_order;
    DELETE FROM public.invoice_checkout_claims WHERE order_id=p_order;
    RETURN jsonb_build_object('state','PAID','duplicate',false);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_reason=MESSAGE_TEXT;
    UPDATE public.invoice_checkout_intents SET state='REVIEW',review_reason=left(v_reason,300) WHERE order_id=p_order;
    RETURN jsonb_build_object('state','REVIEW');
  END;
END $$;

REVOKE ALL ON FUNCTION public.invoice_checkout_access_dates(uuid) FROM PUBLIC, anon, authenticated;
CREATE INDEX IF NOT EXISTS invoice_checkout_grants_payment_period_idx ON public.invoice_checkout_grants(payment_period_id);

CREATE OR REPLACE FUNCTION public.prepare_monthly_invoice_checkout_links(p_year integer, p_month integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  family record;
  outstanding uuid[];
  month_count integer;
  prepared integer := 0;
  review_count integer := 0;
BEGIN
  IF p_year IS NULL OR p_month IS NULL OR p_year NOT BETWEEN 2020 AND 2100 OR p_month NOT BETWEEN 1 AND 12 THEN
    RAISE EXCEPTION 'INVALID_BILLING_MONTH';
  END IF;
  PERFORM pg_advisory_xact_lock(20261021, 1);
  FOR family IN
    SELECT DISTINCT ccr_id, regexp_replace(parent_phone, '[^0-9]', '', 'g') AS phone
    FROM public.invoices
    WHERE invoice_type = 'MONTHLY' AND status IN ('PENDING', 'OVERDUE')
      AND period_year = p_year AND period_month = p_month
  LOOP
    IF family.ccr_id IS NULL OR family.phone IS NULL OR family.phone !~ '^62[0-9]{8,13}$' THEN
      review_count := review_count + 1;
      CONTINUE;
    END IF;
    SELECT array_agg(id ORDER BY period_year, period_month, id), count(DISTINCT (period_year, period_month))
    INTO outstanding, month_count
    FROM public.invoices
    WHERE ccr_id = family.ccr_id AND regexp_replace(parent_phone, '[^0-9]', '', 'g') = family.phone
      AND invoice_type = 'MONTHLY' AND status IN ('PENDING', 'OVERDUE') AND total_amount > 0
      AND (period_year, period_month) <= (p_year, p_month);
    IF cardinality(outstanding) IS NULL OR cardinality(outstanding) > 24
      OR cardinality(outstanding) <> month_count THEN
      review_count := review_count + 1;
      CONTINUE;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.invoice_checkout_links l
      WHERE l.ccr_id = family.ccr_id AND l.parent_phone = family.phone
        AND l.invoice_ids @> outstanding AND l.invoice_ids <@ outstanding
    ) THEN
      INSERT INTO public.invoice_checkout_links(invoice_ids, ccr_id, parent_phone)
      VALUES (outstanding, family.ccr_id, family.phone);
      prepared := prepared + 1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('prepared', prepared, 'review_count', review_count);
END $$;

REVOKE ALL ON FUNCTION public.prepare_monthly_invoice_checkout_links(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_monthly_invoice_checkout_links(integer, integer) TO service_role;

COMMIT;
