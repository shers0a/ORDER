import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from './locales/en'
import ro from './locales/ro'

export const languages = ['en', 'ro'] as const
export type Language = (typeof languages)[number]

/** Before sign-in, follow the browser; after it, the user's own setting wins (see App). */
const browserLanguage: Language = navigator.language.toLowerCase().startsWith('ro') ? 'ro' : 'en'

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, ro: { translation: ro } },
  lng: browserLanguage,
  fallbackLng: 'en',
  interpolation: { escapeValue: false }, // React already escapes
  returnObjects: true,
})

i18n.on('languageChanged', (lng) => document.documentElement.setAttribute('lang', lng))
document.documentElement.setAttribute('lang', browserLanguage)

export default i18n
