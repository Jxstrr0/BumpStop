/**
 * The Longlight Supporter line (a studio piece, Kelbo picked it, 8 December
 * 2026): a "Longlight Supporter" badge for a Supporter, a quiet sign-in link
 * for everyone else, and on the credits a thank-you to every Supporter that
 * everyone sees. Every copy redraws when the answer changes.
 */
import { t } from '../data/strings'
import { isSupporter, onSupporter, SIGN_IN_URL } from '../persist/supporter'
import { el } from './dom'

const lines = new Set<{ box: HTMLElement; thanks: boolean }>()

function draw(box: HTMLElement, thanks: boolean): void {
  box.replaceChildren()
  if (isSupporter()) {
    box.append(el('span', 'll-badge', t('supporter.badge')))
  } else {
    const a = el('a', '', t('supporter.signIn'))
    a.href = SIGN_IN_URL
    a.target = '_blank'
    a.rel = 'noopener'
    box.append(a)
  }
  if (thanks) box.append(el('span', '', t('supporter.thanks')))
}

/** A Supporter line: `thanks` adds the thank-you everyone sees (the credits). */
export function supporterLine(thanks: boolean): HTMLElement {
  const box = el('p', 'll-supporter-line')
  const line = { box, thanks }
  lines.add(line)
  draw(box, thanks)
  return box
}

onSupporter(() => {
  for (const l of lines) draw(l.box, l.thanks)
})
