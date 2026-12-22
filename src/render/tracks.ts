/**
 * Tire tracks on the road: the marks of everyone who drove it before you.
 *
 * One small picture, drawn here once and repeated along the road
 * (`buildGround` in `terrain.ts` lays it out). It only darkens what's under
 * it, so the same picture works on gravel, sand, snow and ice. The two ruts
 * the trucks all follow are the deepest; a few fainter tracks wander across.
 */
import * as THREE from 'three'
import { hash2 } from './terrain'
import { TRACKS } from '../data/scenery'

/** Draw the picture: across it is the road from edge to edge, down it is `TRACKS.length` metres of road. */
export function trackTexture(): THREE.CanvasTexture {
  const [w, h] = TRACKS.size
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const g = canvas.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, w, h)
  /** Across the road, in half track widths from the middle, to pixels. */
  const px = (x: number) => (0.5 + x / (2 * TRACKS.half)) * w
  const wide = (TRACKS.tire / (2 * TRACKS.half)) * w
  const rows = Math.round(TRACKS.length / TRACKS.tread)
  const pitch = h / rows
  for (const [at, wander, waves, dark] of TRACKS.lines) {
    for (let r = 0; r < rows; r++) {
      // Whole waves down the picture, so it meets itself where it repeats.
      const x = px(at + wander * Math.sin((r / rows) * Math.PI * 2 * waves + at * 9))
      const y = r * pitch
      // The pressed-down band, then the tread: two rows of blocks, staggered. Some have worn away.
      g.fillStyle = `rgba(0,0,0,${(dark * 0.4).toFixed(3)})`
      g.fillRect(x - wide / 2, y, wide, pitch)
      for (const side of [-1, 1]) {
        const worn = hash2(r * 1.7 + at * 31, side + 4)
        if (worn < 0.16) continue
        g.fillStyle = `rgba(0,0,0,${(dark * (0.45 + worn * 0.55)).toFixed(3)})`
        g.fillRect(x + (side < 0 ? -0.46 : 0.06) * wide, y + (side < 0 ? 0 : pitch * 0.5), wide * 0.4, pitch * 0.55)
      }
    }
  }
  const map = new THREE.CanvasTexture(canvas)
  map.wrapT = THREE.RepeatWrapping
  // Off the sides of the picture the road is plain (its edges are white).
  map.wrapS = THREE.ClampToEdgeWrapping
  return map
}
