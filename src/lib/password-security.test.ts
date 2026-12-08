import { beforeEach, describe, expect, it } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { changeAccountPassword, resetRecoveredPassword, setPasswordRecoveryUser } from "./password-security";

let updates: unknown[] = [];
const auth = {
  getUser: async () => ({ data: { user: { id: "test-user" } }, error: null }),
  updateUser: async (attributes: unknown) => { updates.push(attributes); return { data: {}, error: null }; },
} as unknown as SupabaseClient["auth"];

beforeEach(() => { updates = []; setPasswordRecoveryUser(null); });
describe("account password security", () => {
  it("requires the current password for a signed-in change", async () => {
    await expect(changeAccountPassword(auth, "", "new-password", "new-password")).rejects.toThrow("current password");
    expect(updates).toHaveLength(0);
  });
  it("sends the current password with a signed-in change", async () => {
    await changeAccountPassword(auth, "old-password", "new-password", "new-password");
    expect(updates).toEqual([{ password: "new-password", current_password: "old-password" }]);
  });
  it("rejects mismatched new passwords", async () => {
    await expect(changeAccountPassword(auth, "old-password", "new-password", "different-password")).rejects.toThrow("do not match");
    expect(updates).toHaveLength(0);
  });
  it("rejects a normal session as password recovery", async () => {
    await expect(resetRecoveredPassword(auth, "new-password", "new-password")).rejects.toThrow("expired or is invalid");
    expect(updates).toHaveLength(0);
  });
  it("does not require the current password for verified recovery", async () => {
    setPasswordRecoveryUser("test-user");
    await resetRecoveredPassword(auth, "new-password", "new-password");
    expect(updates).toEqual([{ password: "new-password" }]);
    await expect(resetRecoveredPassword(auth, "another-password", "another-password")).rejects.toThrow("expired or is invalid");
  });
  it("rejects recovery authorization from a different user", async () => {
    setPasswordRecoveryUser("another-user");
    await expect(resetRecoveredPassword(auth, "new-password", "new-password")).rejects.toThrow("expired or is invalid");
    expect(updates).toHaveLength(0);
  });
  it("keeps provider password policy failures visible", async () => {
    const rejected = { ...auth, updateUser: async () => ({ error: new Error("Current password is incorrect") }) } as unknown as SupabaseClient["auth"];
    await expect(changeAccountPassword(rejected, "wrong-password", "new-password", "new-password")).rejects.toThrow("Current password is incorrect");
  });
});