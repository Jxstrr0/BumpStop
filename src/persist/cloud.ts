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
//
// Two phones on one code: the copy holds one game, so a send looks first. When
// what is up there is not what this phone last sent or restored (and not the
// garages it is about to send), nothing goes up: the error is 'newer' and the
// player picks which to keep. A send as the page closes can't wait for an
// answer, so it only goes if a look in the last five minutes was fine. Copies
// are told apart by what they say (the garages read back), never by their text
// or a clock. Every send also names the copy its look saw (`over`, the
// service's own receivedAt), so a copy that lands in between is never replaced
// unseen: the service answers 409, and the game looks again.

import { t, tf } from '../data/strings'
import { readGarages } from './cloudCopy'
import type { GarageSave } from './save'

const ABC = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0, 1, I, L or O to misread
const KEEPALIVE_MAX = 60_000; // a keepalive request may carry about 64 KB at most
const MAX_TIME = 8.64e15;
const LOOKED = 5 * 60_000; // how long one look at the cloud is trusted as the page closes
const GAP = 30_000; // least time between looks: the service answers 30 reads in ten minutes

export interface CloudState {
  code: string | null;
  on: boolean;
  last: number;
  /** what this phone last sent or restored (`garagesPrint`) */
  fp: string;
  /** what it was sending when an answer never came */
  tryFp?: string;
  /** the one it was sending before that, which can still land late */
  wasFp?: string;
}

/** Somebody else's copy, found up there, while the player decides. */
export interface CloudOther {
  /** its fingerprint: taken as this phone's own if the player keeps this phone's game */
  mark: string;
  /** its three slots, or null when this version can't read it */
  saves: (GarageSave | null)[] | null;
  savedAt: number;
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

/** Thrown by `backup` when part of the game can't be read here: sending would swap the cloud's good copy for a hole.
 *  `unread` when the phone's storage didn't answer: a reload is the way out, there is nothing to delete. */
export class CloudHeld extends Error {
  constructor(readonly unread = false) {
    super();
  }
}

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
/** What to send as `over`: the service's time on a copy. Undefined (an answer without one) leaves it out of the body. */
const receivedAt = (d: unknown): number | undefined => {
  const at = (d as { receivedAt?: unknown } | null)?.receivedAt;
  return num(at) && Number.isInteger(at) ? at : undefined;
};
const hex = (v: unknown): string => (typeof v === 'string' ? v.replace(/[^0-9a-f]/g, '').slice(0, 32) : '');

const sorted = (_key: string, v: unknown): unknown =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v;

/** A fingerprint of what garages say: the same ones give the same, whatever order their fields are in or however they were packed. */
export const garagesPrint = (saves: readonly (GarageSave | null)[]): string => fingerprint(JSON.stringify(saves, sorted));

/** This phone's cloud settings from storage text; anything odd reads as "off, no code". */
export function readCloudState(raw: string | null): CloudState {
  let o: unknown;
  try {
    o = JSON.parse(raw ?? 'null');
  } catch {
    o = null;
  }
  const r = (o && typeof o === 'object' && !Array.isArray(o) ? o : {}) as Record<string, unknown>;
  const state: CloudState = { code: cleanCloudCode(r.code), on: r.on === true, last: num(r.last) ? r.last : 0, fp: hex(r.fp) };
  if (hex(r.tryFp)) state.tryFp = hex(r.tryFp);
  if (hex(r.wasFp)) state.wasFp = hex(r.wasFp);
  return state;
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
  /** '', 'offline', 'failed', 'big', 'held', 'unread' or 'newer' */
  error = '';
  /** With 'newer': the copy this phone didn't send. */
  there: CloudOther | null = null;
  private looked = 0; // the last look that left this phone free to send
  private over: number | undefined; // the copy up there at that look, or the one sent since (0: none)
  private asked = 0; // the last time it looked at all
  private unkept = false; // storage refused the settings: memory knows better
  private restores = 0;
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
        if (document.hidden) {
          if (this.dirty) void this.send(true);
          return;
        }
        this.looked = 0; // another phone may have played while this one was away
        if (this.dirty) this.soon();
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
      this.unkept = false;
    } catch {
      this.unkept = true; // Storage full or blocked: the switch still works for this visit.
    }
  }

  /** Another tab of this phone may have sent since: take its word for the code, the switch and what is up there. */
  private reread(): CloudState {
    if (!this.unkept) {
      try {
        const raw = localStorage.getItem(this.o.key);
        if (raw !== null) this.s = readCloudState(raw);
      } catch {
        // Blocked: this tab's own memory is all there is.
      }
    }
    return this.state;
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

  private timeIn(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.send(false);
    }, ms);
  }

  /** The game just saved: a copy goes up once things go quiet. */
  soon(): void {
    if (!this.state.on || this.error === 'newer') return;
    this.dirty = true;
    if (this.timer !== undefined) return;
    // Capped, so a clock set back can't hold the copy for hours.
    this.timeIn(Math.max(this.o.wait ?? 15000, Math.min(GAP, this.asked + GAP - Date.now())));
  }

  setOn(on: boolean): void {
    this.state.on = on;
    this.error = '';
    this.there = null;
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

  /** "Keep this one": this phone's garages go over the copy the player was shown. */
  keep(): void {
    if (!this.there) return;
    const c = this.reread();
    c.fp = this.there.mark;
    delete c.tryFp;
    delete c.wasFp;
    this.store();
    this.there = null;
    this.error = '';
    this.now();
    this.tell();
  }

  async send(leaving: boolean): Promise<void> {
    if (!this.state.on || this.error === 'newer' || (!this.dirty && !this.force)) return;
    const busy = this.o.busy?.() ?? false;
    if (!leaving && (this.sending || busy)) {
      this.timeIn(this.o.wait ?? 15000);
      return;
    }
    // One send at a time, so the two events of a closing page send one copy, not two.
    if (leaving && (busy || this.sending)) return;
    if (!leaving) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.sending = true;
    try {
      await this.deliver(leaving);
    } finally {
      this.sending = false;
      this.tell();
    }
  }

  private async deliver(leaving: boolean): Promise<void> {
    // Taken up first, so a change made while this one is on its way marks it again.
    const forced = this.force;
    const restores = this.restores;
    this.force = false;
    this.dirty = false;
    const stillOwed = () => {
      this.dirty = true;
      this.force ||= forced;
    };
    let code: string | null;
    try {
      code = await this.o.backup();
    } catch (err) {
      if (err instanceof CloudHeld) {
        this.error = err.unread ? 'unread' : 'held';
        return;
      }
      code = null;
    }
    if (!code) return;
    if (this.error === 'held' || this.error === 'unread') this.error = '';
    let print: string;
    try {
      print = garagesPrint(await readGarages(code));
    } catch {
      print = fingerprint(code);
    }
    let c = this.reread();
    // A restore while we were packing: what we have is the old game.
    if (restores !== this.restores || !c.on || (print === c.fp && !forced)) return;
    // As the page closes there's no waiting for a look: it goes only if one went well lately, or next time.
    if (leaving && (code.length > KEEPALIVE_MAX || (c.tryFp && c.tryFp !== print) || Date.now() - this.looked > LOOKED)) {
      stillOwed();
      return;
    }
    if (!c.code) {
      c.code = newCloudCode();
      this.store();
    }
    try {
      // Twice at most: a send turned away (409) looks again, and goes again only if what it finds is this phone's own.
      for (let again = false; ; again = true) {
        if (!leaving || again) {
          const found = await this.look(c.code!, print);
          c = this.reread();
          // Restored or switched off while we were looking.
          if (restores !== this.restores || !c.on) return;
          if (found === 'theirs') {
            this.error = 'newer';
            return;
          }
          if (found === 'same' && !forced) {
            this.sent(print);
            return;
          }
        }
        if (c.tryFp && c.tryFp !== print) c.wasFp = c.tryFp;
        c.tryFp = print;
        this.store();
        const r = await fetch(this.o.url + c.code, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ savedAt: Date.now(), over: this.over, code }),
          keepalive: leaving,
          cache: 'no-store',
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
        });
        if (r.status === 409 && !again) continue;
        if (r.status === 413) this.error = 'big';
        else if (!r.ok) throw new Error(`cloud ${r.status}`);
        else {
          this.over = receivedAt(await r.json());
          this.sent(print);
        }
        return;
      }
    } catch {
      stillOwed();
      this.error = typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'failed';
      if (!leaving) this.timeIn(60000);
    }
  }

  /** The cloud holds these garages now. */
  private sent(print: string): void {
    const c = this.reread();
    c.last = Date.now();
    c.fp = print;
    delete c.tryFp;
    delete c.wasFp;
    this.error = '';
    this.store();
  }

  /**
   * What is up there: nothing, or this phone's own last copy ('ours'), these
   * very garages ('same'), or somebody else's ('theirs', kept in `there`).
   * A look that fails throws, and leaves nothing to trust.
   */
  private async look(code: string, print: string): Promise<'ours' | 'same' | 'theirs'> {
    this.looked = 0;
    this.over = undefined;
    this.asked = Date.now();
    const r = await fetch(this.o.url + code, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
    let found: 'ours' | 'same' = 'ours';
    if (r.status === 404) this.over = 0;
    else {
      if (!r.ok) throw new Error(`cloud ${r.status}`);
      const d = ((await r.json()) ?? {}) as Record<string, unknown>;
      this.over = receivedAt(d);
      if (typeof d.code === 'string' && d.code) {
        let saves: (GarageSave | null)[] | null = null;
        try {
          saves = await readGarages(d.code);
        } catch {
          // Damaged, or from a newer version of the game: still not ours to write over.
        }
        const c = this.reread();
        const text = fingerprint(d.code); // what `fp` held before 1.62.5.0, so an update asks nobody for nothing
        const mark = saves ? garagesPrint(saves) : text;
        if (mark === print) found = 'same';
        else if (mark === c.tryFp || mark === c.wasFp) {
          // That send did arrive: it is the last copy, before the next try takes its place.
          c.fp = mark;
          delete c.tryFp;
          delete c.wasFp;
          this.store();
        } else if (mark !== c.fp && text !== c.fp) {
          this.there = { mark, saves, savedAt: num(d.savedAt) ? Math.min(d.savedAt, Date.now()) : 0 };
          return 'theirs';
        }
      }
    }
    this.looked = Date.now();
    return found;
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
  adopt(text: string, savedAt: number, saves: readonly (GarageSave | null)[]): void {
    const code = cleanCloudCode(text);
    if (!code) return;
    // The garages on this phone are now the copy in the cloud: nothing to send until they change.
    this.s = { code, on: true, last: savedAt, fp: garagesPrint(saves) };
    this.restores++;
    this.dirty = false;
    this.force = false;
    this.error = '';
    this.there = null;
    this.store();
    this.tell();
  }

  /** One short word or two for the heading: "Off", "Backed up 3 min ago". */
  status(): string {
    const c = this.state;
    if (!c.on) return t('cloud.status.off');
    if (this.error === 'offline') return t('cloud.status.offline');
    if (this.error === 'newer') return t('cloud.status.paused');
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
    if (this.error === 'unread') return t('cloud.info.heldUnread');
    if (this.error === 'newer') return t('cloud.info.newer');
    if (this.error) return t('cloud.info.failed');
    return c.code ? t('cloud.info.keep') : t('cloud.info.soon');
  }
}
