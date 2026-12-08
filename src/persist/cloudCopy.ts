/**
 * The cloud copy (persist/cloud.ts): all three garage slots in one line of
 * text, each slot's own BMP1: save code, joined by "$" (which no code holds).
 * An empty slot is written "BMP1:0", which no real code is. Reading it back
 * runs every part through decodeSaveCode, so a cloud copy gets every check a
 * pasted code does. No DOM; works the same in Node (the tests) and browsers.
 */
import { decodeSaveCode, encodeSaveCode, SAVE_CODE_PREFIX, SaveCodeError } from './code'
import type { GarageSave } from './save'

const JOIN = '$'
const EMPTY = `${SAVE_CODE_PREFIX}0`
export const CLOUD_SLOTS = 3

/** The three slots (null for an empty one) as one cloud copy. */
export async function joinGarages(saves: readonly (GarageSave | null)[]): Promise<string> {
  const parts: string[] = []
  for (let i = 0; i < CLOUD_SLOTS; i++) {
    const save = saves[i] ?? null
    parts.push(save ? await encodeSaveCode(save) : EMPTY)
  }
  return parts.join(JOIN)
}

/** Read a cloud copy: exactly three parts, each a checked save code or the empty mark. */
export async function readGarages(text: string): Promise<(GarageSave | null)[]> {
  const parts = typeof text === 'string' ? text.split(JOIN) : []
  if (parts.length !== CLOUD_SLOTS) throw new SaveCodeError('cloud.wrongShape')
  const out: (GarageSave | null)[] = []
  for (const part of parts) out.push(part === EMPTY ? null : await decodeSaveCode(part))
  if (out.every((s) => s === null)) throw new SaveCodeError('cloud.wrongShape')
  return out
}
