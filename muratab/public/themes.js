'use strict';
/*
 * Venue looks. Like a gaming café skinning every station, each restaurant – and, if it
 * wants, each location – gets its own look: palette, display typeface, corner shape,
 * card style and background pattern. The full styling lives in styles.css under
 * html[data-venue="…"]; this file has what the pickers need (names, previews, fonts)
 * plus the brand colour and logo handling.
 */
const VENUES = {
  classic: { name: 'Classic', bestFor: 'Any restaurant', mode: 'both', display: 'Space Grotesk',
    preview: { bg: '#f5f6f4', surface: '#ffffff', text: '#17201d', accent: '#0f766e', accent2: '#e0f2ef' }, keywords: [] },
  arcade: { name: 'Arcade', bestFor: 'Gaming cafés, esports lounges, late-night spots', mode: 'dark', display: 'Chakra Petch', font: 'Chakra+Petch:wght@500;600;700',
    preview: { bg: '#07070d', surface: '#11121e', text: '#e9ecff', accent: '#22e1ff', accent2: '#ff2bd6' },
    keywords: ['gaming', 'game', 'esports', 'arcade', 'lan', 'console', 'playstation', 'pc cafe', 'late night'] },
  majlis: { name: 'Majlis', bestFor: 'Emirati, Arabic and Levantine kitchens', mode: 'light', display: 'Reem Kufi', font: 'Reem+Kufi:wght@500;600;700',
    preview: { bg: '#f6efe4', surface: '#fffaf2', text: '#2b1d12', accent: '#9a5b13', accent2: '#1f5a4a' },
    keywords: ['emirati', 'arabic', 'arab', 'lebanese', 'levant', 'khaleeji', 'majlis', 'mandi', 'machboos', 'syrian', 'turkish', 'persian', 'iraqi', 'yemeni', 'middle eastern', 'grill', 'مشاوي', 'إماراتي', 'عربي'] },
  trattoria: { name: 'Trattoria', bestFor: 'Italian, pizzerias, cafés and bakeries', mode: 'light', display: 'DM Serif Display', font: 'DM+Serif+Display',
    preview: { bg: '#fbfaf5', surface: '#ffffff', text: '#1f2a1c', accent: '#2f6b3a', accent2: '#c8372d' },
    keywords: ['italian', 'pizza', 'pasta', 'trattoria', 'pizzeria', 'cafe', 'café', 'coffee', 'bakery', 'bistro', 'french', 'brunch'] },
  sakura: { name: 'Sakura', bestFor: 'Japanese, sushi and pan-Asian', mode: 'light', display: 'Zen Maru Gothic', font: 'Zen+Maru+Gothic:wght@500;700',
    preview: { bg: '#fbf7f6', surface: '#ffffff', text: '#1d1a24', accent: '#b23a5a', accent2: '#2b3a67' },
    keywords: ['japanese', 'sushi', 'ramen', 'asian', 'korean', 'thai', 'chinese', 'vietnamese', 'izakaya', 'dim sum', 'noodle'] },
  coastal: { name: 'Coastal', bestFor: 'Seafood, beach clubs and poke bars', mode: 'light', display: 'Josefin Sans', font: 'Josefin+Sans:wght@500;600;700',
    preview: { bg: '#eff6f7', surface: '#ffffff', text: '#0c2a36', accent: '#0e7490', accent2: '#f2a65a' },
    keywords: ['seafood', 'fish', 'beach', 'coastal', 'poke', 'oyster', 'marina', 'sea'] },
  street: { name: 'Street', bestFor: 'Burgers, shawarma, food trucks and fast food', mode: 'light', display: 'Bebas Neue', font: 'Bebas+Neue',
    preview: { bg: '#fffbea', surface: '#ffffff', text: '#111111', accent: '#111111', accent2: '#ffd400' },
    keywords: ['burger', 'street', 'food truck', 'fast food', 'fried chicken', 'shawarma', 'wings', 'hot dog', 'taco', 'kebab'] },
  noir: { name: 'Noir', bestFor: 'Fine dining, steakhouses and lounges', mode: 'dark', display: 'Cormorant Garamond', font: 'Cormorant+Garamond:wght@500;600;700',
    preview: { bg: '#0f0e0d', surface: '#191816', text: '#f2ede6', accent: '#c9a86a', accent2: '#7a2e2e' },
    keywords: ['fine dining', 'steakhouse', 'steak', 'lounge', 'omakase', 'cocktail', 'tasting', 'wine', 'supper club'] },
};

/** Suggest a look from the cuisine / concept the owner typed. */
function suggestVenue(text) {
  const s = String(text || '').toLowerCase();
  let best = null;
  for (const [id, v] of Object.entries(VENUES)) {
    const hit = v.keywords.find((k) => s.includes(k));
    if (hit && (!best || hit.length > best.len)) best = { id, len: hit.length };
  }
  return best?.id || null;
}

/** Which look is on screen: the current location's own look, else the restaurant's. */
function effectiveVenue() {
  const b = state.branches?.find((x) => x.id === state.branchId);
  return (b?.venue && VENUES[b.venue] ? b.venue : null) || (VENUES[state.prefs?.venue] ? state.prefs.venue : 'classic');
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function inkFor(hex) {
  const [r, g, b] = hexToRgb(hex).map((c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#111111' : '#ffffff';
}

/** Apply the look: venue skin, its display font, and the restaurant's own brand colour if set. */
function applyLook() {
  const root = document.documentElement;
  const venue = effectiveVenue();
  root.setAttribute('data-venue', venue);
  const v = VENUES[venue];
  if (v.font && !document.getElementById(`font-${venue}`)) {
    const link = document.createElement('link');
    link.id = `font-${venue}`;
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${v.font}&display=swap`;
    document.head.appendChild(link);
  }
  const brand = state.prefs?.brandColor;
  if (brand && /^#[0-9a-f]{6}$/i.test(brand)) {
    root.style.setProperty('--accent', brand);
    root.style.setProperty('--accent-ink', inkFor(brand));
    root.style.setProperty('--accent-soft', `color-mix(in srgb, ${brand} 16%, var(--surface))`);
  } else {
    ['--accent', '--accent-ink', '--accent-soft'].forEach((p) => root.style.removeProperty(p));
  }
  renderBrand();
}

/** The restaurant's identity in the sidebar: its logo (or monogram) and name. */
function renderBrand() {
  const p = state.profile || {};
  const name = state.meta?.chainName || p.restaurantName || 'Muratab';
  const mark = $('#brandMark');
  if (!mark) return;
  mark.innerHTML = p.logo ? `<img src="${esc(p.logo)}" alt="">` : `<span>${esc(name.trim().charAt(0).toUpperCase() || 'M')}</span>`;
  $('#brandName').textContent = name;
  const b = state.branches?.find((x) => x.id === state.branchId);
  $('#chainName').textContent = b ? b.name : t('Inventory & supply network');
}

/** A small, faithful preview of a look for the pickers. */
function venueCard(id, { selected, name = 'venue', suggested = false } = {}) {
  const v = VENUES[id];
  const p = v.preview;
  return `<label class="venue-card ${selected ? 'on' : ''}" data-venue-card="${id}">
    <input type="radio" name="${name}" value="${id}" ${selected ? 'checked' : ''}>
    <span class="venue-preview venue-pv-${id}" style="--pv-bg:${p.bg};--pv-surface:${p.surface};--pv-text:${p.text};--pv-accent:${p.accent};--pv-accent2:${p.accent2}" aria-hidden="true">
      <span class="pv-bar"></span>
      <span class="pv-title" style="font-family:'${v.display}', var(--display)">Aa</span>
      <span class="pv-row"><i></i><i></i><i></i></span>
      <span class="pv-btn"></span>
    </span>
    <span class="venue-meta"><strong>${t(v.name)}${suggested ? ` <span class="chip s-ok">${t('Suggested')}</span>` : ''}</strong><span class="sub muted">${t(v.bestFor)}</span></span>
  </label>`;
}

/** Load every look's font once, so the picker previews show the real typefaces. */
function preloadVenueFonts() {
  if (document.getElementById('font-all-venues')) return;
  const fams = Object.values(VENUES).filter((v) => v.font).map((v) => `family=${v.font}`).join('&');
  const link = document.createElement('link');
  link.id = 'font-all-venues';
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?${fams}&display=swap`;
  document.head.appendChild(link);
}

/** Shrink an uploaded picture in the browser before saving it (logos ≤ 256px, covers ≤ 1600px). */
function resizeImage(file, { max, type = 'image/jpeg', limit }) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(file.type)) return reject(new Error(t('Choose a PNG, JPEG or WebP picture')));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let q = 0.86;
      let out = c.toDataURL(type, q);
      while (out.length > limit && q > 0.4) { q -= 0.12; out = c.toDataURL(type === 'image/png' ? 'image/webp' : type, q); }
      if (out.length > limit) return reject(new Error(t('That picture is too large – try a smaller one')));
      resolve(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(t('Could not read that picture'))); };
    img.src = url;
  });
}
