CREATE OR REPLACE FUNCTION public.normalize_admin_user_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.role = 'admin' THEN
    DELETE FROM public.user_roles
    WHERE user_id = NEW.user_id
      AND role = 'user';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS normalize_admin_user_role_after_insert ON public.user_roles;

CREATE TRIGGER normalize_admin_user_role_after_insert
AFTER INSERT OR UPDATE OF role ON public.user_roles
FOR EACH ROW
WHEN (NEW.role = 'admin')
EXECUTE FUNCTION public.normalize_admin_user_role();