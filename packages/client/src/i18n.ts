import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'

import en from './locales/en.json'

export const SUPPORTED_LANGUAGES = [{ code: 'en', label: 'English' }] as const

export type SupportedLanguageCode = (typeof SUPPORTED_LANGUAGES)[number]['code']

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
  },
  lng: 'en',
  fallbackLng: 'en',
  supportedLngs: ['en'],
  load: 'languageOnly',
  interpolation: {
    escapeValue: false, // React already safe from XSS
  },
})

export default i18n
