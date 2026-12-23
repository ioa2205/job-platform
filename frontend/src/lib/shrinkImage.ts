/** The host refuses requests over 4.5 MB, so a CV may have at most this much; photos are made smaller to fit. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
/** Below this a photo goes as it is; two of them still fit one request. */
const SHRINK_OVER_BYTES = 1.8 * 1024 * 1024;
const MAX_SIDE = 2400;

/**
 * A large photo, scaled down in the browser before upload (text on a photographed page stays readable). Anything that
 * isn't a photo, is small enough or can't be decoded comes back unchanged, and the API still checks the content.
 */
export async function shrinkImage(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size <= SHRINK_OVER_BYTES) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d");
    if (!context) return file;
    // JPEG has no transparency: a see-through picture gets a white background instead of a black one.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}
