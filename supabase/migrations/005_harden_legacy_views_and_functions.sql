-- =============================================================================
-- Migration 005: Harden legacy views & trigger functions
-- Eliminates security_definer_view errors and function_search_path_mutable warnings.
-- Safe, non-destructive metadata change.
-- =============================================================================

ALTER VIEW public.v_revenue_by_day SET (security_invoker = true);
ALTER VIEW public.v_revenue_by_month SET (security_invoker = true);
ALTER VIEW public.v_driver_revenue_total SET (security_invoker = true);

ALTER FUNCTION public.balance_taxi_share() SET search_path = public;
ALTER FUNCTION public.sync_reverse_route() SET search_path = public;
ALTER FUNCTION public.create_driver_salary_on_complete() SET search_path = public;

REVOKE EXECUTE ON FUNCTION public.create_driver_salary_on_complete() FROM PUBLIC, anon, authenticated;
