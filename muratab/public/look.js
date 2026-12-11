'use strict';
/*
 * Look & feel: the restaurant's own skin, brand colour, logo, cover photo and language,
 * plus an optional look per location (like themed stations in a gaming café).
 * Everything applies instantly and is saved with the restaurant profile.
 */

async function savePrefs(patch) {
  state.prefs = applyPrefs({ ...state.prefs, ...patch });
  applyLook();
  updateLivePill();
  mountTeamBar();
  try {
    await api('PATCH', '/api/profile', { preferences: patch });
  } catch (e) {
    toast(e.message, true);
  }
}

/** Kept for the header language button and older callers. */
async function setPref(key, value) {
  await savePrefs({ [key]: value });
  render();
}

/** The restaurant's default language. Each person can still pick their own in the top bar. */
function langSeg() {
  const numerals = deviceSettings().numerals || 'latn';
  return `<div class="seg" role="radiogroup" aria-label="${t('Language')}">${Object.entries(LANGUAGE_NAMES).map(([v, l]) =>
    `<button type="button" role="radio" lang="${v}" aria-checked="${state.prefs.language === v}" data-look-lang="${v}" class="${state.prefs.language === v ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${NATIVE_DIGITS[currentLang] ? `<div class="seg" role="radiogroup" aria-label="${t('Numbers')}">${[['latn', '123'], ['native', NATIVE_DIGITS[currentLang].slice(1, 4)]].map(([v, l]) =>
      `<button type="button" role="radio" aria-checked="${numerals === v}" data-numerals="${v}" class="${numerals === v ? 'on' : ''}">${l}</button>`).join('')}</div>` : ''}
    <span class="sub muted">${t('Staff can choose their own language from the top bar on their device.')}</span>`;
}
async function setRestaurantLanguage(lang) {
  setDeviceSetting('language', null); // follow the new default on this device
  await savePrefs({ language: lang });
}
function bindNumerals(root) {
  root.querySelectorAll('[data-numerals]').forEach((b) => b.addEventListener('click', () => {
    setDeviceSetting('numerals', b.dataset.numerals);
    state.prefs = applyPrefs(state.prefs);
    if ($('#modal').open) repaintLook(); else render();
  }));
}

function venueGallery(name = 'venue') {
  const suggested = suggestVenue(state.profile?.cuisine);
  return `<div class="venue-grid" role="radiogroup" aria-label="${t('Look')}">${Object.keys(VENUES).map((id) =>
    venueCard(id, { selected: state.prefs.venue === id, name, suggested: suggested === id && state.prefs.venue !== id })).join('')}</div>`;
}

function imagePick(kind, label, hint) {
  const img = state.profile?.[kind];
  return `<div class="pref"><span class="edit-head">${t(label)}</span>
    <div class="image-pick"><span class="thumb ${kind === 'cover' ? 'wide' : ''}">${img ? `<img src="${esc(img)}" alt="">` : t('None')}</span>
      <div class="edit-rows"><div class="actions"><label class="btn sm">${t(img ? 'Change' : 'Upload')}<input type="file" accept="image/png,image/jpeg,image/webp" data-upload="${kind}" hidden></label>
      ${img ? `<button type="button" class="btn sm danger" data-remove-img="${kind}">${t('Remove')}</button>` : ''}</div>
      <span class="sub muted">${t(hint)}</span></div></div></div>`;
}

function lookPanelHtml() {
  const v = VENUES[state.prefs.venue] || VENUES.classic;
  const b = state.branches.find((x) => x.id === state.branchId);
  const brand = state.prefs.brandColor || '';
  return `<h2>${t('Look & feel')}</h2>
    <p class="muted" style="margin:0">${t('Give Muratab your restaurant’s personality. Changes apply straight away.')}</p>
    <div class="edit-head">${t('Look')}</div>
    ${venueGallery()}
    <div class="look-row">
      <div class="pref"><span class="edit-head">${t('Light or dark')}</span>
        ${v.mode === 'both'
          ? `<div class="seg" role="radiogroup">${[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']].map(([m, l]) => `<button type="button" role="radio" aria-checked="${state.prefs.theme === m}" data-look-theme="${m}" class="${state.prefs.theme === m ? 'on' : ''}">${t(l)}</button>`).join('')}</div>`
          : `<span class="sub muted">${t(v.mode === 'dark' ? 'This look is always dark' : 'This look is always light')}</span>`}</div>
      <div class="pref"><span class="edit-head">${t('Brand colour')}</span>
        <div class="image-pick"><input type="color" id="brandColor" value="${brand || '#0f766e'}" aria-label="${t('Brand colour')}">
        ${brand ? `<button type="button" class="btn sm" id="brandReset">${t('Use the look’s colour')}</button>` : `<span class="sub muted">${t('Optional')}</span>`}</div></div>
      <div class="pref"><span class="edit-head">${t('Language')}</span>${langSeg()}</div>
    </div>
    <div class="look-row">
      ${imagePick('logo', 'Logo', 'Square works best')}
      ${imagePick('cover', 'Cover photo', 'Shown on the home screen')}
    </div>
    ${b ? `<div class="pref"><span class="edit-head">${t('Look for {b} only', { b: esc(b.name) })}</span>
      <select id="branchVenue" style="max-width:320px"><option value="">${t('Same as the restaurant')}</option>
        ${Object.entries(VENUES).map(([id, x]) => `<option value="${id}" ${b.venue === id ? 'selected' : ''}>${t(x.name)}</option>`).join('')}</select>
      <span class="sub muted">${t('Like themed stations in a gaming café, each location can have its own look.')}</span></div>` : ''}
    <div class="foot"><button class="btn primary">${t('Done')}</button></div>`;
}

function bindLookPanel(form) {
  form.querySelectorAll('[data-venue-card] input').forEach((i) => i.addEventListener('change', async () => {
    await savePrefs({ venue: i.value });
    repaintLook();
  }));
  form.querySelectorAll('[data-look-theme]').forEach((b) => b.addEventListener('click', async () => { await savePrefs({ theme: b.dataset.lookTheme }); repaintLook(); }));
  form.querySelectorAll('[data-look-lang]').forEach((b) => b.addEventListener('click', async () => { await setRestaurantLanguage(b.dataset.lookLang); repaintLook(); }));
  bindNumerals(form);
  const color = $('#brandColor', form);
  color?.addEventListener('input', () => { state.prefs = { ...state.prefs, brandColor: color.value }; applyLook(); });
  color?.addEventListener('change', async () => { await savePrefs({ brandColor: color.value }); repaintLook(); });
  $('#brandReset', form)?.addEventListener('click', async () => { await savePrefs({ brandColor: '' }); repaintLook(); });
  form.querySelectorAll('[data-upload]').forEach((input) => input.addEventListener('change', async () => {
    const kind = input.dataset.upload;
    const file = input.files[0];
    if (!file) return;
    try {
      const data = await resizeImage(file, kind === 'logo' ? { max: 256, type: 'image/png', limit: 140 * 1024 } : { max: 1600, type: 'image/jpeg', limit: 580 * 1024 });
      state.profile = await api('PATCH', '/api/profile', { [kind]: data });
      applyLook();
      toast(t(kind === 'logo' ? 'Logo saved' : 'Cover photo saved'));
      repaintLook();
    } catch (e) {
      toast(e.message, true);
    }
  }));
  form.querySelectorAll('[data-remove-img]').forEach((b) => b.addEventListener('click', async () => {
    state.profile = await api('PATCH', '/api/profile', { [b.dataset.removeImg]: null });
    applyLook();
    repaintLook();
  }));
  $('#branchVenue', form)?.addEventListener('change', async (e) => {
    try {
      const nb = await api('PATCH', `/api/branches/${state.branchId}`, { venue: e.target.value });
      Object.assign(state.branches.find((x) => x.id === state.branchId), nb);
      applyLook();
      repaintLook();
    } catch (err) {
      toast(err.message, true);
    }
  });
}

function repaintLook() {
  const form = $('#modalForm');
  if (!$('#modal').open) return;
  const y = form.scrollTop;
  form.innerHTML = lookPanelHtml();
  form.scrollTop = y;
  bindLookPanel(form);
  render();
}

function openLook() {
  preloadVenueFonts();
  modal(lookPanelHtml(), async () => {}, { wide: true });
  bindLookPanel($('#modalForm'));
}
