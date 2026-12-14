import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

test('manifest and package versions match', () => {
  const m = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
  const p = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(m.version, p.version);
});

test('content script does not load translations eagerly', () => {
  const toolsSrc = readFileSync(new URL('../js/content-tools.js', import.meta.url), 'utf8');
  assert.match(toolsSrc, /function ensureTranslations\(/);
  const contentSrc = readFileSync(new URL('../js/content.js', import.meta.url), 'utf8');
  assert.doesNotMatch(contentSrc, /loadTranslations\(\)/);
});

test('background validates locale codes and tracker escapes domains', () => {
  const bg = readFileSync(new URL('../js/background.js', import.meta.url), 'utf8');
  assert.match(bg, /function isValidLocaleCode\(/);
  assert.match(bg, /isValidLocaleCode\(request\.lang\)/);
  const tr = readFileSync(new URL('../js/popup-tracker.js', import.meta.url), 'utf8');
  assert.match(tr, /data-domain="\$\{escapeHtml\(domain\)\}"/);
});

test('content script avoids unconditional FOUC dark overlay and cleans cookie debounce timer', () => {
  const contentSrc = readFileSync(new URL('../js/content.js', import.meta.url), 'utf8');
  assert.doesNotMatch(contentSrc, /aio-fouc-style/);
  assert.match(contentSrc, /clearTimeout\(cookieScanDebounceId\)/);
});

test('background shortcuts use matching storage keys (nightToggle and tab domain)', () => {
  const bg = readFileSync(new URL('../js/background.js', import.meta.url), 'utf8');
  assert.match(bg, /toolAction === "dark_mode_toggle"[\s\S]*nightToggle/);
  assert.match(bg, /toolAction === "enable_copy_toggle"[\s\S]*extractDomain\(sender\?\.tab\?\.url/);
});

test('tech scanner executes in MAIN world without generic data-theme DaisyUI false positive', () => {
  const tech = readFileSync(new URL('../js/popup-tech.js', import.meta.url), 'utf8');
  assert.match(tech, /world:\s*"MAIN"/);
  assert.doesNotMatch(tech, /querySelector\('\[data-theme\]'\)/);
});

test('offscreen resets AudioContext SFX nodes when context closes or changes', () => {
  const offscreen = readFileSync(new URL('../js/offscreen.js', import.meta.url), 'utf8');
  assert.match(offscreen, /sfxCompressor\.context !== ctx/);
});

test('tracker strictly validates daily keys and applies daily limit only in day mode', () => {
  const tr = readFileSync(new URL('../js/popup-tracker.js', import.meta.url), 'utf8');
  assert.match(tr, /TRACKER_DAY_KEY_RE\s*=\s*\/\^tracker_\(\\d\{4\}\)_\(\\d\{1,2\}\)_\(\\d\{1,2\}\)\$\//);
  assert.match(tr, /mode === "day" && limitSec > 0 && sec >= limitSec/);
});

test('notes AI supports modern global LanguageModel API', () => {
  const notes = readFileSync(new URL('../js/popup-notes.js', import.meta.url), 'utf8');
  assert.match(notes, /globalThis\.LanguageModel/);
  assert.match(notes, /modernLm\.availability/);
});

test('every i18n key referenced in popup.html and js modules exists in en/messages.json', () => {
  const en = JSON.parse(readFileSync(new URL('../_locales/en/messages.json', import.meta.url), 'utf8'));
  const html = readFileSync(new URL('../popup.html', import.meta.url), 'utf8');
  const missing = [];

  for (const m of html.matchAll(/data-i18n(?:-[a-z]+)?="([^"]+)"/g)) {
    if (!en[m[1]]) missing.push(`popup.html:${m[1]}`);
  }

  const jsDir = new URL('../js/', import.meta.url);
  for (const file of readdirSync(jsDir)) {
    if (!file.endsWith('.js')) continue;
    const src = readFileSync(new URL(file, jsDir), 'utf8');
    for (const m of src.matchAll(/getI18nMsg\(\s*['"]([^'"]+)['"]/g)) {
      if (!en[m[1]]) missing.push(`js/${file}:${m[1]}`);
    }
  }

  assert.deepEqual(missing, [], `Missing i18n keys: ${missing.join(', ')}`);
});
