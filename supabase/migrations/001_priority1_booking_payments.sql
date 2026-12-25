-- =============================================================================
-- Migration 001: Priority 1 — Booking Codes, Payment Tracking, Audit Logs & Lock
-- Safe, additive migration (does NOT delete or overwrite existing business data)
-- =============================================================================

-- 1. Sequence for unique booking codes
CREATE SEQUENCE IF NOT EXISTS public.booking_code_seq START 1;

-- 2. Add new columns to public.bookings (all additive with safe defaults)
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS booking_code text,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'new',
  ADD COLUMN IF NOT EXISTS deposit_amount integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS paid_amount integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid',
  ADD COLUMN IF NOT EXISTS is_locked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS locked_at timestamptz,
  ADD COLUMN IF NOT EXISTS locked_by text;

-- Add generated column remaining_amount if not exists
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'remaining_amount'
  ) THEN
    ALTER TABLE public.bookings
      ADD COLUMN remaining_amount integer
      GENERATED ALWAYS AS (COALESCE(total_price, 0) - paid_amount) STORED;
  END IF;
END $$;

-- Check constraints (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_status_check') THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_status_check
      CHECK (status IN ('new', 'confirmed', 'completed', 'cancelled'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_payment_status_check') THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_payment_status_check
      CHECK (payment_status IN ('unpaid', 'partial', 'paid', 'overpaid'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_booking_code_unique') THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_booking_code_unique UNIQUE (booking_code);
  END IF;
END $$;

-- Helpful indexes on bookings
CREATE INDEX IF NOT EXISTS idx_bookings_status ON public.bookings(status);
CREATE INDEX IF NOT EXISTS idx_bookings_payment_status ON public.bookings(payment_status);
CREATE INDEX IF NOT EXISTS idx_bookings_date ON public.bookings(date);
CREATE INDEX IF NOT EXISTS idx_bookings_driver_id ON public.bookings(driver_id) WHERE driver_id IS NOT NULL;

-- 3. Trigger function to auto-generate booking_code (handles invalid/non-ISO dates safely)
CREATE OR REPLACE FUNCTION public.generate_booking_code()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_date_part text;
BEGIN
  IF NEW.booking_code IS NULL OR btrim(NEW.booking_code) = '' THEN
    IF NEW.date IS NOT NULL AND NEW.date ~ '^\d{4}-\d{2}-\d{2}$' THEN
      v_date_part := to_char(NEW.date::date, 'YYMMDD');
    ELSE
      v_date_part := to_char(COALESCE(NEW.created_at, now())::date, 'YYMMDD');
    END IF;
    NEW.booking_code := 'BK-' || v_date_part || '-' || lpad(nextval('public.booking_code_seq')::text, 4, '0');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bookings_generate_code ON public.bookings;
CREATE TRIGGER trg_bookings_generate_code
  BEFORE INSERT ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.generate_booking_code();

-- Backfill booking_code ONLY for rows missing it (deterministic order, never overwrites existing)
DO $$
DECLARE
  r record;
  v_date_part text;
BEGIN
  FOR r IN
    SELECT id, date, created_at
    FROM public.bookings
    WHERE booking_code IS NULL OR btrim(booking_code) = ''
    ORDER BY created_at ASC NULLS LAST, id ASC
  LOOP
    IF r.date IS NOT NULL AND r.date ~ '^\d{4}-\d{2}-\d{2}$' THEN
      v_date_part := to_char(r.date::date, 'YYMMDD');
    ELSE
      v_date_part := to_char(COALESCE(r.created_at, now())::date, 'YYMMDD');
    END IF;
    UPDATE public.bookings
    SET booking_code = 'BK-' || v_date_part || '-' || lpad(nextval('public.booking_code_seq')::text, 4, '0')
    WHERE id = r.id;
  END LOOP;
END $$;

-- 4. Table: public.booking_payments (each payment/deposit/refund is its own row)
CREATE TABLE IF NOT EXISTS public.booking_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  payment_type text NOT NULL DEFAULT 'payment' CHECK (payment_type IN ('deposit', 'payment', 'refund')),
  paid_at timestamptz NOT NULL DEFAULT now(),
  amount integer NOT NULL CHECK (amount > 0),
  method text NOT NULL CHECK (method IN ('cash', 'transfer', 'card')),
  collector_type text NOT NULL CHECK (collector_type IN ('driver', 'office')),
  collected_by_driver_id uuid REFERENCES public.drivers(id) ON DELETE SET NULL,
  collector_name text NOT NULL DEFAULT '',
  note text,
  receipt_url text,
  source text NOT NULL DEFAULT 'admin' CHECK (source IN ('admin', 'driver')),
  reconciled boolean NOT NULL DEFAULT false,
  reconciled_at timestamptz,
  reconciled_by text,
  is_deleted boolean NOT NULL DEFAULT false,
  deleted_at timestamptz,
  deleted_by text,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT booking_payments_driver_required_check CHECK (
    (collector_type = 'driver' AND collected_by_driver_id IS NOT NULL)
    OR collector_type = 'office'
  )
);

CREATE INDEX IF NOT EXISTS idx_booking_payments_booking_active
  ON public.booking_payments(booking_id) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_booking_payments_paid_at_active
  ON public.booking_payments(paid_at DESC) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_booking_payments_driver_unreconciled
  ON public.booking_payments(collected_by_driver_id)
  WHERE is_deleted = false AND collector_type = 'driver' AND reconciled = false;

-- 5. Table: public.booking_payment_logs (append-only audit history)
CREATE TABLE IF NOT EXISTS public.booking_payment_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid,
  booking_id uuid,
  booking_code text,
  action text NOT NULL CHECK (action IN ('insert', 'update', 'soft_delete', 'reconcile', 'unreconcile', 'lock', 'unlock')),
  old_data jsonb,
  new_data jsonb,
  actor_name text,
  actor_role text,
  actor_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_booking_payment_logs_booking
  ON public.booking_payment_logs(booking_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_booking_payment_logs_payment
  ON public.booking_payment_logs(payment_id, created_at DESC);

-- 6. Guard trigger: prevent mutating payments of a locked booking
CREATE OR REPLACE FUNCTION public.guard_locked_booking_payments()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_locked boolean;
  v_booking_id uuid;
BEGIN
  v_booking_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.booking_id ELSE NEW.booking_id END;
  SELECT is_locked INTO v_locked FROM public.bookings WHERE id = v_booking_id;

  IF COALESCE(v_locked, false) THEN
    RAISE EXCEPTION 'Chuyến đã khóa đối soát. Vui lòng mở khóa trước khi thay đổi khoản thu!';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.updated_at := now();
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_locked_booking_payments ON public.booking_payments;
CREATE TRIGGER trg_guard_locked_booking_payments
  BEFORE INSERT OR UPDATE OR DELETE ON public.booking_payments
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_locked_booking_payments();

-- 7. Recalculate bookings.deposit_amount, paid_amount, payment_status helper
CREATE OR REPLACE FUNCTION public.recalc_booking_payment_totals(p_booking_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total_price integer;
  v_deposit integer;
  v_paid integer;
  v_status text;
BEGIN
  SELECT COALESCE(total_price, 0) INTO v_total_price
  FROM public.bookings
  WHERE id = p_booking_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT
    COALESCE(SUM(amount) FILTER (WHERE payment_type = 'deposit' AND NOT is_deleted), 0),
    COALESCE(SUM(
      CASE WHEN payment_type = 'refund' THEN -amount ELSE amount END
    ) FILTER (WHERE NOT is_deleted), 0)
  INTO v_deposit, v_paid
  FROM public.booking_payments
  WHERE booking_id = p_booking_id;

  IF v_paid <= 0 THEN
    v_status := 'unpaid';
  ELSIF v_total_price > 0 AND v_paid > v_total_price THEN
    v_status := 'overpaid';
  ELSIF v_total_price > 0 AND v_paid = v_total_price THEN
    v_status := 'paid';
  ELSIF v_total_price = 0 AND v_paid > 0 THEN
    v_status := 'paid';
  ELSE
    v_status := 'partial';
  END IF;

  UPDATE public.bookings
  SET
    deposit_amount = v_deposit,
    paid_amount = v_paid,
    payment_status = v_status
  WHERE id = p_booking_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_fn_booking_payments_recalc()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.recalc_booking_payment_totals(OLD.booking_id);
  ELSE
    PERFORM public.recalc_booking_payment_totals(NEW.booking_id);
    IF TG_OP = 'UPDATE' AND OLD.booking_id IS DISTINCT FROM NEW.booking_id THEN
      PERFORM public.recalc_booking_payment_totals(OLD.booking_id);
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_booking_payments_recalc ON public.booking_payments;
CREATE TRIGGER trg_booking_payments_recalc
  AFTER INSERT OR UPDATE OR DELETE ON public.booking_payments
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_booking_payments_recalc();

-- Also recalc payment_status when bookings.total_price is edited
CREATE OR REPLACE FUNCTION public.trg_fn_booking_price_sync_payment_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_total_price integer := COALESCE(NEW.total_price, 0);
  v_paid integer := COALESCE(NEW.paid_amount, 0);
BEGIN
  IF v_paid <= 0 THEN
    NEW.payment_status := 'unpaid';
  ELSIF v_total_price > 0 AND v_paid > v_total_price THEN
    NEW.payment_status := 'overpaid';
  ELSIF v_total_price > 0 AND v_paid = v_total_price THEN
    NEW.payment_status := 'paid';
  ELSIF v_total_price = 0 AND v_paid > 0 THEN
    NEW.payment_status := 'paid';
  ELSE
    NEW.payment_status := 'partial';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_booking_price_sync_payment_status ON public.bookings;
CREATE TRIGGER trg_booking_price_sync_payment_status
  BEFORE UPDATE OF total_price ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_booking_price_sync_payment_status();

-- 8. Audit log trigger on booking_payments
CREATE OR REPLACE FUNCTION public.trg_fn_log_booking_payments()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_action text;
  v_booking_code text;
  v_actor_name text;
  v_actor_role text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_action := 'insert';
    SELECT booking_code INTO v_booking_code FROM public.bookings WHERE id = NEW.booking_id;
    v_actor_name := COALESCE(NEW.created_by, NEW.collector_name, 'system');
    v_actor_role := NEW.source;

    INSERT INTO public.booking_payment_logs (
      payment_id, booking_id, booking_code, action, old_data, new_data, actor_name, actor_role, actor_id
    ) VALUES (
      NEW.id, NEW.booking_id, v_booking_code, v_action, NULL, to_jsonb(NEW),
      v_actor_name, v_actor_role, auth.uid()::text
    );
  ELSIF TG_OP = 'UPDATE' THEN
    SELECT booking_code INTO v_booking_code FROM public.bookings WHERE id = NEW.booking_id;
    IF OLD.is_deleted = false AND NEW.is_deleted = true THEN
      v_action := 'soft_delete';
      v_actor_name := COALESCE(NEW.deleted_by, NEW.updated_by, 'admin');
    ELSIF OLD.reconciled = false AND NEW.reconciled = true THEN
      v_action := 'reconcile';
      v_actor_name := COALESCE(NEW.reconciled_by, NEW.updated_by, 'admin');
    ELSIF OLD.reconciled = true AND NEW.reconciled = false THEN
      v_action := 'unreconcile';
      v_actor_name := COALESCE(NEW.reconciled_by, NEW.updated_by, 'admin');
    ELSE
      v_action := 'update';
      v_actor_name := COALESCE(NEW.updated_by, 'admin');
    END IF;

    INSERT INTO public.booking_payment_logs (
      payment_id, booking_id, booking_code, action, old_data, new_data, actor_name, actor_role, actor_id
    ) VALUES (
      NEW.id, NEW.booking_id, v_booking_code, v_action, to_jsonb(OLD), to_jsonb(NEW),
      v_actor_name, 'admin', auth.uid()::text
    );
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_log_booking_payments ON public.booking_payments;
CREATE TRIGGER trg_log_booking_payments
  AFTER INSERT OR UPDATE ON public.booking_payments
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_log_booking_payments();

-- 9. Lock / Unlock booking RPC (always logs to booking_payment_logs)
CREATE OR REPLACE FUNCTION public.set_booking_lock(
  p_booking_id uuid,
  p_locked boolean,
  p_actor_name text DEFAULT 'admin'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking record;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Bạn cần đăng nhập quản trị để khóa/mở khóa chuyến!';
  END IF;

  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy booking!';
  END IF;

  UPDATE public.bookings
  SET
    is_locked = p_locked,
    locked_at = CASE WHEN p_locked THEN now() ELSE NULL END,
    locked_by = CASE WHEN p_locked THEN p_actor_name ELSE NULL END
  WHERE id = p_booking_id;

  INSERT INTO public.booking_payment_logs (
    payment_id, booking_id, booking_code, action, old_data, new_data, actor_name, actor_role, actor_id
  ) VALUES (
    NULL,
    p_booking_id,
    v_booking.booking_code,
    CASE WHEN p_locked THEN 'lock' ELSE 'unlock' END,
    jsonb_build_object('is_locked', v_booking.is_locked),
    jsonb_build_object('is_locked', p_locked),
    COALESCE(NULLIF(btrim(p_actor_name), ''), 'admin'),
    'admin',
    auth.uid()::text
  );

  RETURN jsonb_build_object('success', true, 'is_locked', p_locked);
END;
$$;

-- 10. Driver payment submission RPC (validates driver ownership & unlocked booking)
CREATE OR REPLACE FUNCTION public.driver_record_payment(
  p_driver_id uuid,
  p_booking_id uuid,
  p_amount integer,
  p_method text,
  p_note text DEFAULT NULL,
  p_receipt_url text DEFAULT NULL,
  p_paid_at timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_driver record;
  v_booking record;
  v_is_assigned boolean;
  v_payment record;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Số tiền thu phải lớn hơn 0!';
  END IF;

  IF p_method NOT IN ('cash', 'transfer', 'card') THEN
    RAISE EXCEPTION 'Hình thức thu không hợp lệ!';
  END IF;

  SELECT id, full_name, is_active INTO v_driver
  FROM public.drivers
  WHERE id = p_driver_id AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tài xế không tồn tại hoặc đã bị khóa!';
  END IF;

  SELECT id, booking_code, is_locked, driver_id INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy booking!';
  END IF;

  IF COALESCE(v_booking.is_locked, false) THEN
    RAISE EXCEPTION 'Chuyến đã được đối soát và khóa, không thể thêm khoản thu!';
  END IF;

  SELECT (
    v_booking.driver_id = p_driver_id
    OR EXISTS (
      SELECT 1 FROM public.driver_assignments da
      WHERE da.booking_id = p_booking_id AND da.driver_id = p_driver_id
    )
  ) INTO v_is_assigned;

  IF NOT v_is_assigned THEN
    RAISE EXCEPTION 'Bạn không được phân công chuyến này!';
  END IF;

  INSERT INTO public.booking_payments (
    booking_id, payment_type, paid_at, amount, method,
    collector_type, collected_by_driver_id, collector_name,
    note, receipt_url, source, reconciled, created_by, updated_by
  ) VALUES (
    p_booking_id, 'payment', COALESCE(p_paid_at, now()), p_amount, p_method,
    'driver', v_driver.id, v_driver.full_name,
    p_note, p_receipt_url, 'driver', false, v_driver.full_name, v_driver.full_name
  )
  RETURNING * INTO v_payment;

  RETURN jsonb_build_object(
    'success', true,
    'payment', to_jsonb(v_payment)
  );
END;
$$;

-- 11. Safer delete_booking_cascade (blocks deleting locked bookings or bookings with payment history)
CREATE OR REPLACE FUNCTION public.delete_booking_cascade(p_booking_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_locked boolean;
  v_payment_count integer;
BEGIN
  SELECT is_locked INTO v_locked FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy booking!';
  END IF;

  IF COALESCE(v_locked, false) THEN
    RAISE EXCEPTION 'Không thể xóa booking đã khóa đối soát!';
  END IF;

  SELECT count(*) INTO v_payment_count FROM public.booking_payments WHERE booking_id = p_booking_id;
  IF v_payment_count > 0 THEN
    RAISE EXCEPTION 'Booking này đã có lịch sử thu tiền (% dòng), không thể xóa cứng để bảo toàn chứng từ!', v_payment_count;
  END IF;

  DELETE FROM public.driver_assignments WHERE booking_id = p_booking_id;
  DELETE FROM public.bookings WHERE id = p_booking_id;
END;
$$;

-- 12. Update get_driver_assignments to avoid id/status collision & return payment fields
CREATE OR REPLACE FUNCTION public.get_driver_assignments(p_driver_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result jsonb;
BEGIN
  SELECT jsonb_agg(row_to_json(t))
  INTO result
  FROM (
    SELECT
      b.*,
      da.id AS assignment_id,
      da.status AS assignment_status,
      da.driver_pay,
      da.vehicle_id AS assignment_vehicle_id,
      b.id AS booking_id,
      b.status AS booking_status
    FROM public.driver_assignments da
    INNER JOIN public.bookings b ON da.booking_id = b.id
    WHERE da.driver_id = p_driver_id
    ORDER BY b.date DESC, b.time DESC
  ) t;

  RETURN COALESCE(result, '[]'::jsonb);
END;
$$;

-- 13. Update get_driver_salary to include booking_code & avoid id/status collision
CREATE OR REPLACE FUNCTION public.get_driver_salary(p_driver_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result jsonb;
BEGIN
  SELECT jsonb_agg(row_to_json(t))
  INTO result
  FROM (
    SELECT
      b.*,
      da.id AS assignment_id,
      da.status AS assignment_status,
      da.driver_pay,
      da.paid,
      da.paid_at,
      b.id AS booking_id,
      b.status AS booking_status
    FROM public.driver_assignments da
    INNER JOIN public.bookings b ON da.booking_id = b.id
    WHERE da.driver_id = p_driver_id
      AND da.paid = TRUE
    ORDER BY da.id DESC
  ) t;

  RETURN COALESCE(result, '[]'::jsonb);
END;
$$;

-- 14. RLS & Grants for new tables
ALTER TABLE public.booking_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_payment_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.booking_payments FROM anon;
REVOKE ALL ON public.booking_payment_logs FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.booking_payments TO authenticated;
GRANT SELECT, INSERT ON public.booking_payment_logs TO authenticated;

DROP POLICY IF EXISTS "booking_payments_auth_select" ON public.booking_payments;
CREATE POLICY "booking_payments_auth_select" ON public.booking_payments
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "booking_payments_auth_insert" ON public.booking_payments;
CREATE POLICY "booking_payments_auth_insert" ON public.booking_payments
  FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "booking_payments_auth_update" ON public.booking_payments;
CREATE POLICY "booking_payments_auth_update" ON public.booking_payments
  FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "booking_payment_logs_auth_select" ON public.booking_payment_logs;
CREATE POLICY "booking_payment_logs_auth_select" ON public.booking_payment_logs
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "booking_payment_logs_auth_insert" ON public.booking_payment_logs;
CREATE POLICY "booking_payment_logs_auth_insert" ON public.booking_payment_logs
  FOR INSERT TO authenticated WITH CHECK (true);

-- Explicit grants for RPCs
REVOKE EXECUTE ON FUNCTION public.recalc_booking_payment_totals(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recalc_booking_payment_totals(uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.set_booking_lock(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_booking_lock(uuid, boolean, text) TO authenticated, service_role;

-- 15. Storage bucket for payment receipts (max 5MB, images only)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'payment-receipts',
  'payment-receipts',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "payment_receipts_auth_select" ON storage.objects;
CREATE POLICY "payment_receipts_auth_select" ON storage.objects
  FOR SELECT TO authenticated USING (bucket_id = 'payment-receipts');

DROP POLICY IF EXISTS "payment_receipts_auth_insert" ON storage.objects;
CREATE POLICY "payment_receipts_auth_insert" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (bucket_id = 'payment-receipts');

DROP POLICY IF EXISTS "payment_receipts_auth_update" ON storage.objects;
CREATE POLICY "payment_receipts_auth_update" ON storage.objects
  FOR UPDATE TO authenticated USING (bucket_id = 'payment-receipts') WITH CHECK (bucket_id = 'payment-receipts');
