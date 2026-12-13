import { useEffect, useState, type CSSProperties } from 'react'
import { useT } from '@/i18n'
import './intro.css'

const COLS = 12
// Fixed jitter so the columns flip a little out of step, like a real board.
const JITTER = [0.02, 0.06, 0, 0.05, 0.03, 0.07, 0.01, 0.05, 0.02, 0.06, 0.03, 0]
const LENGTH_MS = 2000
const SEEN_KEY = 'cvi-intro-seen'

/** Plays once per app open (tab session); never for people who ask for less motion. */
function shouldPlay() {
  try {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false
    return sessionStorage.getItem(SEEN_KEY) !== '1'
  } catch {
    return false
  }
}

/** The CVI ARCH logo, from the vector file. */
function Logo() {
  return (
    <svg className="intro-logo" viewBox="0 0 221.92 40.11" aria-hidden>
      <path d="M8.32,30.07c.96,2.8,4.63,3.18,7.38,3.18h20.08c4.41-.02,3.8-5.92,3.92-8.77l7.27.02c.19,6.14-.5,12.8-7.41,14.64-2.51.67-5.11.98-7.79.98h-15.83c-2.58,0-5.09-.38-7.51-1.05-5.97-1.65-7.7-6.86-8.15-12.45-.36-4.51-.35-8.93.02-13.45C.72,7.78,2.51,2.73,8.17,1.13c2.09-.59,4.22-.91,6.43-.98,6.18-.2,12.21-.2,18.39.02,2.38.09,4.66.41,6.88,1.08,6.58,1.98,7.28,8.54,7.1,14.6l-7.3.02c-.1-3.08.5-8.03-3.32-8.76-1.81-.35-3.66-.49-5.56-.49h-14.13c-1.82,0-3.6.16-5.33.5-2.82.54-3.54,3.28-3.74,5.84-.34,4.39-.63,13.12.74,17.11Z" />
      <path d="M88.88.99l8.3.02-20.8,38.66h-7.74S47.79,1.07,47.79,1.07c2.82-.12,5.52-.11,8.35-.07l16.37,31.08L88.88.99Z" />
      <polygon points="106.86 39.64 99.55 39.66 99.55 .98 106.86 .98 106.86 39.64" />
      <path d="M171.1,38.22l-2.19.06-3.8-7.17h-11.31s0,7.18,0,7.18l-2.25-.03v-17.89s14.17.01,14.17.01c1.13,0,2.29.26,3.39.44,1.09.42,2.08,1.09,2.31,2.31.33,1.77.44,3.78-.2,5.48-.59,1.57-2.16,1.94-3.94,2.3l3.81,7.31ZM169.09,27.94c.54-1.44.29-2.81.22-4.19-.26-.69-.98-1.46-1.86-1.46l-13.66-.03v6.96s12.48-.05,12.48-.05c.9,0,2.49-.33,2.82-1.23Z" />
        <path d="M181.03,36.55l11.13.04c1.24,0,2.28-.97,2.43-2.12l.29-2.26,2.17.02c.05,2.9-.68,5.47-3.81,5.95s-10.77.51-13.87,0c-2.14-.35-3.65-1.83-4.01-3.98-.55-3.31-.58-6.710.03-10.02.36-1.97,1.78-3.39,3.73-3.73,3.09-.53,11-.51,14.1.01s3.83,3.23,3.83,6.08h-2.24c-.08-1.23-.06-2.39-.73-3.4-.47-.7-1.73-1.12-2.63-1.12l-10.78.03c-1.71,0-3.01,1.15-3.21,2.78-.36,2.91-.36,5.8-.01,8.71.21,1.8,1.61,2.99,3.58,3Z" />
        <path d="M143.47,34.23l-14.23-.02-2.24,4c-.77.08-1.72.08-2.6-.03l10.41-17.81,3.02-.02,10.44,17.86-2.59.08-2.21-4.06ZM142.26,32.3l-5.93-10.31-5.97,10.32h11.9Z" />
        <polygon points="221.92 38.22 219.68 38.28 219.66 30.16 203.19 30.15 203.19 38.29 200.94 38.27 200.93 20.45 203.17 20.31 203.19 28.25 219.66 28.24 219.68 20.36 221.92 20.38 221.92 38.22" />
    </svg>
  )
}

/**
 * The app intro: two lines of bold type break into vertical slices,
 * flip like a departures board and land on the CVI logo. Two seconds;
 * a tap, click or key press anywhere skips it.
 */
export function Intro() {
  const { locale } = useT()
  const [state, setState] = useState<'play' | 'leave' | 'done'>(() => (shouldPlay() ? 'play' : 'done'))

  useEffect(() => {
    if (state === 'done') return
    try { sessionStorage.setItem(SEEN_KEY, '1') } catch { /* private mode */ }
    const ms = state === 'play' ? LENGTH_MS : 200
    const id = window.setTimeout(() => setState('done'), ms)
    return () => window.clearTimeout(id)
  }, [state])

  useEffect(() => {
    if (state !== 'play') return
    const onKey = () => setState('leave')
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [state])

  if (state === 'done') return null

  const ar = locale === 'ar'
  const words = ar
    ? <div className="intro-words" lang="ar" dir="rtl">خطّط شغلك<br />واشتغل بخطّتك</div>
    : <div className="intro-words" lang="en">Plan your work<br />Work your plan</div>

  return (
    <div
      className={`intro${state === 'leave' ? ' is-leaving' : ''}`}
      onPointerDown={() => setState('leave')}
      role="presentation"
    >
      <div className="intro-board" aria-hidden>
        {Array.from({ length: COLS }, (_, i) => {
          // Arabic reads right to left, so the flip runs that way too.
          const order = ar ? COLS - 1 - i : i
          const style = {
            left: `${(i * 100) / COLS}%`,
            width: `${100 / COLS}%`,
            '--d': `${(order * 0.012 + JITTER[i]).toFixed(3)}s`,
            '--o': i % 2 ? 'bottom' : 'top',
          } as CSSProperties
          return (
            <div key={i} className="intro-col" style={style}>
              <div className="intro-inner" style={{ left: `${-i * 100}%`, width: `${COLS * 100}%` }}>
                <div className="intro-face intro-a">{words}</div>
                <div className="intro-face intro-b"><Logo /></div>
              </div>
              <div className="intro-bar" />
            </div>
          )
        })}
      </div>
      <div className="intro-tag">{ar ? 'مهام  ·  Tasks' : 'Tasks  ·  مهام'}</div>
      <div className="intro-skip">{ar ? 'اضغط للتخطي' : 'Tap to skip'}</div>
    </div>
  )
}
