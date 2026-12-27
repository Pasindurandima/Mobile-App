// The aiming box of the scanner, and the part of the camera picture the web reader looks at.
// Scanner.tsx draws the box from these numbers; CameraFeed.web.tsx reads only that part, at full camera resolution.

/** Box width: this share of the screen width, at most maxWidth. Height: width / aspect. Centred on the camera view. */
export const SCAN_BOX = { widthShare: 0.86, maxWidth: 420, aspect: 2 };

export function boxSize(viewW: number) {
  const w = Math.min(viewW * SCAN_BOX.widthShare, SCAN_BOX.maxWidth);
  return { w, h: w / SCAN_BOX.aspect };
}

export interface Rect { x: number; y: number; w: number; h: number }

/**
 * The part of the video frame to read, in video pixels. The video fills the view and is cut to fit ("cover"),
 * so screen points are mapped back to the frame. The whole visible width is read (long barcodes may stick out
 * of the box) and the box height with some room above and below.
 */
export function cropRect(videoW: number, videoH: number, viewW: number, viewH: number): Rect {
  if (!videoW || !videoH || !viewW || !viewH) return { x: 0, y: 0, w: videoW, h: videoH };
  const scale = Math.max(viewW / videoW, viewH / videoH);
  const visW = viewW / scale, visH = viewH / scale;
  const x0 = (videoW - visW) / 2, y0 = (videoH - visH) / 2;
  const bandH = Math.min(visH, (boxSize(viewW).h * 1.6) / scale);
  const r = { x: x0, y: y0 + (visH - bandH) / 2, w: visW, h: bandH };
  return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) };
}
