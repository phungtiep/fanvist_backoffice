-- =============================================================================
-- Migration 003: Hardening — Revoke direct RPC EXECUTE on internal trigger functions
-- Triggers continue executing normally under Postgres.
-- =============================================================================

REVOKE EXECUTE ON FUNCTION public.sync_booking_to_driver_assignment() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.trg_fn_booking_payments_recalc() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.trg_fn_log_booking_payments() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_locked_booking_payments() FROM PUBLIC, anon, authenticated;
