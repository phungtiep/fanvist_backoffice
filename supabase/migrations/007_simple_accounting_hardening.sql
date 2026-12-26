-- =============================================================================
-- Migration 007: Simple anti-leakage hardening & Daily Driver Cash Close-out
-- Safe, additive migration (no DROP TABLE, no column rename, no data deletion)
-- =============================================================================

-- 1. KHÓA CHUYẾN CHO CHẶT
-- 1a. Block editing core financial/trip fields on locked bookings
CREATE OR REPLACE FUNCTION public.guard_locked_booking_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Allow lock/unlock transition via set_booking_lock (only is_locked/locked_at/locked_by change)
  IF OLD.is_locked = true AND NEW.is_locked = true THEN
    IF NEW.total_price IS DISTINCT FROM OLD.total_price
       OR NEW.driver_id IS DISTINCT FROM OLD.driver_id
       OR NEW.date IS DISTINCT FROM OLD.date
       OR NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'Chuyến đã khóa đối soát! Không thể sửa tổng giá, tài xế, ngày hoặc trạng thái. Vui lòng mở khóa trước.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.guard_locked_booking_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_locked_booking_update ON public.bookings;
CREATE TRIGGER trg_guard_locked_booking_update
  BEFORE UPDATE ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_locked_booking_update();

-- 1b. Block editing driver_pay, toll_fees, fuel_cost, parking_cost on driver_assignments of a locked booking
CREATE OR REPLACE FUNCTION public.guard_locked_assignment_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_locked boolean;
BEGIN
  SELECT is_locked INTO v_locked FROM public.bookings WHERE id = NEW.booking_id;
  IF COALESCE(v_locked, false) THEN
    IF NEW.driver_pay IS DISTINCT FROM OLD.driver_pay
       OR NEW.toll_fees IS DISTINCT FROM OLD.toll_fees
       OR NEW.fuel_cost IS DISTINCT FROM OLD.fuel_cost
       OR NEW.parking_cost IS DISTINCT FROM OLD.parking_cost THEN
      RAISE EXCEPTION 'Chuyến đã khóa đối soát! Không thể sửa lương tài xế hoặc chi phí chuyến. Vui lòng mở khóa trước.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.guard_locked_assignment_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_locked_assignment_update ON public.driver_assignments;
CREATE TRIGGER trg_guard_locked_assignment_update
  BEFORE UPDATE ON public.driver_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_locked_assignment_update();

-- 2. KHOẢN THU KHÔNG XÓA CỨNG ĐƯỢC & CHỈ TRIGGER/RPC GHI LOG
CREATE OR REPLACE FUNCTION public.prevent_hard_delete_booking_payment()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'Không được xóa cứng khoản thu! Vui lòng dùng xóa mềm (is_deleted = true) để giữ lịch sử.';
END;
$$;
REVOKE EXECUTE ON FUNCTION public.prevent_hard_delete_booking_payment() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_prevent_hard_delete_booking_payment ON public.booking_payments;
CREATE TRIGGER trg_prevent_hard_delete_booking_payment
  BEFORE DELETE ON public.booking_payments
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_hard_delete_booking_payment();

-- Remove direct client INSERT on booking_payment_logs (only SECURITY DEFINER triggers/RPCs may write)
DROP POLICY IF EXISTS "booking_payment_logs_auth_insert" ON public.booking_payment_logs;
REVOKE INSERT, UPDATE, DELETE ON public.booking_payment_logs FROM authenticated, anon;

-- 3. TẮT TRIGGER LƯƠNG CŨ (giữ nguyên bảng driver_salaries và dữ liệu cũ)
ALTER TABLE public.driver_assignments DISABLE TRIGGER trg_driver_assignments_complete;

-- 4. BẢNG CHỐT TIỀN CUỐI NGÀY ĐƠN GIẢN
CREATE TABLE IF NOT EXISTS public.driver_daily_reconciliations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reconciliation_date date NOT NULL,
  driver_id uuid NOT NULL REFERENCES public.drivers(id) ON DELETE RESTRICT,
  expected_cash integer NOT NULL DEFAULT 0,
  submitted_cash integer NOT NULL DEFAULT 0,
  difference integer GENERATED ALWAYS AS (submitted_cash - expected_cash) STORED,
  note text,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT driver_daily_reconciliations_date_driver_unique UNIQUE (reconciliation_date, driver_id)
);

CREATE INDEX IF NOT EXISTS idx_driver_daily_rec_date
  ON public.driver_daily_reconciliations(reconciliation_date DESC);

ALTER TABLE public.driver_daily_reconciliations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.driver_daily_reconciliations FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.driver_daily_reconciliations TO authenticated;

DROP POLICY IF EXISTS "driver_daily_rec_auth_select" ON public.driver_daily_reconciliations;
CREATE POLICY "driver_daily_rec_auth_select" ON public.driver_daily_reconciliations
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "driver_daily_rec_auth_insert" ON public.driver_daily_reconciliations;
CREATE POLICY "driver_daily_rec_auth_insert" ON public.driver_daily_reconciliations
  FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "driver_daily_rec_auth_update" ON public.driver_daily_reconciliations;
CREATE POLICY "driver_daily_rec_auth_update" ON public.driver_daily_reconciliations
  FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- Audit trigger so every daily cash close-out insert/update is logged in public.audit_logs
DROP TRIGGER IF EXISTS trg_audit_driver_daily_reconciliations ON public.driver_daily_reconciliations;
CREATE TRIGGER trg_audit_driver_daily_reconciliations
  AFTER INSERT OR UPDATE OR DELETE ON public.driver_daily_reconciliations
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_audit_log();
