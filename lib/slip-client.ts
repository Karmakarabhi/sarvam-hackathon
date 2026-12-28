import type { LanguageCode } from "./languages";
import type { Slip } from "./slip";

const LONGEST_SIDE = 2_000;
const MAX_BYTES = 4_000_000;

/** Phone photos are often over the upload limit, so they are made smaller first. */
async function smaller(photo: File): Promise<Blob> {
  if (photo.type === "application/pdf") return photo;
  const url = URL.createObjectURL(photo);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, LONGEST_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) throw new Error();
    // Redrawing also drops hidden details such as where the photo was taken.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    if (!blob) throw new Error();
    return blob;
  } catch {
    throw new Error("This browser can't open that photo. Try a JPG, PNG or PDF.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function readSlip(photo: File, language: LanguageCode): Promise<Slip> {
  const form = new FormData();
  const file = await smaller(photo);
  if (file.size > MAX_BYTES) throw new Error("That file is too big. Take a photo of the page instead.");
  form.append("file", file, "paper");
  form.append("language", language);
  const response = await fetch("/api/slip", { method: "POST", body: form }).catch(() => {
    throw new Error("Couldn't reach the app. Check your internet connection and try again.");
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || typeof body?.text !== "string" || !body.draft) {
    throw new Error(body?.error ?? "The paper couldn't be read. Try again.");
  }
  return body as Slip;
}
