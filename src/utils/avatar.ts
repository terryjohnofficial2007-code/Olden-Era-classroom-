export const MAX_AVATAR_DATA_URL_LENGTH = 36000;
export const MAX_AVATAR_UPLOAD_BYTES = 15 * 1024 * 1024;
const AVATAR_SIZE_PX = 160;
const SAFE_RASTER_DATA_URL_REGEX =
  /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;

/**
 * Validates that an avatar string is a compact, safe raster image data URL
 * (JPEG/PNG/WebP base64 only, never SVG, scripts, or external tracking URLs).
 */
export function sanitizeAvatarDataUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_AVATAR_DATA_URL_LENGTH) return null;
  if (!SAFE_RASTER_DATA_URL_REGEX.test(trimmed)) return null;
  return trimmed;
}

function encodeCanvasToAvatarDataUrl(canvas: HTMLCanvasElement): string | null {
  const candidates: Array<[string, number]> = [
    ['image/webp', 0.82],
    ['image/jpeg', 0.84],
    ['image/jpeg', 0.7],
    ['image/jpeg', 0.55],
  ];
  for (const [mime, quality] of candidates) {
    const encoded = canvas.toDataURL(mime, quality);
    const clean = sanitizeAvatarDataUrl(encoded);
    if (clean) return clean;
  }
  return null;
}

/**
 * Reads an image file chosen from the user's device gallery, center-crops it
 * into a 160x160 square portrait, strips metadata via canvas re-encoding,
 * and returns a compact safe data URL ready for local persistence & room sync.
 */
export async function processGalleryAvatarFile(file: File): Promise<string> {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('Please choose a valid photo from your gallery.');
  }
  if (file.size > MAX_AVATAR_UPLOAD_BYTES) {
    throw new Error('Selected image is too large (15 MB limit).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode the selected image.'));
      el.src = objectUrl;
    });

    const srcWidth = img.naturalWidth || img.width;
    const srcHeight = img.naturalHeight || img.height;
    if (!srcWidth || !srcHeight) {
      throw new Error('Selected photo has empty dimensions.');
    }

    const cropSize = Math.min(srcWidth, srcHeight);
    const sx = Math.max(0, Math.floor((srcWidth - cropSize) / 2));
    const sy = Math.max(0, Math.floor((srcHeight - cropSize) / 2));

    const canvas = document.createElement('canvas');
    canvas.width = AVATAR_SIZE_PX;
    canvas.height = AVATAR_SIZE_PX;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image processing is unavailable in this browser.');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, AVATAR_SIZE_PX, AVATAR_SIZE_PX);

    const encoded = encodeCanvasToAvatarDataUrl(canvas);
    if (!encoded) {
      throw new Error('Could not compress this image cleanly. Please pick another photo.');
    }
    return encoded;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
