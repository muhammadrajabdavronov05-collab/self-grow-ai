DELETE FROM public.user_roles ur
WHERE ur.role = 'user'
  AND EXISTS (
    SELECT 1
    FROM public.user_roles admin_role
    WHERE admin_role.user_id = ur.user_id
      AND admin_role.role = 'admin'
  );