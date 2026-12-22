/**
 * Decisions on the radio, on screen (1.59): the card under the stage's
 * picture with the co-driver's question, a button per answer with what it
 * costs, and what this ground does to the truck at that pace. The rules are
 * in `src/sim/radioCalls.ts`.
 */
import { t, tf, type StringKey } from '../data/strings'
import { currentPace, type RaidState, type StageRun } from '../sim/raid'
import { pieceCheck, type CallAnswer, type RadioAsk, type RadioCall } from '../sim/radioCalls'
import { toCelsius } from '../sim/units'
import { BAND_WORD } from './charts'
import { el, num } from './dom'
import { groundName } from './paceCheck'
import { lostTime, partName } from './raid'

function question(ask: RadioAsk, run: StageRun): string {
  const words = { km: num(ask.length / 1000), ground: groundName(ask.ground) }
  if (ask.kind === 'hot') return tf('ask.hot', { ...words, part: partName('bottoming', ask.corner).toLowerCase() })
  if (ask.kind === 'worn') return tf('ask.worn', { ...words, part: partName(ask.part!, ask.corner).toLowerCase(), pct: num(ask.damage * 100) })
  return tf('ask.rough', { ...words, pace: t(`pace.${currentPace(run)}` as StringKey) })
}

/** What an answer costs in time, then what it means. */
function answerNote(ask: RadioAsk, { id, lost }: RadioAsk['answers'][number]): string {
  if (id === 'hold') return t('ask.holdNote')
  const time = tf(lost > 0 ? 'ask.costs' : 'ask.wins', { time: lostTime(Math.abs(lost)) })
  const why = `ask.${ask.kind}.${id}Note` as StringKey
  return ask.kind === 'rough' ? time : `${time} ${t(why)}`
}

/** What this ground does to the truck after an answer: how hot the shocks settle, how much it wears, and the chance of a stop. */
function forecast(state: RaidState, run: StageRun, ask: RadioAsk, id: CallAnswer): string {
  const c = ask.hard && id === ask.answers.at(-1)!.id ? ask.hard : pieceCheck(state, run, ask, id)
  return `${c.broke === 'fade' ? t('ask.fades') : tf('ask.oil', { oil: num(toCelsius(c.oil)), word: BAND_WORD[c.oilBand] })} ${c.wear >= 1 ? t('ask.breaks') : c.wear < 0.005 ? t('ask.noWear') : tf('ask.wear', { pct: num(c.wear * 100) })}${c.trouble >= 0.01 ? ` ${tf('ask.trouble', { pct: num(c.trouble * 100) })}` : ''}`
}

/** The card's contents. `answered` gets the player's pick. */
export function askCard(state: RaidState, run: StageRun, ask: RadioAsk, answered: (id: CallAnswer) => void): HTMLElement[] {
  const list = el('div', 'ask-answers')
  for (const a of ask.answers) {
    const b = el('button', 'fix-btn job-btn')
    b.type = 'button'
    const note = el('span', 'fix-where', answerNote(ask, a))
    b.append(el('span', 'fix-what', t(`ask.say.${a.id}`)), note)
    b.addEventListener('click', () => answered(a.id))
    list.append(b)
    // A stop is about the time it takes. The rest say what the ground will do, worked out between frames so the card is there at once.
    if (a.id !== 'stop' && a.id !== 'change') {
      window.setTimeout(() => {
        if (note.isConnected) note.append(` ${forecast(state, run, ask, a.id)}`)
      }, 0)
    }
  }
  const head = el('h4', 'raid-sub', t('ask.head'))
  head.tabIndex = -1
  return [head, el('p', 'ask-words', question(ask, run)), list]
}

/** A line for the log, the checkpoint and the results: "km 43, on the radio: ease off." Standing time goes on the end. */
export function callText(c: RadioCall): string {
  const said = tf('ask.log', { km: num(c.at / 1000, 1), said: t(`ask.say.${c.answer}`).toLowerCase() })
  if (c.lost <= 0 || (c.answer !== 'change' && c.answer !== 'nurse')) return said
  return `${said} ${tf(`ask.log.${c.answer}`, { lost: lostTime(c.lost) })}`
}
