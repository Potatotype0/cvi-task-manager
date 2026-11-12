import i18n from 'i18next'
import { initReactI18next, useTranslation } from 'react-i18next'
import ar from './ar.json'
import en from './en.json'

export type Locale = 'ar' | 'en'

const saved = (() => {
  try { return localStorage.getItem('cvi-locale') as Locale | null } catch { return null }
})()

i18n.use(initReactI18next).init({
  resources: { ar: { translation: ar }, en: { translation: en } },
  lng: saved ?? 'ar',
  fallbackLng: 'ar',
  interpolation: { escapeValue: false },
})

export function applyLocale(locale: Locale) {
  i18n.changeLanguage(locale)
  document.documentElement.lang = locale
  document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr'
  try { localStorage.setItem('cvi-locale', locale) } catch { /* private mode */ }
}
applyLocale((i18n.language as Locale) ?? 'ar')

/** t() plus the current locale and a picker for name_ar / name_en fields. */
export function useT() {
  const { t, i18n: inst } = useTranslation()
  const locale = (inst.language === 'en' ? 'en' : 'ar') as Locale
  const pick = (o: { name_ar: string; name_en: string } | null | undefined) =>
    o ? (locale === 'ar' ? o.name_ar : o.name_en) : ''
  return { t, locale, pick }
}

export default i18n
