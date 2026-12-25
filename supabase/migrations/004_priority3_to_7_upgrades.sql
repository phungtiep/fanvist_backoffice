-- =============================================================================
-- Migration 004: Priorities 3, 4, 5, 6, 7 — Safe Additive Upgrades
-- Does NOT delete or destructively alter existing data.
-- =============================================================================

-- -------------------------
-- PRIORITY 3: CUSTOMERS
-- -------------------------
CREATE TABLE IF NOT EXISTS public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL,
  phone text NOT NULL UNIQUE,
  email text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_customers_phone ON public.customers(phone);

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL;

-- Safely populate customers from existing non-empty normalized phones (no booking overwritten)
INSERT INTO public.customers (full_name, phone, email)
SELECT DISTINCT ON (regexp_replace(b.phone, '\s+', '', 'g'))
  COALESCE(NULLIF(btrim(b.full_name), ''), 'Khách hàng'),
  regexp_replace(b.phone, '\s+', '', 'g'),
  NULLIF(btrim(b.email), '')
FROM public.bookings b
WHERE b.phone IS NOT NULL
  AND regexp_replace(b.phone, '\s+', '', 'g') <> ''
ORDER BY regexp_replace(b.phone, '\s+', '', 'g'), b.created_at DESC NULLS LAST
ON CONFLICT (phone) DO NOTHING;

-- Customer stats view (security_invoker = true)
CREATE OR REPLACE VIEW public.v_customer_stats
WITH (security_invoker = true)
AS
SELECT
  c.id,
  c.full_name,
  c.phone,
  c.email,
  c.note,
  c.created_at,
  COUNT(b.id) AS trip_count,
  COALESCE(SUM(COALESCE(b.total_price, 0)), 0) AS total_spent,
  COALESCE(SUM(COALESCE(b.paid_amount, 0)), 0) AS total_paid,
  COALESCE(SUM(COALESCE(b.remaining_amount, 0)), 0) AS total_debt,
  MAX(b.date) AS last_trip_date
FROM public.customers c
LEFT JOIN public.bookings b
  ON b.customer_id = c.id
  OR regexp_replace(COALESCE(b.phone, ''), '\s+', '', 'g') = c.phone
GROUP BY c.id;

-- -------------------------
-- PRIORITY 4: TRIP & VEHICLE EXPENSES
-- -------------------------
ALTER TABLE public.driver_assignments
  ADD COLUMN IF NOT EXISTS fuel_cost numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS parking_cost numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS other_cost numeric NOT NULL DEFAULT 0;

ALTER TABLE public.vehicles
  ADD COLUMN IF NOT EXISTS inspection_expiry date,
  ADD COLUMN IF NOT EXISTS insurance_expiry date,
  ADD COLUMN IF NOT EXISTS next_maintenance_date date,
  ADD COLUMN IF NOT EXISTS next_oil_change_date date,
  ADD COLUMN IF NOT EXISTS road_fee_expiry date;

CREATE TABLE IF NOT EXISTS public.vehicle_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  expense_date date NOT NULL DEFAULT CURRENT_DATE,
  category text NOT NULL CHECK (category IN ('maintenance', 'inspection', 'insurance', 'oil_change', 'repair', 'fuel', 'other')),
  amount integer NOT NULL CHECK (amount >= 0),
  odometer_km integer,
  next_due_date date,
  note text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vehicle_expenses_vehicle_date
  ON public.vehicle_expenses(vehicle_id, expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_vehicle_expenses_date
  ON public.vehicle_expenses(expense_date DESC);

-- Update sync trigger to include fuel_cost, parking_cost, other_cost in company_profit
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
  v_other_expenses numeric := 0;
  v_driver_pay integer := 0;
  v_company_profit integer := 0;
  v_next_status text;
  v_valid_iso_date boolean;
BEGIN
  SELECT * INTO v_existing
  FROM public.driver_assignments
  WHERE booking_id = NEW.id
  LIMIT 1;

  IF NEW.driver_id IS NULL AND v_existing.id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND NEW.driver_id IS NOT DISTINCT FROM OLD.driver_id
     AND NEW.vehicle_id IS NOT DISTINCT FROM OLD.vehicle_id
     AND NEW.total_price IS NOT DISTINCT FROM OLD.total_price
     AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF NEW.driver_id IS NOT NULL THEN
    SELECT COALESCE(commission_rate, 0) INTO v_commission
    FROM public.drivers
    WHERE id = NEW.driver_id;
  END IF;

  v_toll := COALESCE(v_existing.toll_fees, 0);
  v_other_expenses := COALESCE(v_existing.fuel_cost, 0) + COALESCE(v_existing.parking_cost, 0) + COALESCE(v_existing.other_cost, 0);
  v_valid_iso_date := (NEW.date IS NOT NULL AND NEW.date ~ '^\d{4}-\d{2}-\d{2}$');

  IF NEW.driver_id IS NOT NULL THEN
    v_driver_pay := round((v_total - v_toll) * (v_commission / 100.0))::integer;
  ELSE
    v_driver_pay := 0;
  END IF;

  v_company_profit := v_total - v_driver_pay - round(v_toll + v_other_expenses)::integer;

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
REVOKE EXECUTE ON FUNCTION public.sync_booking_to_driver_assignment() FROM PUBLIC, anon, authenticated;

-- -------------------------
-- PRIORITY 5: MULTI-LEG BOOKINGS & CUSTOM ROUTE/CAR
-- -------------------------
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS custom_route text,
  ADD COLUMN IF NOT EXISTS custom_car_type text;

CREATE TABLE IF NOT EXISTS public.booking_legs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  leg_order integer NOT NULL DEFAULT 1,
  leg_date date NOT NULL,
  leg_time text,
  pickup_place text,
  dropoff_place text,
  route_label text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_booking_legs_booking ON public.booking_legs(booking_id, leg_order);

-- -------------------------
-- PRIORITY 6: RBAC & SYSTEM AUDIT LOGS
-- -------------------------
CREATE TABLE IF NOT EXISTS public.user_profiles (
  id uuid PRIMARY KEY,
  email text UNIQUE NOT NULL,
  full_name text,
  role text NOT NULL DEFAULT 'dispatcher' CHECK (role IN ('admin', 'dispatcher', 'accountant', 'driver')),
  driver_id uuid REFERENCES public.drivers(id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Helper function to resolve current authenticated user's role safely (never reads user_metadata)
-- Note: returns 'admin' if user_profiles is empty so existing admin logins aren't locked out before setup.
CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT role FROM public.user_profiles WHERE id = auth.uid() AND is_active = true),
    CASE
      WHEN EXISTS (SELECT 1 FROM public.user_profiles) THEN 'none'
      ELSE 'admin'
    END
  );
$$;

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_name text NOT NULL,
  record_id text,
  action text NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
  old_data jsonb,
  new_data jsonb,
  changed_fields text[],
  actor_email text,
  actor_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_table_record ON public.audit_logs(table_name, record_id);

CREATE OR REPLACE FUNCTION public.trg_fn_audit_log()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old jsonb;
  v_new jsonb;
  v_changed text[] := ARRAY[]::text[];
  v_key text;
  v_record_id text;
  v_email text;
BEGIN
  v_email := COALESCE(auth.jwt() ->> 'email', 'system');

  IF TG_OP = 'INSERT' THEN
    v_new := to_jsonb(NEW);
    v_record_id := COALESCE(v_new ->> 'id', '');
  ELSIF TG_OP = 'UPDATE' THEN
    v_old := to_jsonb(OLD);
    v_new := to_jsonb(NEW);
    v_record_id := COALESCE(v_new ->> 'id', v_old ->> 'id', '');
    FOR v_key IN SELECT jsonb_object_keys(v_new)
    LOOP
      IF (v_old -> v_key) IS DISTINCT FROM (v_new -> v_key) THEN
        v_changed := array_append(v_changed, v_key);
      END IF;
    END LOOP;
    IF array_length(v_changed, 1) IS NULL THEN
      RETURN NEW;
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    v_old := to_jsonb(OLD);
    v_record_id := COALESCE(v_old ->> 'id', '');
  END IF;

  INSERT INTO public.audit_logs (
    table_name, record_id, action, old_data, new_data, changed_fields, actor_email, actor_id
  ) VALUES (
    TG_TABLE_NAME, v_record_id, TG_OP, v_old, v_new, v_changed, v_email, auth.uid()::text
  );

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.trg_fn_audit_log() FROM PUBLIC, anon, authenticated;

-- Attach audit triggers to core tables
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'bookings', 'driver_assignments', 'drivers', 'vehicles',
    'vehicle_expenses', 'customers', 'routes', 'cars'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_audit_%I ON public.%I', v_tbl, v_tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_audit_%I AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.trg_fn_audit_log()',
      v_tbl, v_tbl
    );
  END LOOP;
END $$;

-- -------------------------
-- PRIORITY 7: DRIVER LICENSE & CAR LUGGAGE
-- -------------------------
ALTER TABLE public.drivers
  ADD COLUMN IF NOT EXISTS license_number text,
  ADD COLUMN IF NOT EXISTS license_expiry date;

ALTER TABLE public.cars
  ADD COLUMN IF NOT EXISTS luggage_count integer;

-- -------------------------
-- RLS & GRANTS FOR ALL NEW TABLES / VIEWS
-- -------------------------
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_legs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.customers, public.vehicle_expenses, public.booking_legs, public.user_profiles, public.audit_logs, public.v_customer_stats FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.customers, public.vehicle_expenses, public.booking_legs TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.user_profiles TO authenticated;
GRANT SELECT ON public.audit_logs, public.v_customer_stats TO authenticated;

-- customers policies
DROP POLICY IF EXISTS "customers_auth_all" ON public.customers;
CREATE POLICY "customers_auth_select" ON public.customers FOR SELECT TO authenticated USING (true);
CREATE POLICY "customers_auth_insert" ON public.customers FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "customers_auth_update" ON public.customers FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "customers_auth_delete" ON public.customers FOR DELETE TO authenticated USING (public.get_my_role() = 'admin');

-- vehicle_expenses policies
CREATE POLICY "vehicle_expenses_auth_select" ON public.vehicle_expenses FOR SELECT TO authenticated USING (true);
CREATE POLICY "vehicle_expenses_auth_insert" ON public.vehicle_expenses FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "vehicle_expenses_auth_update" ON public.vehicle_expenses FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "vehicle_expenses_auth_delete" ON public.vehicle_expenses FOR DELETE TO authenticated USING (public.get_my_role() IN ('admin', 'accountant'));

-- booking_legs policies
CREATE POLICY "booking_legs_auth_select" ON public.booking_legs FOR SELECT TO authenticated USING (true);
CREATE POLICY "booking_legs_auth_insert" ON public.booking_legs FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "booking_legs_auth_update" ON public.booking_legs FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "booking_legs_auth_delete" ON public.booking_legs FOR DELETE TO authenticated USING (true);

-- user_profiles policies (admin manages all; others read own)
CREATE POLICY "user_profiles_select" ON public.user_profiles FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.get_my_role() = 'admin');
CREATE POLICY "user_profiles_insert" ON public.user_profiles FOR INSERT TO authenticated
  WITH CHECK (public.get_my_role() = 'admin');
CREATE POLICY "user_profiles_update" ON public.user_profiles FOR UPDATE TO authenticated
  USING (public.get_my_role() = 'admin') WITH CHECK (public.get_my_role() = 'admin');

-- audit_logs policies (append-only via triggers, read by admin/accountant)
CREATE POLICY "audit_logs_select" ON public.audit_logs FOR SELECT TO authenticated
  USING (public.get_my_role() IN ('admin', 'accountant', 'dispatcher'));
