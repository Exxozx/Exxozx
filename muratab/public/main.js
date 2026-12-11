'use strict';
/* Start-up: load the restaurant, apply its look and language, and open the setup wizard on the first visit. */

async function init() {
  state.prefs = applyCachedPrefs();
  const [branches, ingredients, menu, ov, profile] = await Promise.all([
    api('GET', '/api/branches'), api('GET', '/api/ingredients'), api('GET', '/api/menu'), api('GET', '/api/overview'), api('GET', '/api/profile'),
  ]);
  Object.assign(state, { branches, ingredients, menu, meta: ov.meta, profile });
  state.prefs = applyPrefs(profile.preferences);
  if (PREVIEW) document.title = 'Muratab Team Preview';

  let saved = null;
  try { saved = localStorage.getItem('muratab.branch'); } catch {}
  state.branchId = branches.some((b) => b.id === saved) ? saved : branches[0].id;
  const sel = $('#branchSelect');
  sel.innerHTML = branches.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('');
  sel.value = state.branchId;
  sel.addEventListener('change', () => setBranch(sel.value));
  applyLook();

  document.querySelectorAll('.nav-item[data-view]').forEach((b) => b.addEventListener('click', () => { state.view = b.dataset.view; render(); }));
  $('#livePill').addEventListener('click', () => { state.view = 'prices'; render(); });
  // each person picks their own language on their own device; the restaurant default is in Look & feel
  $('#langSelect').addEventListener('change', (e) => {
    setDeviceSetting('language', e.target.value);
    state.prefs = applyPrefs(state.prefs);
    applyLook();
    updateLivePill();
    mountTeamBar();
    render();
  });
  $('#helpBtn').addEventListener('click', openHelp);
  flushCountQueue();
  $('#lookBtn').addEventListener('click', () => { document.body.classList.remove('nav-open'); openLook(); });
  const toggleNav = () => document.body.classList.toggle('nav-open');
  $('#menuBtn').addEventListener('click', toggleNav);
  $('#moreBtn').addEventListener('click', toggleNav);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.body.classList.remove('nav-open'); });
  document.addEventListener('click', (e) => {
    if (document.body.classList.contains('nav-open') && !e.target.closest('#sidebar, #menuBtn, #moreBtn')) document.body.classList.remove('nav-open');
  });

  if (PREVIEW && !profile.setupComplete) state.profile = await completeDemoProfile();
  mountTeamBar();
  if (state.profile.setupComplete) {
    state.view = 'home';
  } else {
    state.view = 'wizard';
    state.wizard = { step: profile.setupStep || 0, drafts: {} };
  }
  connectPrices();
  render();
}

init().catch((e) => {
  $('#view').innerHTML = `<div class="card empty">${t('Could not load')}: ${esc(e.message)}</div>`;
});
