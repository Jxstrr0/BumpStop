/**
 * Page-wide events between panels that otherwise don't know each other.
 *
 * - `SHOP_EVENT`: the shop tells the page a rig run finished or a report's
 *   fix was tapped. The first-job guide (plan PR 11b) listens.
 * - `DEV_EVENT`: a dev mode switch changed (`devMode.ts`). The build screen
 *   and the career redraw.
 * - `RAID_EVENT`: a raid started or ended (`raid.ts`). The One-day events
 *   panel folds away while a raid is under way. `raidUnderWay()` answers for
 *   a panel drawn after the raid panel said so.
 * - `REPORT_EVENT`: open the shop's report if a full-page replay is over it
 *   (the first-job guide's "Show me"). The shop listens.
 */
import type { ClassId } from '../data/classes'
import type { ShopRigId } from '../data/rigs'

export const SHOP_EVENT = 'bumpstop:shop'
export const DEV_EVENT = 'bumpstop:dev'
export const RAID_EVENT = 'bumpstop:raid'
export const REPORT_EVENT = 'bumpstop:report'

let raidOn = false

/** The raid panel says whether a raid is under way (entered and not yet over). */
export function setRaidUnderWay(on: boolean): void {
  if (on === raidOn) return
  raidOn = on
  window.dispatchEvent(new Event(RAID_EVENT))
}

/** Whether a raid is under way, as the raid panel last said. */
export function raidUnderWay(): boolean {
  return raidOn
}

export interface ShopEvent {
  kind: 'run' | 'fix'
  cls: ClassId
  rig: ShopRigId
}
