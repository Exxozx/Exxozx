'use strict';
/*
 * Languages, theme and accent colour.
 * t('English text', { var }) returns the text in the current language, falling back to
 * English, so a missing translation never breaks the screen. To add a language, add a
 * dictionary to I18N and its name to LANGUAGE_NAMES.
 */
const LANGUAGE_NAMES = { en: 'English', ar: 'العربية', hi: 'हिन्दी', ur: 'اردو', tl: 'Tagalog' };
const RTL = ['ar', 'ur'];
// Arabic is complete; Hindi, Urdu and Tagalog cover the staff screens (orders, kitchen, counting).
const I18N = { en: {}, ar: {}, hi: {}, ur: {}, tl: {} };
let currentLang = 'en';
let currentNumerals = 'latn';

const NATIVE_DIGITS = { ar: '٠١٢٣٤٥٦٧٨٩', ur: '۰۱۲۳۴۵۶۷۸۹', hi: '०१२३४५६७८९' };
/** Western digits → the language's own digits, when "native numbers" is chosen. */
function digits(s) {
  const set = currentNumerals === 'native' && NATIVE_DIGITS[currentLang];
  return set ? String(s).replace(/[0-9]/g, (d) => set[d]).replace(/\./g, '٫') : String(s);
}

function t(key, vars) {
  let s = (I18N[currentLang] && I18N[currentLang][key]) || key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined ? m : typeof vars[k] === 'number' ? digits(vars[k]) : vars[k]));
  return s;
}

/** Each person (device) can choose their own language and number style. */
const DEVICE_KEY = 'muratab.device';
function deviceSettings() { try { return JSON.parse(localStorage.getItem(DEVICE_KEY) || '{}'); } catch { return {}; } }
function setDeviceSetting(k, v) {
  const d = deviceSettings();
  if (v === null) delete d[k]; else d[k] = v;
  try { localStorage.setItem(DEVICE_KEY, JSON.stringify(d)); } catch {}
}

const ACCENT_SWATCHES = {
  teal: { name: 'Teal', color: '#0f766e' },
  saffron: { name: 'Saffron', color: '#b45309' },
  indigo: { name: 'Indigo', color: '#4338ca' },
  rose: { name: 'Rose', color: '#be123c' },
  olive: { name: 'Olive', color: '#4d7c0f' },
};

// The page host may already set a theme on <html>; "System" hands control back to it.
const HOST_THEME = document.documentElement.getAttribute('data-theme');
const PREFS_CACHE = 'muratab.prefs';

function applyPrefs(prefs = {}) {
  const root = document.documentElement;
  const p = { theme: 'system', accent: 'teal', language: 'en', ...prefs };
  if (p.theme === 'system') {
    if (HOST_THEME) root.setAttribute('data-theme', HOST_THEME);
    else root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', p.theme);
  }
  const dev = deviceSettings();
  const lang = dev.language || p.language;
  currentLang = I18N[lang] ? lang : 'en';
  currentNumerals = dev.numerals || 'latn';
  root.lang = currentLang;
  root.dir = RTL.includes(currentLang) ? 'rtl' : 'ltr';
  const sel = document.getElementById('langSelect');
  if (sel) sel.value = currentLang;
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  try { localStorage.setItem(PREFS_CACHE, JSON.stringify(p)); } catch {}
  return p;
}

/** Apply the last-used look straight away so the page doesn't flash before data loads. */
function applyCachedPrefs() {
  try { return applyPrefs(JSON.parse(localStorage.getItem(PREFS_CACHE) || '{}')); } catch { return applyPrefs({}); }
}
