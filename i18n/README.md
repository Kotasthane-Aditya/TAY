# Interface languages (web + Android)

One catalog format, one language list and one set of tools for both apps. The **AI voice assistant is out of scope and is never
touched** (see `exclude.json`): its recording, speech-to-text, language detection, prompts, voice settings/consent and the AI review
screen keep their own language handling. The interface language is stored separately (`users.ui_language`, `GET/PUT
/user/preferences`), never in `users.language`.

## Layout
| Path | What |
|---|---|
| `languages.json` | the 22 languages: code, native + English name, script, RTL flag, Intl locale, fallback, status (`complete` / `partial`) |
| `catalog/<code>.json` | `{ "English source text": "translation" }` per language; `catalog/en.json` is generated (identity map) |
| `server-messages.json` | the backend's English validation/error messages (collected from `backend/src`), translated through the same catalogs |
| `tools.mjs` | `extract` (rebuild en.json from the code), `check` (coverage/placeholders), `sync` (copy catalogs into the apps), `server-messages` |
| `codemod-web.mjs`, `codemod-android.mjs` | convert hard-coded UI text to translation calls; list what needs a human |
| `gen-rtl-css.mjs` | generates `web/src/i18n/rtl.css` (right-to-left overrides for physical Tailwind classes) |

Run after any text change: `node i18n/tools.mjs extract && node i18n/tools.mjs check`, then `node i18n/tools.mjs sync`.

## Keys, placeholders, plurals
The **English text is the key** (natural keys). `t('Save changes')` shows the English text when no translation exists, so nothing
can ever show an empty label. Variables are `{name}`; plurals use a small ICU subset:
`t('{count, plural, one {# task} other {# tasks}}', { count })`. Never build a sentence from fragments (`t('Total') + n + t('tasks')`):
word order differs between languages, use one sentence with placeholders. Never translate enum/API values, ids, URLs or user data
(task titles, names, descriptions, amounts, imported records).

## Web (`web/src/i18n`)
* In components and hooks: `const { t } = useT()` then `t('…')`. The hook re-renders the component when the language changes.
* In event handlers/services you may import `t` from `@/i18n` (reads the current language at call time).
* Module-level constants: wrap with `tx('…')` (extraction marker, returns the key) and render with `t(item.label)`.
* A local variable called `t` shadows the translator: rename it.
* Dates/relative times: `fmtDate` / `fmtRelative` in `lib/format.ts` are language-aware. Amounts keep Latin digits and Indian grouping in every language.
* Server messages shown to the user: `t(message)` (unknown or dynamic messages stay English).

## Android (`co.tay.app.core.i18n`)
* `tr("English text", "name" to value)` everywhere (Compose, view models, workers): it reads the language's snapshot state, so
  composables recompose by themselves when the language changes. `trk("…")` marks a constant for extraction.
* Never call `tr` for a `const val`, top-level `val`, enum entry or property initialiser: they run once. Make them functions or translate where shown.
* Catalogs are bundled assets (`assets/i18n/*.json`, written by `tools.mjs sync`); the saved language is read synchronously at start.
* Dates use `Format` (language-aware locale). RTL: `LocalLayoutDirection` is set at the root.

## QA: the pseudo-language
Language code `qps` (hidden, not in the picker) wraps every translated string in `⟦ ⟧`. Any visible text **without** brackets is
hard-coded English. Web: `localStorage.setItem('tay.uiLanguage', 'qps')` and reload. Android (dev/debug build):
`adb shell run-as in.co.tay.app.dev sh -c "mkdir -p shared_prefs; echo '<map><string name=\"ui_language\">qps</string></map>' > shared_prefs/tay_i18n.xml"` then restart the app.
User data (task titles, names) is not translated and shows without brackets by design.

## Adding a language
Add it to `languages.json` and `backend/src/lib/ui-languages.js` (a test keeps them in sync), create `catalog/<code>.json`, run `sync`. Set
`status: "partial"` until every string is translated; partial languages show a "Translation in progress" badge and fall back to their
`fallback` language, then English.
