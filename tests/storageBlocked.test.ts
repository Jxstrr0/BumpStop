// Cookies and site data blocked: only naming `localStorage` throws, and IndexedDB won't open either. The game still runs, unsaved.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readDaily, writeDaily } from '../src/persist/shakedown'
import { listSlots } from '../src/persist/slots'
import { readLinkAxles, writeLinkAxles } from '../src/ui/buildStore'
import { applyDev, readDev, writeDev } from '../src/ui/devMode'
import { readFullPage, writeFullPage } from '../src/ui/fullPage'
import { readTab, writeTab } from '../src/ui/tabs'
import { readTruckLook, writeTruckLook } from '../src/ui/truckLook'

const was = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('SecurityError')
    },
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  if (was) Object.defineProperty(globalThis, 'localStorage', was)
  else delete (globalThis as { localStorage?: Storage }).localStorage
})

describe('site data blocked', () => {
  it('every remembered choice reads as a new phone and none of them throws', () => {
    expect(() => applyDev()).not.toThrow()
    expect(readDev()).toEqual({ on: false, unlockParts: false })
    expect(readTab()).toBe('career')
    expect(readLinkAxles()).toBe(false)
    expect(readFullPage()).toBe(true)
    expect(readTruckLook()).toBe('truck')
    expect(readDaily()).toEqual({})
    writeDev(readDev())
    writeTab('build')
    writeLinkAxles(true)
    writeFullPage(false)
    writeTruckLook('both')
    writeDaily({})
  })

  it('the garage opens empty', async () => {
    expect((await listSlots()).map((v) => [v.empty, v.damaged])).toEqual([[true, false], [true, false], [true, false]])
  })
})
