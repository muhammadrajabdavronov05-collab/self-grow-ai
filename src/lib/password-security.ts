import type { SupabaseClient } from "@supabase/supabase-js";

// Recovery authorization is transient: a normal signed-in session is not enough.
let recoveryUserId: string | null = null;
const recoveryListeners = new Set<() => void>();
export function setPasswordRecoveryUser(userId: string | null) {
  recoveryUserId = userId;
  recoveryListeners.forEach((listener) => listener());
}
export function subscribePasswordRecovery(listener: () => void) {
  recoveryListeners.add(listener);
  return () => { recoveryListeners.delete(listener); };
}
export function getPasswordRecoveryUser() { return recoveryUserId; }
export function isPasswordRecoveryUser(userId: string) {
  return recoveryUserId === userId;
}

export function validateNewPassword(password: string, confirmation: string) {
  if (password.length < 6) throw new Error("Password must be at least 6 characters.");
  if (password !== confirmation) throw new Error("Passwords do not match.");
}

export async function changeAccountPassword(
  auth: SupabaseClient["auth"],
  currentPassword: string,
  password: string,
  confirmation: string,
) {
  if (!currentPassword) throw new Error("Enter your current password.");
  validateNewPassword(password, confirmation);
  if (currentPassword === password) throw new Error("Choose a different new password.");
  const { error } = await auth.updateUser({ password, current_password: currentPassword });
  if (error) throw error;
}

export async function resetRecoveredPassword(
  auth: SupabaseClient["auth"], password: string, confirmation: string,
) {
  validateNewPassword(password, confirmation);
  const { data, error } = await auth.getUser();
  if (error || !data.user || !isPasswordRecoveryUser(data.user.id)) {
    throw new Error("Your reset link has expired or is invalid. Request a new link.");
  }
  const { error: updateError } = await auth.updateUser({ password });
  if (updateError) throw updateError;
  setPasswordRecoveryUser(null);
}