/**
 * Getting the 3D ready before it's needed (polish pack, 1 December 2026).
 *
 * The first time the Build tab's truck or a run's 3D view came on screen,
 * the phone had to fetch and unzip the truck and the scenery and read the
 * track view's code all at once, and the picture stalled. A moment after the
 * game has loaded and the phone has nothing else to do, this does that work
 * ahead of time: the truck for the class on the build screen, the scenery
 * kits, and the track view's code. Each is kept, so the views pick them up
 * at once (the loaders share one copy of each; see `truckModel.ts` and
 * `scenery.ts`).
 *
 * The shader warm-up (the views' first `compileAsync`) happens in each view,
 * because every 3D view has its own drawing context.
 *
 * Nothing here is needed: if any of it fails, the views load as before.
 */
import type { ClassId } from '../data/classes'
import { loadKit } from './scenery'
import { preloadTruck } from './truckModel'

export async function preload3d(cls: ClassId, body: number): Promise<void> {
  await Promise.allSettled([
    preloadTruck(cls, body),
    loadKit(),
    import('./trackView'),
  ])
  // The raids' own scenery last: the Build and Test tabs don't need it.
  await loadKit('raidside').catch(() => undefined)
}
