import { addDays } from "./dates.ts";

export type CalendarEntry = {
  uid: string;
  /** UTC moment, or a "YYYY-MM-DDTHH:MM" wall-clock time wherever the phone is. */
  start: Date | string;
  minutes: number;
  title: string;
  description: string;
  url: string;
  /** Minutes before the start when the phone should alert. */
  alertBefore: number;
};

const ASK_TIME = "19:00";

const utcStamp = (date: Date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");

function escapeText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Calendar files allow 75 bytes a line, and Indian letters take three each. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  let out = "";
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 74) {
      out += "\r\n ";
      size = 1;
    }
    out += char;
    size += bytes;
  }
  return out;
}

export function buildCalendarFile(entry: CalendarEntry, now = new Date()): string {
  const start =
    typeof entry.start === "string" ? `${entry.start.replace(/[-:]/g, "")}00` : utcStamp(entry.start);
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Call Maa//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${entry.uid}@callmaa`,
    `DTSTAMP:${utcStamp(now)}`,
    `DTSTART:${start}`,
    `DURATION:PT${entry.minutes}M`,
    `SUMMARY:${escapeText(entry.title)}`,
    `DESCRIPTION:${escapeText(entry.description)}`,
    `URL:${entry.url}`,
    "BEGIN:VALARM",
    `TRIGGER:-PT${entry.alertBefore}M`,
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeText(entry.title)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ]
    .map(fold)
    .join("\r\n");
}

/** 7 pm on the event's day, or the next evening if that has already gone. */
export function askTime(eventDate: string, now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const localDay = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const localTime = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  if (eventDate > localDay || (eventDate === localDay && localTime < ASK_TIME)) return `${eventDate}T${ASK_TIME}`;
  return `${localTime < ASK_TIME ? localDay : addDays(localDay, 1)}T${ASK_TIME}`;
}

export function downloadCalendarFile(entry: CalendarEntry, filename: string): void {
  const url = URL.createObjectURL(new Blob([buildCalendarFile(entry)], { type: "text/calendar;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
