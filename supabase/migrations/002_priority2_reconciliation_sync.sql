-- =============================================================================
-- Migration 002: Priority 2 — Auto-sync Booking -> driver_assignments & Reconciliation View
-- Safe, additive migration (does NOT backfill the 140 legacy bookings per user request)
-- =============================================================================

-- 1. Trigger: when a booking is assigned a driver or marked completed / price changed,
--    auto-create or update its driver_assignments row using drivers.commission_rate
CREATE OR REPLACE FUNCTION public.sync_booking_to_driver_assignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing record;
  v_commission numeric := 0;
  v_total integer := COALESCE(NEW.total_price, 0);
  v_toll numeric := 0;
  v_driver_pay integer := 0;
  v_company_profit integer := 0;
  v_next_status text;
  v_valid_iso_date boolean;
BEGIN
  -- Only act when a driver is assigned OR an assignment row already exists
  SELECT * INTO v_existing
  FROM public.driver_assignments
  WHERE booking_id = NEW.id
  LIMIT 1;

  IF NEW.driver_id IS NULL AND v_existing.id IS NULL THEN
    RETURN NEW;
  END IF;

  -- On UPDATE, skip if none of the synced fields changed
  IF TG_OP = 'UPDATE'
     AND NEW.driver_id IS NOT DISTINCT FROM OLD.driver_id
     AND NEW.vehicle_id IS NOT DISTINCT FROM OLD.vehicle_id
     AND NEW.total_price IS NOT DISTINCT FROM OLD.total_price
     AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  -- Fetch standard commission_rate from drivers (do NOT invent 70% if rate is 0)
  IF NEW.driver_id IS NOT NULL THEN
    SELECT COALESCE(commission_rate, 0) INTO v_commission
    FROM public.drivers
    WHERE id = NEW.driver_id;
  END IF;

  v_toll := COALESCE(v_existing.toll_fees, 0);
  v_valid_iso_date := (NEW.date IS NOT NULL AND NEW.date ~ '^\d{4}-\d{2}-\d{2}$');

  IF NEW.driver_id IS NOT NULL THEN
    v_driver_pay := round((v_total - v_toll) * (v_commission / 100.0))::integer;
  ELSE
    v_driver_pay := 0;
  END IF;

  v_company_profit := v_total - v_driver_pay - round(v_toll)::integer;

  -- Guard against legacy trigger create_driver_salary_on_complete casting invalid text date to date
  IF NEW.status = 'completed' AND v_valid_iso_date THEN
    v_next_status := 'completed';
  ELSIF NEW.status = 'cancelled' THEN
    v_next_status := 'cancelled';
  ELSIF NEW.driver_id IS NOT NULL THEN
    v_next_status := COALESCE(NULLIF(v_existing.status, 'unassigned'), 'assigned');
  ELSE
    v_next_status := 'unassigned';
  END IF;

  IF v_existing.id IS NULL THEN
    IF NEW.driver_id IS NOT NULL THEN
      INSERT INTO public.driver_assignments (
        booking_id, driver_id, vehicle_id, driver_pay, company_profit, status, toll_fees
      ) VALUES (
        NEW.id, NEW.driver_id, NEW.vehicle_id, v_driver_pay, v_company_profit, v_next_status, 0
      );
    END IF;
  ELSE
    UPDATE public.driver_assignments
    SET
      driver_id = NEW.driver_id,
      vehicle_id = NEW.vehicle_id,
      driver_pay = v_driver_pay,
      company_profit = v_company_profit,
      status = v_next_status
    WHERE id = v_existing.id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_booking_to_driver_assignment ON public.bookings;
CREATE TRIGGER trg_sync_booking_to_driver_assignment
  AFTER INSERT OR UPDATE OF driver_id, vehicle_id, total_price, status ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_booking_to_driver_assignment();

-- 2. Batch reconcile / unreconcile driver payments RPC
CREATE OR REPLACE FUNCTION public.reconcile_booking_payments(
  p_payment_ids uuid[],
  p_reconciled boolean,
  p_actor_name text DEFAULT 'admin'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Bạn cần đăng nhập quản trị để đối soát!';
  END IF;

  UPDATE public.booking_payments bp
  SET
    reconciled = p_reconciled,
    reconciled_at = CASE WHEN p_reconciled THEN now() ELSE NULL END,
    reconciled_by = CASE WHEN p_reconciled THEN COALESCE(NULLIF(btrim(p_actor_name), ''), 'admin') ELSE NULL END,
    updated_by = COALESCE(NULLIF(btrim(p_actor_name), ''), 'admin')
  WHERE bp.id = ANY(p_payment_ids)
    AND bp.is_deleted = false
    AND EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = bp.booking_id AND b.is_locked = false
    );

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN jsonb_build_object('success', true, 'updated_count', v_count);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reconcile_booking_payments(uuid[], boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reconcile_booking_payments(uuid[], boolean, text) TO authenticated, service_role;

-- 3. Security-invoker view for reconciliation per booking (shows booking_code, totals, driver holding)
CREATE OR REPLACE VIEW public.v_booking_reconciliation
WITH (security_invoker = true)
AS
SELECT
  b.id AS booking_id,
  b.booking_code,
  b.date,
  b.time,
  b.full_name,
  b.phone,
  b.route,
  b.status,
  b.driver_id,
  d.full_name AS driver_name,
  COALESCE(b.total_price, 0) AS total_price,
  b.deposit_amount,
  b.paid_amount,
  b.remaining_amount,
  b.payment_status,
  b.is_locked,
  b.locked_at,
  b.locked_by,
  COALESCE(p.payment_count, 0) AS payment_count,
  COALESCE(p.cash_paid, 0) AS cash_paid,
  COALESCE(p.transfer_paid, 0) AS transfer_paid,
  COALESCE(p.card_paid, 0) AS card_paid,
  COALESCE(p.driver_collected, 0) AS driver_collected,
  COALESCE(p.driver_holding, 0) AS driver_holding,
  COALESCE(p.office_collected, 0) AS office_collected,
  p.last_paid_at
FROM public.bookings b
LEFT JOIN public.drivers d ON d.id = b.driver_id
LEFT JOIN (
  SELECT
    booking_id,
    COUNT(*) AS payment_count,
    COALESCE(SUM(CASE WHEN method = 'cash' THEN (CASE WHEN payment_type = 'refund' THEN -amount ELSE amount END) ELSE 0 END), 0) AS cash_paid,
    COALESCE(SUM(CASE WHEN method = 'transfer' THEN (CASE WHEN payment_type = 'refund' THEN -amount ELSE amount END) ELSE 0 END), 0) AS transfer_paid,
    COALESCE(SUM(CASE WHEN method = 'card' THEN (CASE WHEN payment_type = 'refund' THEN -amount ELSE amount END) ELSE 0 END), 0) AS card_paid,
    COALESCE(SUM(CASE WHEN collector_type = 'driver' THEN (CASE WHEN payment_type = 'refund' THEN -amount ELSE amount END) ELSE 0 END), 0) AS driver_collected,
    COALESCE(SUM(CASE WHEN collector_type = 'driver' AND NOT reconciled THEN (CASE WHEN payment_type = 'refund' THEN -amount ELSE amount END) ELSE 0 END), 0) AS driver_holding,
    COALESCE(SUM(CASE WHEN collector_type = 'office' THEN (CASE WHEN payment_type = 'refund' THEN -amount ELSE amount END) ELSE 0 END), 0) AS office_collected,
    MAX(paid_at) AS last_paid_at
  FROM public.booking_payments
  WHERE is_deleted = false
  GROUP BY booking_id
) p ON p.booking_id = b.id;

REVOKE ALL ON public.v_booking_reconciliation FROM anon;
GRANT SELECT ON public.v_booking_reconciliation TO authenticated;
