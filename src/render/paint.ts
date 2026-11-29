/**
 * A truck's own paint material: a copy of the shared `Truck` material with
 * its livery (`livery.ts`) and its grime (`grime.ts`) added to three.js's
 * shader, in that order, so mud and dust cover the paint and the stickers.
 *
 * A truck makes one of these for its body and one for its wheels (whose
 * grime pattern turns with them) the first time it's given a livery or any
 * grime, so the number of draw calls stays the same. Wheels don't get the
 * livery: nothing on them is repainted.
 */
import * as THREE from 'three'
import { grimeChunks, type GrimeUniforms } from './grime'
import { LIVERY_CHUNKS, type LiveryUniforms } from './livery'

export interface PaintParts {
  livery: LiveryUniforms | null
  grime: GrimeUniforms | null
  /** The wheels' copy: the grime pattern turns with them. */
  spin: boolean
  /** The Lite graphics tier's simpler grime. */
  lite: boolean
}

export function paintMaterial(base: THREE.MeshStandardMaterial, p: PaintParts): THREE.MeshStandardMaterial {
  const m = base.clone()
  // Uniforms, and the code that reads them.
  const livery = p.spin ? null : p.livery
  const liveryCode: Record<string, string> | null = livery ? LIVERY_CHUNKS : null
  const grime: Record<string, string> | null = p.grime ? grimeChunks() : null
  m.name = `${base.name}-paint`
  const defines: Record<string, string> = {}
  if (p.spin) defines.GRIME_SPIN = ''
  if (p.lite) defines.GRIME_LITE = ''
  m.defines = { ...(m.defines ?? {}), ...defines }
  const key = `paint-${livery ? 'L' : ''}${grime ? 'G' : ''}-${p.spin ? 's' : 'b'}-${p.lite ? 'l' : 'f'}`
  m.customProgramCacheKey = () => key
  m.onBeforeCompile = (shader) => {
    if (livery) Object.assign(shader.uniforms, livery)
    if (p.grime) Object.assign(shader.uniforms, p.grime)
    // Each piece of code: the livery's first, then the grime's on top.
    const join = (part: string) => [liveryCode, grime].map((c) => c?.[part] ?? '').join('\n')
    shader.vertexShader = join('vertexHead') + shader.vertexShader
      .replace('#include <project_vertex>', `#include <project_vertex>\n${join('vertexBody')}`)
    shader.fragmentShader = join('fragmentHead') + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>\n${join('colour')}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${join('finish')}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${grime?.normal ?? ''}`)
  }
  return m
}
