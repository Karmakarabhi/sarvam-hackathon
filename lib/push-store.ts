import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { del, get, list, put } from "@vercel/blob";
import { readReminderName, reminderName, type StoredReminder } from "./push";
import { usesBlobStore } from "./server-store";

/**
 * Notifications waiting to be sent, one small private file each. They are kept
 * apart from the memories so the hourly check never opens anyone's database.
 */
const PREFIX = "call-maa/push/";
const LOCAL_DIR = path.join(process.cwd(), "data", "push");

async function names(): Promise<string[]> {
  if (!usesBlobStore()) {
    mkdirSync(LOCAL_DIR, { recursive: true });
    return readdirSync(LOCAL_DIR).sort();
  }
  const found: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: PREFIX, cursor });
    found.push(...page.blobs.map((blob) => blob.pathname.slice(PREFIX.length)));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return found.sort();
}

export async function removeReminders(files: string[]): Promise<void> {
  if (files.length === 0) return;
  if (usesBlobStore()) return del(files.map((name) => PREFIX + name));
  for (const name of files) rmSync(path.join(LOCAL_DIR, name), { force: true });
}

/** Replaces everything waiting for this browser with a new list. */
export async function replaceReminders(
  owner: string,
  reminders: Array<{ id: string; at: number; reminder: StoredReminder }>,
): Promise<void> {
  const wanted = new Map(
    reminders.map((item) => {
      const text = JSON.stringify(item.reminder);
      const version = createHash("sha256").update(text).digest("hex").slice(0, 12);
      return [reminderName(owner, item.at, item.id, version), text];
    }),
  );
  const mine = (await names()).filter((name) => readReminderName(name)?.owner === owner);
  for (const [name, text] of wanted) {
    if (mine.includes(name)) continue;
    if (usesBlobStore()) {
      await put(PREFIX + name, text, {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: "application/json",
      });
    } else {
      writeFileSync(path.join(LOCAL_DIR, name), text);
    }
  }
  await removeReminders(mine.filter((name) => !wanted.has(name)));
}

/** Cancels reminders for deleted events, or all of them once nothing is saved. */
export async function cancelReminders(owner: string, eventIds: string[], nothingLeft: boolean): Promise<void> {
  const mine = (await names()).flatMap((name) => {
    const parsed = readReminderName(name);
    return parsed?.owner === owner && (nothingLeft || eventIds.includes(parsed.id)) ? [name] : [];
  });
  await removeReminders(mine);
}

export async function dueReminders(until: number): Promise<Array<{ name: string; at: number }>> {
  return (await names()).flatMap((name) => {
    const at = readReminderName(name)?.at;
    return at !== undefined && at <= until ? [{ name, at }] : [];
  });
}

export async function readReminder(name: string): Promise<StoredReminder | null> {
  try {
    if (!usesBlobStore()) return JSON.parse(readFileSync(path.join(LOCAL_DIR, name), "utf8"));
    const blob = await get(PREFIX + name, { access: "private", useCache: false });
    if (!blob || blob.statusCode !== 200) return null;
    return (await new Response(blob.stream).json()) as StoredReminder;
  } catch {
    return null;
  }
}
