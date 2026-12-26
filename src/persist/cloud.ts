// Adapted from On the Record game/ui/cloud.ts (8 December 2026)
// Cloud backup: a copy of the garages' save codes kept online, so they
// survive a lost phone or a cleared browser. Off until the player switches
// it on. Bump Stop's copy holds all three slots (persist/cloudCopy.ts), and
// its words live in src/data/strings.ts ('cloud.*').
//
// Server: Longlight's cloud saves Worker at saves.longlight.games (source
// and tests in Jxstrr0/Kelbo.Website, .github/worker/saves.js).
// PUT /v1/<game>/<cloud code> with { savedAt, code }; GET the same address
// brings it back. The Worker only checks the copy looks like this game's
// code: the game runs it through its own restore, with every save check,
// before using it.
//
// The cloud code: 16 letters and numbers made on this phone (about 79 bits,
// so nobody can guess one). It is the only key to the copy, so it lives in
// its own storage key on this phone only, like the Passport stamp: never in
// a backup code or the save, and never sent in a body (the Worker files
// copies under a hash). Every storage call is wrapped: private windows and
// full storage never stop the game.

import { t, tf } from '../data/strings'

const ABC = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0, 1, I, L or O to misread
const KEEPALIVE_MAX = 60_000; // a keepalive request may carry about 64 KB at most
const MAX_TIME = 8.64e15;

export interface CloudState {
  code: string | null;
  on: boolean;
  last: number;
  fp: string;
}

export interface CloudOptions {
  /** e.g. 'https://saves.longlight.games/v1/ontherecord/' */
  url: string;
  /** this phone's storage key for the cloud settings */
  key: string;
  /** the game's backup copy as it stands, or null when there is nothing worth keeping (throws CloudHeld when it mustn't go) */
  backup: () => Promise<string | null>;
  /** true while the game is mid-moment (a fight, a run) and a send should wait */
  busy?: () => boolean;
  /** told after every change of state, so an open screen can redraw */
  changed?: () => void;
  /** quiet time before a copy goes up, ms */
  wait?: number;
}

/** Thrown by `backup` when part of the game can't be read here: sending would swap the cloud's good copy for a hole. */
export class CloudHeld extends Error {}

export type CloudFind = { ok: true; backup: string; savedAt: number } | { ok: false; reason: string };

export function cleanCloudCode(text: unknown): string | null {
  // Text only: String() on an object with a bent toString threw and stopped the game at launch (red-team round, 9 Dec 2026).
  const c = (typeof text === 'string' ? text : '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  return c.length === 16 && [...c].every((ch) => ABC.includes(ch)) ? c : null;
}

/** "K7QF2MXP9WCDHT4R" -> "K7QF-2MXP-9WCD-HT4R" */
export const showCloudCode = (code: string): string => code.replace(/(.{4})(?=.)/g, '$1-');

export function newCloudCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  let out = '';
  while (out.length < 16) {
    for (const b of random(24)) if (b < 248 && out.length < 16) out += ABC[b % 31]; // 248 = 8 x 31: every letter equally likely
  }
  return out;
}

/** cyrb128: spots a change, nothing more (the Worker checks every copy on its own). */
export function fingerprint(str: string): string {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, '0')).join('');
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_TIME;

/** This phone's cloud settings from storage text; anything odd reads as "off, no code". */
export function readCloudState(raw: string | null): CloudState {
  let o: unknown;
  try {
    o = JSON.parse(raw ?? 'null');
  } catch {
    o = null;
  }
  const r = (o && typeof o === 'object' && !Array.isArray(o) ? o : {}) as Record<string, unknown>;
  return {
    code: cleanCloudCode(r.code),
    on: r.on === true,
    last: num(r.last) ? r.last : 0,
    fp: typeof r.fp === 'string' ? r.fp.replace(/[^0-9a-f]/g, '').slice(0, 32) : '',
  };
}

const ago = (at: number): string => {
  const m = Math.round((Date.now() - at) / 60000);
  if (m < 1) return t('saves.when.now');
  if (m < 60) return tf('saves.when.min', { n: String(m) });
  if (m < 24 * 60) return tf('saves.when.hours', { n: String(Math.round(m / 60)) });
  return tf('saves.when.date', { date: new Date(at).toLocaleDateString('en-CA') });
};

export class Cloud {
  private s: CloudState | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sending = false;
  private dirty = false;
  private force = false;
  /** '', 'offline', 'failed', 'big' or 'held' */
  error = '';
  /** An open screen that shows the cloud's state sets this to redraw itself. */
  onChange: (() => void) | null = null;

  private readonly o: CloudOptions;

  constructor(o: CloudOptions) {
    this.o = o;
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => {
        if (this.dirty) void this.send(true);
      });
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.dirty) void this.send(true);
      });
      window.addEventListener('online', () => {
        if (this.dirty) void this.send(false);
      });
    }
  }

  get state(): CloudState {
    if (!this.s) {
      let raw: string | null;
      try {
        raw = localStorage.getItem(this.o.key);
      } catch {
        raw = null;
      }
      try {
        this.s = readCloudState(raw);
      } catch {
        this.s = { code: null, on: false, last: 0, fp: '' };
      }
    }
    return this.s;
  }

  private store(): void {
    try {
      localStorage.setItem(this.o.key, JSON.stringify(this.state));
    } catch {
      // Storage full or blocked: the switch still works for this visit.
    }
  }

  private tell(): void {
    try {
      this.o.changed?.();
      this.onChange?.();
    } catch {
      // A screen that can't redraw never stops a backup.
    }
  }

  /** True when cloud backup is on and its last copy is newer than `days`. */
  fresh(days: number): boolean {
    const c = this.state;
    return c.on && !!c.code && c.last > 0 && Date.now() - c.last < days * 864e5;
  }

  /** The game just saved: a copy goes up once things go quiet. */
  soon(): void {
    if (!this.state.on) return;
    this.dirty = true;
    if (this.timer === undefined) this.timer = setTimeout(() => void this.send(false), this.o.wait ?? 15000);
  }

  setOn(on: boolean): void {
    this.state.on = on;
    this.error = '';
    this.store();
    if (on) {
      this.dirty = true;
      void this.send(false);
    }
    this.tell();
  }

  /** "Back up now": send even an unchanged game. */
  now(): void {
    this.force = true;
    this.dirty = true;
    void this.send(false);
  }

  async send(leaving: boolean): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    const c = this.state;
    if (!c.on || (!this.dirty && !this.force)) return;
    const busy = this.o.busy?.() ?? false;
    if (!leaving && (this.sending || busy)) {
      this.timer = setTimeout(() => void this.send(false), this.o.wait ?? 15000);
      return;
    }
    if (leaving && busy) return;
    let code: string | null;
    try {
      code = await this.o.backup();
    } catch (err) {
      if (err instanceof CloudHeld) {
        this.dirty = false;
        this.force = false;
        this.error = 'held';
        this.tell();
        return;
      }
      code = null;
    }
    if (!code) {
      this.dirty = false;
      return;
    }
    const fp = fingerprint(code);
    if (fp === c.fp && !this.force) {
      this.dirty = false;
      if (this.error === 'held') {
        this.error = '';
        this.tell();
      }
      return;
    }
    if (leaving && code.length > KEEPALIVE_MAX) return; // too big to go as the page closes: it goes next time
    if (!c.code) {
      c.code = newCloudCode();
      this.store();
    }
    this.dirty = false;
    this.sending = true;
    const was = this.force;
    this.force = false;
    try {
      const r = await fetch(this.o.url + c.code, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ savedAt: Date.now(), code }),
        keepalive: leaving,
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      if (r.status === 413) this.error = 'big';
      else if (!r.ok) throw new Error(`cloud ${r.status}`);
      else {
        c.last = Date.now();
        c.fp = fp;
        this.error = '';
        this.store();
      }
    } catch {
      this.dirty = true;
      this.force = was;
      this.error = typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'failed';
      if (!leaving) this.timer = setTimeout(() => void this.send(false), 60000);
    } finally {
      this.sending = false;
      this.tell();
    }
  }

  /** Fetch the copy filed under a typed cloud code. The backup text is
   *  someone else's data until the game's own restore has checked it. */
  async find(text: string): Promise<CloudFind> {
    const code = cleanCloudCode(text);
    if (!code) return { ok: false, reason: t('cloud.badCode') };
    try {
      const r = await fetch(this.o.url + code, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (r.status === 404) return { ok: false, reason: t('cloud.notFound') };
      if (!r.ok) throw new Error(`cloud ${r.status}`);
      const data: unknown = await r.json();
      const d = (data && typeof data === 'object' && !Array.isArray(data) ? data : {}) as Record<string, unknown>;
      if (typeof d.code !== 'string' || !d.code) return { ok: false, reason: t('cloud.unreadable') };
      return { ok: true, backup: d.code, savedAt: num(d.savedAt) ? Math.min(d.savedAt, Date.now()) : Date.now() };
    } catch {
      return {
        ok: false,
        reason: typeof navigator !== 'undefined' && navigator.onLine === false ? t('cloud.findOffline') : t('cloud.noAnswer'),
      };
    }
  }

  /** After a cloud copy has been checked and restored: this phone backs up to that code from now on. */
  adopt(text: string, savedAt: number, copy: string): void {
    const code = cleanCloudCode(text);
    if (!code) return;
    // The garages on this phone are now the copy in the cloud: nothing to send until they change.
    this.s = { code, on: true, last: savedAt, fp: fingerprint(copy) };
    this.dirty = false;
    this.error = '';
    this.store();
    this.tell();
  }

  /** One short word or two for the heading: "Off", "Backed up 3 min ago". */
  status(): string {
    const c = this.state;
    if (!c.on) return t('cloud.status.off');
    if (this.error === 'offline') return t('cloud.status.offline');
    if (this.error) return t('cloud.status.failed');
    return c.last ? tf('cloud.status.done', { when: ago(c.last) }) : t('cloud.status.on');
  }

  /** The line under the heading. */
  info(): string {
    const c = this.state;
    if (!c.on) return c.code ? t('cloud.info.offWithCode') : t('cloud.info.off');
    if (this.error === 'offline') return t('cloud.info.offline');
    if (this.error === 'big') return t('cloud.info.big');
    if (this.error === 'held') return t(c.last ? 'cloud.info.held' : 'cloud.info.heldNoCopy');
    if (this.error) return t('cloud.info.failed');
    return c.code ? t('cloud.info.keep') : t('cloud.info.soon');
  }
}
