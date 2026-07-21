REVOKE ALL ON FUNCTION public.normalize_admin_user_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.normalize_admin_user_role() FROM anon;
REVOKE ALL ON FUNCTION public.normalize_admin_user_role() FROM authenticated;
REVOKE ALL ON FUNCTION public.normalize_admin_user_role() FROM service_role;