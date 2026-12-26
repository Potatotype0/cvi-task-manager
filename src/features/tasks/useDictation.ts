/** Speech to text by the browser (Iraqi Arabic or English). `text` grows while the person speaks. */
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useT } from '@/i18n'

type Speech = { start: () => void; stop: () => void; lang: string; interimResults: boolean; continuous: boolean
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null }
const ctor = (): (new () => Speech) | undefined => {
  const w = window as unknown as { SpeechRecognition?: new () => Speech; webkitSpeechRecognition?: new () => Speech }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

export function useDictation({ onText, onEnd }: { onText: (said: string) => void; onEnd?: (said: string) => void }) {
  const { t, locale } = useT()
  const [listening, setListening] = useState(false)
  const rec = useRef<Speech | null>(null)
  const cb = useRef({ onText, onEnd })
  cb.current = { onText, onEnd }
  useEffect(() => () => rec.current?.stop(), [])
  const toggle = () => {
    if (listening) { rec.current?.stop(); return }
    const Ctor = ctor()
    if (!Ctor) return
    const r = new Ctor()
    let said = ''
    r.lang = locale === 'ar' ? 'ar-IQ' : 'en-US'
    r.interimResults = true
    r.continuous = false
    r.onresult = (e) => { said = Array.from(e.results).map((x) => x[0].transcript).join(' '); cb.current.onText(said) }
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast.error(t('quick.micBlocked'))
      else if (e.error === 'no-speech') toast(t('quick.noSpeech'))
    }
    r.onend = () => { setListening(false); if (said) cb.current.onEnd?.(said) }
    rec.current = r
    setListening(true)
    r.start()
  }
  return { supported: typeof window !== 'undefined' && !!ctor(), listening, toggle }
}
