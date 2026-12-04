// Interface languages supported by the web and Android apps (codes are shared with both clients).
// `rtl` = right-to-left script. `fallback` = language the clients use for strings not yet translated.
export const UI_LANGUAGES = [
  { code: 'en', rtl: false }, { code: 'hi', rtl: false }, { code: 'mr', rtl: false }, { code: 'gu', rtl: false },
  { code: 'bn', rtl: false }, { code: 'ta', rtl: false }, { code: 'te', rtl: false }, { code: 'kn', rtl: false },
  { code: 'ml', rtl: false }, { code: 'pa', rtl: false }, { code: 'or', rtl: false }, { code: 'as', rtl: false },
  { code: 'ur', rtl: true }, { code: 'sa', rtl: false }, { code: 'ks', rtl: true }, { code: 'kok', rtl: false },
  { code: 'sd', rtl: true }, { code: 'mni', rtl: false }, { code: 'br', rtl: false }, { code: 'doi', rtl: false },
  { code: 'sat', rtl: false }, { code: 'mai', rtl: false },
];
export const UI_LANGUAGE_CODES = UI_LANGUAGES.map((l) => l.code);
export const isUiLanguage = (code) => typeof code === 'string' && UI_LANGUAGE_CODES.includes(code);
