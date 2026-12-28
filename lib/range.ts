/**
 * Sends a clip whole, or just the part a browser asked for. Safari on iPhone
 * asks for a small part first and won't play a clip that ignores the request.
 */
export function audioResponse(bytes: Uint8Array<ArrayBuffer>, mimeType: string, range: string | null): Response {
  const size = bytes.byteLength;
  const headers: Record<string, string> = {
    "Content-Type": mimeType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store",
  };
  const match = /^bytes=(\d*)-(\d*)$/.exec(range?.trim() ?? "");
  if (!match || (!match[1] && !match[2])) {
    return new Response(bytes, { headers: { ...headers, "Content-Length": String(size) } });
  }

  // "bytes=-500" means the last 500 bytes.
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  const part = bytes.slice(start, end + 1);
  return new Response(part, {
    status: 206,
    headers: { ...headers, "Content-Length": String(part.byteLength), "Content-Range": `bytes ${start}-${end}/${size}` },
  });
}
