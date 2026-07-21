-- Restore the missing account-created hook so profiles and default roles are created reliably.
-- The role-specific admin grant remains handled by the authenticated server function.
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.handle_new_user();