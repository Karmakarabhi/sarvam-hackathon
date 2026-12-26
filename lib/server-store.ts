import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { get, put } from "@vercel/blob";
import { getStore, openStore, type MemoryStore } from "./store";

const DB_BLOB_PATH = "call-maa/call-maa.db";

/**
 * Vercel Functions only have a temporary filesystem, so deployed builds keep
 * a private snapshot of the SQLite database in Vercel Blob and load it for
 * each request. Locally the database stays on disk through getStore().
 */
function usesBlobStore(): boolean {
  return (
    process.env.VERCEL === "1" &&
    Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN)
  );
}

async function loadSnapshot(): Promise<Buffer | null> {
  const blob = await get(DB_BLOB_PATH, { access: "private", useCache: false });
  if (!blob || blob.statusCode !== 200) return null;
  return Buffer.from(await new Response(blob.stream).arrayBuffer());
}

async function saveSnapshot(bytes: Buffer): Promise<void> {
  await put(DB_BLOB_PATH, bytes, {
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

/** Runs a read-only operation against the shared memory store. */
export async function readMemoryStore<T>(work: (store: MemoryStore) => T | Promise<T>): Promise<T> {
  if (!usesBlobStore()) return work(getStore());
  const { result } = await withTempStore(work, await loadSnapshot());
  return result;
}

/**
 * Runs a change against the shared memory store and, on Vercel, writes the
 * updated database snapshot back to Blob. `changed` skips the write when the
 * operation had nothing to change (for example deleting an unknown id).
 */
export async function updateMemoryStore<T>(
  work: (store: MemoryStore) => T | Promise<T>,
  changed: (result: T) => boolean = () => true,
): Promise<T> {
  if (!usesBlobStore()) return work(getStore());

  const { result, bytes } = await withTempStore(work, await loadSnapshot());
  if (changed(result)) await saveSnapshot(bytes);
  return result;
}
