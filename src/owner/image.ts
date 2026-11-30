/**
 * Turns a photo the owner picked into the two WebP files the tree hangs:
 * 1600 px long edge for the open photo, 400 px for the thumbnail. Pixels are
 * turned upright by EXIF orientation and re-encoded from scratch, so no EXIF
 * (GPS included) or ICC data survives. Same parameters as the import script
 * (supabase/README.md "Image parameters").
 *
 * WebP is encoded in WASM (@jsquash/webp) because Safari's canvas.toBlob
 * cannot write WebP; HEIC is decoded natively where the browser can (Safari)
 * and in WASM (heic-to) elsewhere. Both are loaded only when needed.
 */

/** Originals are read only in the browser and never uploaded; anything bigger is turned away. */
export const MAX_ORIGINAL_BYTES = 10 * 1024 * 1024;
/** The bucket's file_size_limit. */
const MAX_STORED_BYTES = 1024 * 1024;

const FULL = { longEdge: 1600, quality: 90 };
const THUMB = { longEdge: 400, quality: 85 };

export type PhotoKind = 'jpeg' | 'png' | 'webp' | 'heic';

/** The picker's accept list: the four formats, plus extensions for HEIC files some systems leave untyped. */
export const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif';

/** Which supported format a picked file claims to be (type first, then extension), or null. */
export function photoKind(file: { name: string; type: string }): PhotoKind | null {
  const type = file.type.toLowerCase();
  if (type === 'image/jpeg') return 'jpeg';
  if (type === 'image/png') return 'png';
  if (type === 'image/webp') return 'webp';
  if (type === 'image/heic' || type === 'image/heif' || type === 'image/heic-sequence' || type === 'image/heif-sequence') return 'heic';
  const ext = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (type === '' || type === 'application/octet-stream') {
    if (ext === 'jpg' || ext === 'jpeg') return 'jpeg';
    if (ext === 'png') return 'png';
    if (ext === 'webp') return 'webp';
    if (ext === 'heic' || ext === 'heif') return 'heic';
  }
  return null;
}

/** Long edge scaled down to `longEdge` (never up), the other edge in proportion. */
export function fitLongEdge(width: number, height: number, longEdge: number): { width: number; height: number } {
  const scale = Math.min(1, longEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export type PrepareFailure = 'too-large' | 'unsupported' | 'unreadable';

export class PrepareError extends Error {
  constructor(readonly reason: PrepareFailure) {
    super(reason);
  }
}

export interface PreparedPhoto {
  full: Blob;
  thumb: Blob;
  width: number;
  height: number;
}

/** Checks the file, decodes it upright and encodes both WebP files. Throws PrepareError. */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const kind = photoKind(file);
  if (!kind) throw new PrepareError('unsupported');
  if (file.size > MAX_ORIGINAL_BYTES) throw new PrepareError('too-large');

  const source = await decode(file, kind);
  try {
    const fullSize = fitLongEdge(source.width, source.height, FULL.longEdge);
    const fullCanvas = downscale(source.image, source.width, source.height, fullSize.width, fullSize.height);
    const thumbSize = fitLongEdge(fullSize.width, fullSize.height, THUMB.longEdge);
    const thumbCanvas = downscale(fullCanvas, fullSize.width, fullSize.height, thumbSize.width, thumbSize.height);
    const full = await encodeWebp(fullCanvas, FULL.quality);
    const thumb = await encodeWebp(thumbCanvas, THUMB.quality);
    return { full, thumb, width: fullSize.width, height: fullSize.height };
  } finally {
    source.release();
  }
}

interface Decoded {
  image: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}

async function decode(file: File, kind: PhotoKind): Promise<Decoded> {
  try {
    return await decodeWithImg(file);
  } catch {
    if (kind !== 'heic') throw new PrepareError('unreadable');
  }
  // Not Safari: HEIC through libheif in WASM, which applies the file's rotation itself.
  try {
    const { heicTo } = await import('heic-to/next');
    const bitmap = await heicTo({ blob: file, type: 'bitmap' });
    return { image: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
  } catch {
    throw new PrepareError('unreadable');
  }
}

/**
 * An <img> decodes upright: browsers apply EXIF orientation to images by
 * default (CSS image-orientation: from-image), drawImage included.
 */
async function decodeWithImg(blob: Blob): Promise<Decoded> {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  try {
    await img.decode();
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
  if (!img.naturalWidth || !img.naturalHeight) {
    URL.revokeObjectURL(url);
    throw new Error('empty image');
  }
  return { image: img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(url) };
}

/**
 * Resize in halving steps for a sharp result. The first step draws straight
 * from the source at most 2x the target, so a huge original never needs a
 * full-size canvas (iOS caps canvas area).
 */
function downscale(source: CanvasImageSource, sw: number, sh: number, tw: number, th: number): HTMLCanvasElement {
  const first = sw > tw * 2 ? { w: tw * 2, h: Math.round((sh * tw * 2) / sw) } : { w: sw, h: sh };
  let canvas = draw(source, first.w, first.h);
  while (canvas.width > tw) {
    const w = Math.max(tw, Math.round(canvas.width / 2));
    canvas = draw(canvas, w, w === tw ? th : Math.round((canvas.height * w) / canvas.width));
  }
  return canvas;
}

function draw(source: CanvasImageSource, w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new PrepareError('unreadable');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  return canvas;
}

async function encodeWebp(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  const { default: encode } = await import('@jsquash/webp/encode');
  const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  // Lowered in steps of 5 only if a file would not fit the bucket's 1 MB.
  for (let q = quality; ; q -= 5) {
    const buffer = await encode(pixels, { quality: q, method: 6, use_sharp_yuv: 1 });
    if (buffer.byteLength <= MAX_STORED_BYTES || q <= 50) return new Blob([buffer], { type: 'image/webp' });
  }
}
