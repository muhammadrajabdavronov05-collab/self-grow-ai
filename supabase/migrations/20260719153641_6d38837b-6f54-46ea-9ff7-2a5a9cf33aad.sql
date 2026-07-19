
-- Move has_role out of the exposed public schema so signed-in users cannot call
-- it directly via the Data API, while RLS policies can still reference it.
CREATE SCHEMA IF NOT EXISTS private;

CREATE OR REPLACE FUNCTION private.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;

REVOKE ALL ON FUNCTION private.has_role(uuid, public.app_role) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.has_role(uuid, public.app_role) TO service_role;

-- Rewrite public.has_role to delegate, and drop EXECUTE from signed-in users.
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  select private.has_role(_user_id, _role)
$$;

REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO service_role;

-- Update policies that call public.has_role to call private.has_role instead
-- (policies run with definer-like access to referenced functions regardless of caller EXECUTE grants).
DO $$
DECLARE
  r record;
  new_qual text;
  new_check text;
  sql text;
BEGIN
  FOR r IN
    SELECT n.nspname, c.relname, p.polname, p.polcmd,
           pg_get_expr(p.polqual, p.polrelid) AS qual,
           pg_get_expr(p.polwithcheck, p.polrelid) AS wcheck,
           (SELECT array_agg(rolname) FROM pg_roles WHERE oid = ANY(p.polroles)) AS roles
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND (pg_get_expr(p.polqual, p.polrelid) LIKE '%has_role(%'
        OR pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%has_role(%')
  LOOP
    new_qual := replace(coalesce(r.qual,''), 'has_role(', 'private.has_role(');
    new_check := replace(coalesce(r.wcheck,''), 'has_role(', 'private.has_role(');
    EXECUTE format('DROP POLICY %I ON %I.%I', r.polname, r.nspname, r.relname);
    sql := format('CREATE POLICY %I ON %I.%I FOR %s TO %s',
      r.polname, r.nspname, r.relname,
      CASE r.polcmd WHEN 'r' THEN 'SELECT' WHEN 'a' THEN 'INSERT' WHEN 'w' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' ELSE 'ALL' END,
      array_to_string(r.roles, ', '));
    IF r.qual IS NOT NULL THEN sql := sql || ' USING (' || new_qual || ')'; END IF;
    IF r.wcheck IS NOT NULL THEN sql := sql || ' WITH CHECK (' || new_check || ')'; END IF;
    EXECUTE sql;
  END LOOP;
END $$;
