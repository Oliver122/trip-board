import { describe, expect, it } from 'vitest'
import {
  clampPan,
  clampScale,
  fitScale,
  isFit,
  maxScale,
  switchSource,
  zoomAround,
  zoomStep,
  type Point,
  type Size,
  type ZoomState,
} from './zoom'

const view: Size = { width: 800, height: 600 }
const image: Size = { width: 2048, height: 1365 }

/** The pixel of the image that lies under a point of the view. */
function pixelAt(
  state: ZoomState,
  size: Size,
  at: Point,
  window = view,
): Point {
  return {
    x: (at.x - window.width / 2 - state.x) / state.scale + size.width / 2,
    y: (at.y - window.height / 2 - state.y) / state.scale + size.height / 2,
  }
}

describe('zoom math', () => {
  it('T-67-10 keeps the point under the pointer in place', () => {
    const state = { scale: 0.5, x: 30, y: -20 }
    const point = { x: 620, y: 140 }
    for (const factor of [zoomStep, 1 / zoomStep, 3]) {
      const next = zoomAround(state, factor, point, view)
      expect(next.scale).toBeCloseTo(0.5 * factor)
      expect(pixelAt(next, image, point).x).toBeCloseTo(
        pixelAt(state, image, point).x,
      )
      expect(pixelAt(next, image, point).y).toBeCloseTo(
        pixelAt(state, image, point).y,
      )
    }
  })

  it('T-67-10 keeps levels between fit and the maximum', () => {
    const fit = fitScale(image, view)
    expect(fit).toBeCloseTo(800 / 2048)
    expect(maxScale(fit)).toBe(1)
    expect(clampScale(0.1, fit, 1)).toBe(fit)
    expect(clampScale(7, fit, 1)).toBe(1)
    expect(isFit(fit, fit)).toBe(true)
    expect(isFit(fit * 1.5, fit)).toBe(false)
  })

  it('T-67-10 allows twice the fitted size of a photo smaller than the window', () => {
    const fit = fitScale({ width: 300, height: 200 }, view)
    expect(fit).toBe(1)
    expect(maxScale(fit)).toBe(2)
    expect(maxScale(0.7)).toBeCloseTo(1.4)
  })

  it('T-67-10 stops panning at the edges and centres a side that fits', () => {
    expect(clampPan({ scale: 1, x: 5000, y: -5000 }, image, view)).toEqual({
      scale: 1,
      x: (2048 - 800) / 2,
      y: -(1365 - 600) / 2,
    })
    expect(clampPan({ scale: 0.4, x: 50, y: 50 }, image, view)).toEqual({
      scale: 0.4,
      x: (2048 * 0.4 - 800) / 2,
      y: 0,
    })
    expect(clampPan({ scale: 0.25, x: -9, y: -9 }, image, view)).toEqual({
      scale: 0.25,
      x: 0,
      y: 0,
    })
  })

  it('T-67-10 corrects the position for a smaller and a larger window', () => {
    const atEdge = { scale: 1, x: 624, y: 0 }
    expect(clampPan(atEdge, image, view)).toEqual(atEdge)
    const wider = { width: 1600, height: 600 }
    expect(clampPan(atEdge, image, wider).x).toBe(224)
    const narrow = { width: 400, height: 600 }
    expect(clampPan(atEdge, image, narrow)).toEqual(atEdge)
    expect(fitScale(image, narrow)).toBeCloseTo(400 / 2048)
  })

  it('T-67-10 keeps the visible part when the zoom file takes over', () => {
    const full = { width: 6000, height: 3999 }
    const state = { scale: 0.9, x: -120, y: 75 }
    const next = switchSource(state, image, full)
    expect(next.scale * full.width).toBeCloseTo(state.scale * image.width)
    expect(next).toMatchObject({ x: -120, y: 75 })
    const corner = { x: 0, y: 0 }
    expect(pixelAt(next, full, corner).x / full.width).toBeCloseTo(
      pixelAt(state, image, corner).x / image.width,
    )
    expect(pixelAt(next, full, corner).y / full.height).toBeCloseTo(
      pixelAt(state, image, corner).y / image.height,
      3,
    )
  })
})
