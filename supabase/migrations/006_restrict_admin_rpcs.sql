-- =============================================================================
-- Migration 006: Restrict admin-only RPCs from anon/PUBLIC execution
-- =============================================================================

REVOKE EXECUTE ON FUNCTION public.delete_booking_cascade(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_booking_cascade(uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.get_my_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_role() TO authenticated, service_role;
