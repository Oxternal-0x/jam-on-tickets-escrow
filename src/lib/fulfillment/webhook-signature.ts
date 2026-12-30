// Generic HMAC-SHA256 webhook verification over `${timestamp}.${body}`.
// Real providers may define their own scheme; adapters can override.
import { createHmac, timingSafeEqual } from "crypto";

export const WEBHOOK_TOLERANCE_MS = 5 * 60_000;

export function signWebhook(secret: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

export function verifyHmacWebhook(input: {
  headers: Headers;
  rawBody: string;
  secret: string;
  nowMs: number;
}): boolean {
  const sig = input.headers.get("x-jam-signature") ?? "";
  const ts = input.headers.get("x-jam-timestamp") ?? "";
  if (!input.secret || !/^[0-9a-f]{64}$/.test(sig) || !/^\d{10,13}$/.test(ts)) return false;
  const tsMs = ts.length === 10 ? Number(ts) * 1000 : Number(ts);
  if (Math.abs(input.nowMs - tsMs) > WEBHOOK_TOLERANCE_MS) return false;
  const expected = signWebhook(input.secret, ts, input.rawBody);
  return timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(expected, "hex"));
}
