// ============================================================================
// NekoPocket — image helpers.
//
// Coach attachments: user pics / screenshots / receipts are re-encoded as
// JPEG data URLs (max long side 1600px) so the encrypted vault blob stays
// small while the image is still legible to a vision LLM.
// ============================================================================

// Some mobile photo pickers supply no MIME type for Files-library selections.
const MIME_BY_EXTENSION = new Map(Object.entries({
  jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', png: 'image/png',
  webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif', jxl: 'image/jxl',
  heic: 'image/heic', heif: 'image/heif', hif: 'image/heif',
  heics: 'image/heic-sequence', heifs: 'image/heif-sequence',
  tif: 'image/tiff', tiff: 'image/tiff', ico: 'image/x-icon',
}));
export const PHOTO_ATTACHMENT_ACCEPT = ['image/*', ...Array.from(MIME_BY_EXTENSION.keys(), (ext) => `.${ext}`)].join(',');
export const MAX_PHOTO_ATTACHMENT_BYTES = 25 * 1024 * 1024;

export function attachmentImageType(file: Pick<File, 'name' | 'type'>): string | null {
  const type = file.type.toLowerCase();
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1].toLowerCase() ?? '';
  if (ext === 'svg' || ext === 'svgz' || type.includes('svg')) return null;
  if (/^image\/[a-z0-9+.-]+$/.test(type)) return type;
  if (type && type !== 'application/octet-stream') return null;
  return MIME_BY_EXTENSION.get(ext) ?? null;
}

/** Downscale + re-encode an image file to a JPEG data URL. Returns null on
 *  anything that is not a decodable image (the caller shows a toast). */
export function compressImageToDataUrl(file: File, maxLongSide = 1600): Promise<string | null> {
  const type = attachmentImageType(file);
  if (!type || !file.size || file.size > MAX_PHOTO_ATTACHMENT_BYTES) return Promise.resolve(null);
  return new Promise((resolve) => {
    // The production CSP already permits data images, not blob images.
    const reader = new FileReader();
    const img = new Image();
    img.onload = () => {
      try {
        const long = Math.max(img.width, img.height);
        if (long < 16) {
          resolve(null);
          return;
        }
        const factor = Math.min(1, maxLongSide / long);
        const w = Math.round(img.width * factor);
        const h = Math.round(img.height * factor);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        // White background: transparent PNGs would go black on JPEG encode.
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      } catch {
        resolve(null);
      }
    };
    img.onerror = reader.onerror = reader.onabort = () => resolve(null);
    reader.onload = () => {
      if (typeof reader.result === 'string') img.src = reader.result;
      else resolve(null);
    };
    reader.readAsDataURL(type === file.type ? file : file.slice(0, file.size, type));
  });
}
