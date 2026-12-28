import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { BlobPreconditionFailedError, get, put } from "@vercel/blob";
import { cookies } from "next/headers";
import { getStore, openStore, type MemoryStore } from "./store";
import { isVisitorId, newVisitorId, snapshotPath, VISITOR_COOKIE, VISITOR_COOKIE_OPTIONS, visitorKey } from "./visitor";

/**
 * Vercel Functions only have a temporary filesystem, so deployed builds keep
 * a private snapshot of each visitor's SQLite database in Vercel Blob and load
 * it for each request. Locally one database stays on disk through getStore().
 */
export function usesBlobStore(): boolean {
  return (
    process.env.VERCEL === "1" &&
    Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN)
  );
}

const SAVE_ATTEMPTS = 6;

/** The id in this browser's cookie, or null if it has not saved anything yet. */
async function currentVisitor(): Promise<string | null> {
  const value = (await cookies()).get(VISITOR_COOKIE)?.value;
  return isVisitorId(value) ? value : null;
}

/** A name for this browser's other stored files, or null if it has none yet. */
export async function currentVisitorKey(): Promise<string | null> {
  if (!usesBlobStore()) return "local";
  const visitorId = await currentVisitor();
  return visitorId ? visitorKey(visitorId) : null;
}

type Snapshot = { bytes: Buffer; etag: string };

async function loadSnapshot(visitorId: string | null): Promise<Snapshot | null> {
  if (!visitorId) return null;
  const blob = await get(snapshotPath(visitorId), { access: "private", useCache: false });
  if (!blob || blob.statusCode !== 200) return null;
  return { bytes: Buffer.from(await new Response(blob.stream).arrayBuffer()), etag: blob.blob.etag.replace(/^W\//, "") };
}

async function saveSnapshot(visitorId: string, bytes: Buffer, replaces: Snapshot | null): Promise<void> {
  await put(snapshotPath(visitorId), bytes, {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/octet-stream",
    cacheControlMaxAge: 60,
    // Refused if something else was saved since this copy was read.
    ...(replaces ? { ifMatch: replaces.etag } : {}),
  });
}

async function withTempStore<T>(work: (store: MemoryStore) => T | Promise<T>, snapshot: Snapshot | null) {
  const dir = mkdtempSync(path.join(tmpdir(), "call-maa-"));
  const file = path.join(dir, "call-maa.db");
  let store: MemoryStore | null = null;
  try {
    if (snapshot) writeFileSync(file, snapshot.bytes);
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
 * example deleting an unknown id). If another save lands first, the newer file
 * is loaded and `work` runs again, so neither save is lost.
 */
export async function updateMemoryStore<T>(
  work: (store: MemoryStore) => T | Promise<T>,
  changed: (result: T) => boolean = () => true,
): Promise<T> {
  if (!usesBlobStore()) return work(getStore());

  const existing = await currentVisitor();
  const visitorId = existing ?? newVisitorId();
  for (let attempt = 1; ; attempt++) {
    const snapshot = await loadSnapshot(existing);
    const { result, bytes } = await withTempStore(work, snapshot);
    if (!changed(result)) return result;
    try {
      // The last try saves regardless, so storage trouble can never block saving.
      await saveSnapshot(visitorId, bytes, attempt < SAVE_ATTEMPTS ? snapshot : null);
    } catch (error) {
      if (!(error instanceof BlobPreconditionFailedError)) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 60 + Math.random() * 60));
      continue;
    }
    (await cookies()).set(VISITOR_COOKIE, visitorId, VISITOR_COOKIE_OPTIONS);
    return result;
  }
}
