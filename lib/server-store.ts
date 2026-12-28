import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { get, put } from "@vercel/blob";
import { cookies } from "next/headers";
import { getStore, openStore, type MemoryStore } from "./store";
import { isVisitorId, newVisitorId, snapshotPath, VISITOR_COOKIE, VISITOR_COOKIE_OPTIONS } from "./visitor";

/**
 * Vercel Functions only have a temporary filesystem, so deployed builds keep
 * a private snapshot of each visitor's SQLite database in Vercel Blob and load
 * it for each request. Locally one database stays on disk through getStore().
 */
function usesBlobStore(): boolean {
  return (
    process.env.VERCEL === "1" &&
    Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN)
  );
}

/** The id in this browser's cookie, or null if it has not saved anything yet. */
async function currentVisitor(): Promise<string | null> {
  const value = (await cookies()).get(VISITOR_COOKIE)?.value;
  return isVisitorId(value) ? value : null;
}

async function loadSnapshot(visitorId: string | null): Promise<Buffer | null> {
  if (!visitorId) return null;
  const blob = await get(snapshotPath(visitorId), { access: "private", useCache: false });
  if (!blob || blob.statusCode !== 200) return null;
  return Buffer.from(await new Response(blob.stream).arrayBuffer());
}

async function saveSnapshot(visitorId: string, bytes: Buffer): Promise<void> {
  await put(snapshotPath(visitorId), bytes, {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/octet-stream",
    cacheControlMaxAge: 60,
  });
}

async function withTempStore<T>(work: (store: MemoryStore) => T | Promise<T>, snapshot: Buffer | null) {
  const dir = mkdtempSync(path.join(tmpdir(), "call-maa-"));
  const file = path.join(dir, "call-maa.db");
  let store: MemoryStore | null = null;
  try {
    if (snapshot) writeFileSync(file, snapshot);
    store = openStore(file);
    const result = await work(store);
    store.close();
    store = null;
    return { result, bytes: readFileSync(file) };
  } finally {
    store?.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Runs a read-only operation against this visitor's memory store. */
export async function readMemoryStore<T>(work: (store: MemoryStore) => T | Promise<T>): Promise<T> {
  if (!usesBlobStore()) return work(getStore());
  const { result } = await withTempStore(work, await loadSnapshot(await currentVisitor()));
  return result;
}

/**
 * Runs a change against this visitor's memory store and, on Vercel, writes the
 * updated database snapshot back to Blob. The first save sets the cookie.
 * `changed` skips the write when the operation had nothing to change (for
 * example deleting an unknown id).
 */
export async function updateMemoryStore<T>(
  work: (store: MemoryStore) => T | Promise<T>,
  changed: (result: T) => boolean = () => true,
): Promise<T> {
  if (!usesBlobStore()) return work(getStore());

  const existing = await currentVisitor();
  const { result, bytes } = await withTempStore(work, await loadSnapshot(existing));
  if (changed(result)) {
    const visitorId = existing ?? newVisitorId();
    await saveSnapshot(visitorId, bytes);
    (await cookies()).set(VISITOR_COOKIE, visitorId, VISITOR_COOKIE_OPTIONS);
  }
  return result;
}
