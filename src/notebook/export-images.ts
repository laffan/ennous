/**
 * The pictures an export draws. On a page with many the canvas holds only
 * those near the screen (image-budget.ts), so the rest of what is exported
 * would come out as grey cards. A notebook of photos is more than an iPad
 * can decode at once, though: each missing one is decoded by itself, copied
 * at the size it will be drawn, and let go before the next.
 */

import type { ImageShape, Shape } from "./types";

type Drawable = HTMLImageElement;

const isReady = (img: HTMLImageElement | undefined) => !!img && img.complete && img.naturalWidth > 0;

/**
 * `held`, with what is missing of `shapes`' pictures added.
 * @param scale device pixels to a notebook pixel in the export
 */
export async function exportImages(
  shapes: Shape[], held: Map<string, HTMLImageElement>, dark: boolean, scale: number,
): Promise<Map<string, HTMLImageElement>> {
  const images = new Map(held);
  for (const s of shapes) {
    if (s.type !== "image" || s.pocketed || isReady(images.get(s.id))) continue;
    const copy = await copyOf(s, (dark && s.dataUrlDark) || s.dataUrl, scale);
    if (copy) images.set(s.id, copy);
  }
  return images;
}

async function copyOf(shape: ImageShape, src: string, scale: number): Promise<Drawable | null> {
  if (!src) return null;
  const img = new Image();
  img.src = src;
  // One that can't be read is drawn as the card it is on the page.
  try { await img.decode(); } catch { return null; }
  const w = img.naturalWidth, h = img.naturalHeight;
  // A cropped one shows part of itself at the shape's size.
  const crop = shape.crop || { w: 1, h: 1 };
  const k = Math.min(1, Math.max((shape.width * scale) / (crop.w * w), (shape.height * scale) / (crop.h * h)));
  const copy = document.createElement("canvas");
  copy.width = Math.max(1, Math.round(w * k));
  copy.height = Math.max(1, Math.round(h * k));
  copy.getContext("2d")?.drawImage(img, 0, 0, copy.width, copy.height);
  img.src = "";
  // The renderer asks an image these three things before drawing it.
  return Object.assign(copy, { complete: true, naturalWidth: copy.width, naturalHeight: copy.height }) as unknown as Drawable;
}
