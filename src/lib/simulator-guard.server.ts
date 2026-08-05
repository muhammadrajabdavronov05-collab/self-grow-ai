// Server-only guards for the internal Developer Tools simulator.
import { getRequestUrl } from "@tanstack/react-start/server";

export { loadDeveloperSettings } from "./simulator.server";

export async function requireAdminUser(ctx: { supabase: any; userId: string }) {
  const { data, error } = await ctx.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", ctx.userId)
    .eq("role", "admin")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden: admin only");
}

export async function requireSimulatorEnabled() {
  const { loadDeveloperSettings } = await import("./simulator.server");
  const settings = await loadDeveloperSettings();
  if (!settings.simulator_enabled) {
    throw new Error("Simulator is disabled. Turn it on in Developer Tools first.");
  }
}

export function currentOrigin() {
  const url = getRequestUrl();
  return `${url.protocol}//${url.host}`;
}