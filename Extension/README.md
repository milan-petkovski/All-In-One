# Extension

This directory contains the Chrome/Chromium browser extension (Manifest V3) for the **All In One** project.

## Structure of the `js/` Directory

| File                 | Role                                                                                                |
| -------------------- | --------------------------------------------------------------------------------------------------- |
| `popup-core.js`      | Central popup initializer: i18n, dark mode, volume, toast notifications, keyboard navigation        |
| `popup.js`           | Main entry point: imports all modules and initializes components                                    |
| `popup-settings.js`  | Settings panel: language selection, cookie blocker whitelist, analytics opt-out, full data export   |
| `popup-notes.js`     | Smart Notes: rich-text editor with math evaluation, date/URL insertion, and backup import/export    |
| `popup-counter.js`   | Character Counter: live character/word/line counts, SEO snippet validation, and reading time        |
| `popup-radio.js`     | Radio IN: live audio streaming engine with custom station support and auto-reconnect                |
| `popup-stopwatch.js` | Precision stopwatch with session history, timestamped laps, and Kick.com live sync                  |
| `popup-tracker.js`   | Webtime Tracker: per-domain time analytics, daily limits, localhost/dev filter, and backup export   |
| `popup-tech.js`      | Site Technologies detector: DOM inspection and optional DNS/IP network stack analysis               |
| `background.js`      | Service Worker: message bus, GA analytics tracking, clear-site-data, alarms                         |
| `content.js`         | Lightweight content script: dark mode, copy unlock, smart cookie blocker, on-demand tool loader     |
| `content-tools.js`   | On-demand heavy content tools: color picker, page ruler with aspect ratio, and font finder          |
| `marker_engine.js`   | Page marker / highlighter engine (injected on-demand)                                               |
| `offscreen.js`       | Offscreen document dedicated to audio playback (radio) with 150s idle auto-close                    |
| `yt.js`              | YouTube content script: return YouTube dislike integration                                          |

## Running Tests

```bash
cd Extension
npm test
```

Tests run via the native Node.js test runner (`node:test`): zero extra dependencies required.

## Linting

```bash
npm run lint          # Run ESLint validation
npm run lint:fix      # Automatically fix ESLint issues
```

## Syntax Check

Quick syntax validation across all JavaScript files without running the full linter:

```bash
npm run check:js
```

## Packaging

Build a clean, store-compliant production ZIP archive in `Extension/dist/`:

```bash
npm run build:zip
```

## Test Suite Structure

```
tests/
  runtime-mock-env.mjs      # createMockEnvironment: low-level DOM / Chrome API mock
  helpers/mock-env.mjs      # createExtensionTestEnv: dual-window simulation (popup + active tab)
  extension-smoke.test.mjs  # Manifest / package sync, locale integrity check
  hardening.test.mjs        # Security & performance guards: lazy i18n, locale validation, escaping
  runtime-behavior.test.mjs # Integration: core, radio, tech detector, stopwatch
  popup-core.test.mjs       # Unit: escapeHtml, getI18nMsg, switchView, showToast, initCore
  popup-counter.test.mjs    # Unit: character counter, SEO validation & reading time logic
  popup-notes.test.mjs      # Unit: smart notes storage & actions
  popup-radio.test.mjs      # Unit: radio stream management
  popup-stopwatch.test.mjs  # Unit: start/stop/lap/history/formatting
  popup-tech.test.mjs       # Unit: tech detector engine, icon mappings
  popup-tracker.test.mjs    # Unit: webtime tracker, domain limits & dev filter logic
  translations.test.mjs     # Unit: locale key, placeholder, and UTF-8 completeness checks
  background-logic.test.mjs # Unit: background worker message handlers
  content-logic.test.mjs    # Unit: content script helper algorithms
  popup-js-smoke.test.mjs   # Smoke: popup.js wiring & popup-settings.js state handling
```

## Versioning

The version number must remain identical across `manifest.json` and `package.json`.
The CI test `"manifest and package metadata stay aligned"` automatically verifies this on every push.

---

## Author & Support

Crafted by **Milan Petkovski** &bull; [Milan Web Portal](https://milanwebportal.com)  
[Support my work via PayPal](https://paypal.me/milanwebportal)

---
<p align="center">Made with care by <b>Milan Web Portal</b></p>


## Changes in 1.6.2 (19.12.2026)

- Smart Language Auto-Detection: replaced hardcoded Serbian initial defaults across `popup-core.js`, `background.js`, `content-tools.js`, and `marker_engine.js` with `resolveDefaultLang()`, automatically matching the browser UI language across all 55 bundled locales.
- Global English Fallback: set English (`en`) as the default fallback for unsupported locales and translation fetch failures while preserving manual Settings overrides.
- HTML & Accessibility: aligned `popup.html` root `<html lang="en">` with `manifest.json` (`default_locale: "en"`), added `title` and `aria-label` to `#langSelect`, and expanded unit tests (`117/117` Extension + `15/15` Website passing).

## Changes in 1.6.1 (14.12.2026)

- Dark Mode & Page Performance: removed the unconditional FOUC dark overlay on `document_start` so websites never flash black when Dark Mode is disabled, while preserving instant dark-theme loading and native dark-site re-checks.
- Tech Scanner: switched execution to `MAIN` world so global framework and library checks (`React`, `Vue`, `Next.js`, `GSAP`, `Three.js`, `Shopify`, `Stripe`, `gtag`, etc.) detect accurately, and eliminated the generic `[data-theme]` false positive for DaisyUI.
- Keyboard Shortcuts: fixed `dark_mode_toggle` and `enable_copy_toggle` shortcut handlers in `background.js` to toggle the matching `nightToggle` and per-domain storage keys.
- Webtime Tracker: added strict daily key parsing (`tracker_YYYY_M_D`), preventing settings keys from being treated as tracked days, and scoped daily limit warnings strictly to the daily view.
- Offscreen Audio & Permissions: fixed SFX `AudioContext` node re-creation after context close and streamlined `browsingData` permission request to preserve user gestures.
- Smart Notes AI: upgraded to the modern Chrome 138+ global `LanguageModel` API with legacy fallback and dynamic language summaries.
- Complete 55-Language Localization: added 28 missing and newly wired translation keys across all 55 locales (UTF-8 without BOM), verified with automated regression tests (`116/116` passing).

## Changes in 1.6.0 (05.11.2026)

- Character Counter: added comprehensive SEO hint validation, estimated reading time, and clean floating saved status.
- Webtime Tracker: added daily productivity limits with modern modal, quick presets, and localhost/dev domain filter toggle.
- Tech Scanner: expanded modern tech stack detection (Astro, Svelte 5, Supabase, Bun, Three.js, GSAP, Tailwind).
- Cookie Blocker: added smart host protection for web messaging apps (WhatsApp Web, Telegram, Discord, Slack) to prevent interface breakage.
- Content Script Optimization: lightweight initial script, on-demand injection of heavy tools (Color Picker, Ruler, Font Finder) via IIFE with duplicate protection.
- Radio Player: borderless plus button, centered input controls, and auto-reconnect stream stability.
- UI & UX: perfectly centered headers, smooth gear rotation on settings hover without layout shift, and floating save indicators on both Notes and Counter.
- Accessibility & Security: global :focus-visible rings, prefers-reduced-motion support, strict MV3 CSP compliance, and 100% automated test coverage.
