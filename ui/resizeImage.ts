// A picture of the person, made small in the browser before it is sent: the centre square, 256 × 256 pixels, in WebP
// at the best quality that fits in about 20 KB. A browser that cannot encode WebP (canvas.toBlob gives PNG instead,
// e.g. older Safari) gets JPEG, which the server also accepts. The photo's orientation (EXIF) is applied.

export const IMAGE_SIDE = 256;
/** The size aimed at: the server takes up to 48 KB. */
export const IMAGE_TARGET_BYTES = 20 * 1024;

const blobOf = (c: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> =>
  new Promise(ok => c.toBlob(ok, type, quality));
const dataUrl = (b: Blob): Promise<string> =>
  new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => no(r.error);
    r.readAsDataURL(b);
  });

/** The image file as a 256-pixel square data: URL (WebP, else JPEG), or an error when it cannot be read. */
export async function resizeImage(file: Blob, side = IMAGE_SIDE, target = IMAGE_TARGET_BYTES): Promise<string> {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const n = Math.min(img.width, img.height);
  const c = document.createElement('canvas');
  c.width = c.height = side;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, (img.width - n) / 2, (img.height - n) / 2, n, n, 0, 0, side, side);
  img.close();
  let best: Blob | null = null;
  for (const type of ['image/webp', 'image/jpeg']) {
    for (const q of [0.85, 0.75, 0.65, 0.55, 0.45]) {
      const b = await blobOf(c, type, q);
      if (!b || b.type !== type) break; // this browser cannot encode it: the next type
      best = b;
      if (b.size <= target) return dataUrl(b);
    }
    if (best) return dataUrl(best);
  }
  throw new Error('This browser cannot encode the image');
}
