// Shared helpers for RC1 test harness. No secrets are logged.
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

export const SUPABASE_URL = process.env.SUPABASE_URL;
export const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
export const PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;

if (!SUPABASE_URL || !SERVICE_KEY || !PUBLISHABLE_KEY) {
  throw new Error("Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / SUPABASE_PUBLISHABLE_KEY");
}

export const RUN_ID =
  process.env.RC1_RUN_ID || `rc1-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
export const TAG = `[${RUN_ID}]`;

export const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

export function anonClient() {
  return createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: { params: { eventsPerSecond: 20 } },
  });
}

export async function userClient(access_token, refresh_token) {
  const c = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${access_token}` } },
    realtime: { params: { eventsPerSecond: 20 } },
  });
  await c.auth.setSession({ access_token, refresh_token });
  c.realtime.setAuth(access_token);
  return c;
}

export function makeEmail(role) {
  return `${RUN_ID}-${role}@rc1.test.local`;
}

export async function createUser(role) {
  const email = makeEmail(role);
  const password = `Rc1!${randomUUID()}`; // never logged
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { rc1_run: RUN_ID, role },
  });
  if (error) throw new Error(`createUser(${role}) failed: ${error.message}`);
  const uid = data.user.id;
  // Ensure profile row exists (handle_new_user trigger should already do it)
  await admin.from("profiles").upsert({ id: uid, display_name: `RC1 ${role}` });
  // Sign in to get session tokens
  const anon = anonClient();
  const { data: sess, error: sErr } = await anon.auth.signInWithPassword({ email, password });
  if (sErr) throw new Error(`signIn(${role}) failed: ${sErr.message}`);
  return {
    role,
    email,
    id: uid,
    access_token: sess.session.access_token,
    refresh_token: sess.session.refresh_token,
  };
}

export const results = [];
export function record(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail });
  const badge = ok ? "PASS" : "FAIL";
  const line = detail ? ` — ${String(detail).slice(0, 200)}` : "";
  console.log(`  ${badge}  ${name}${line}`);
}
export function summary() {
  const pass = results.filter((r) => r.ok).length;
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n=== SUMMARY: ${pass} pass / ${fail} fail (${results.length} total) ===`);
  return { pass, fail, results };
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
