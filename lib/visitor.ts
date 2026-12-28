import { createHash, randomBytes } from "node:crypto";

/**
 * The hosted app has no login. Instead, each browser holds a random secret in
 * a cookie, and that secret decides which database file it can open. The
 * "__Host-" prefix stops other subdomains from setting this cookie.
 */
export const VISITOR_COOKIE = "__Host-call-maa-visitor";

export const VISITOR_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: "lax",
  path: "/",
  maxAge: 60 * 60 * 24 * 365,
} as const;

export function newVisitorId(): string {
  return randomBytes(32).toString("hex");
}

export function isVisitorId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

/** Uses a hash, so the names of stored files never reveal a visitor's secret. */
export function visitorKey(visitorId: string): string {
  if (!isVisitorId(visitorId)) throw new Error("Invalid visitor id.");
  return createHash("sha256").update(visitorId).digest("hex");
}

export function snapshotPath(visitorId: string): string {
  return `call-maa/visitors/${visitorKey(visitorId)}.db`;
}
