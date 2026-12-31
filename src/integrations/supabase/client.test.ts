import { afterEach, describe, expect, it, vi } from "vitest";

describe("supabase client SSR runtime env fallback", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.resetModules();
  });

  it("falls back to runtime serverEnv.VITE_SUPABASE_* when build-time import.meta.env is empty", async () => {
    const { resolveSupabaseClientEnv } = await import("./client");

    const resolved = resolveSupabaseClientEnv(
      {},
      {
        VITE_SUPABASE_URL: "https://example-project.supabase.co",
        VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_key_123",
      },
    );

    expect(resolved).toEqual({
      url: "https://example-project.supabase.co",
      publishableKey: "sb_publishable_test_key_123",
    });
  });

  it("initializes lazy supabase proxy without window/localStorage on SSR using runtime VITE_SUPABASE_*", async () => {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_PUBLISHABLE_KEY;
    process.env.VITE_SUPABASE_URL = "https://example-project.supabase.co";
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test_key_123";

    const { supabase } = await import("./client");
    expect(() => supabase.auth).not.toThrow();
  });
});
