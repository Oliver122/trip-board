/**
 * The math of the zoomed photo (R-67-14, R-67-15).
 *
 * A scale is CSS px per pixel of the image it belongs to. `x` and `y` are how
 * far the centre of the image lies from the centre of the view, in CSS px.
 */
export type Size = { width: number; height: number }
export type Point = { x: number; y: number }
export type ZoomState = { scale: number; x: number; y: number }

/** The factor of *Zoom in*, *Zoom out* and the keys `+` and `-`. */
export const zoomStep = 1.5

/** The whole photo inside the view, never enlarged. 1 for an unmeasured view. */
export function fitScale(image: Size, view: Size): number {
  if (view.width <= 0 || view.height <= 0) return 1
  return Math.min(1, view.width / image.width, view.height / image.height)
}

/** 100 % of the image or twice the fitted size, whichever is larger. */
export function maxScale(fit: number): number {
  return Math.max(1, 2 * fit)
}

export function clampScale(scale: number, fit: number, max: number): number {
  return Math.min(max, Math.max(fit, scale))
}

/** Whether a scale is the fitted one, allowing for rounding. */
export function isFit(scale: number, fit: number): boolean {
  return scale <= fit * 1.0001
}

/**
 * Multiplies the scale; the spot of the photo under `point` (measured from the
 * top left corner of the view) stays there. Limits are the caller's business.
 */
export function zoomAround(
  state: ZoomState,
  factor: number,
  point: Point,
  view: Size,
): ZoomState {
  const px = point.x - view.width / 2
  const py = point.y - view.height / 2
  return {
    scale: state.scale * factor,
    x: px - (px - state.x) * factor,
    y: py - (py - state.y) * factor,
  }
}

function clampOffset(offset: number, length: number, view: number): number {
  const reach = Math.max(0, (length - view) / 2)
  // `+ 0` turns -0 into 0.
  return Math.min(reach, Math.max(-reach, offset)) + 0
}

/** Stops the photo at its edges; a side that fits the view stays centred. */
export function clampPan(state: ZoomState, image: Size, view: Size): ZoomState {
  return {
    scale: state.scale,
    x: clampOffset(state.x, image.width * state.scale, view.width),
    y: clampOffset(state.y, image.height * state.scale, view.height),
  }
}

/**
 * The same visible part for another file of the same photo: the photo keeps its
 * size and place on screen, only the pixels behind one CSS px change.
 */
export function switchSource(
  state: ZoomState,
  fromSize: Size,
  toSize: Size,
): ZoomState {
  return {
    scale: (state.scale * fromSize.width) / toSize.width,
    x: state.x,
    y: state.y,
  }
}
