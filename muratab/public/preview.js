'use strict';
/*
 * Team preview (only in the dist/muratab-preview build, where window.MURATAB_PREVIEW is set).
 * Skips the first-visit setup by filling in the sample restaurant's profile, and adds a
 * slim team bar for jumping between looks, setup screens and a fresh demo.
 * Customers using the normal prototype never load this mode.
 */
const PREVIEW = Boolean(window.MURATAB_PREVIEW);
const DEMO_PROFILE = {
  managerName: 'Layla Haddad', managerTitle: 'General Manager', tagline: 'Burgers, wood-fired pizza and grills since 2014',
  requireManager: true, setupComplete: true, setupStep: 7,
};

/** Mark setup as done with a believable sample manager, so every page opens straight away. */
async function completeDemoProfile() {
  return api('PATCH', '/api/profile', DEMO_PROFILE);
}

function teamBarHtml() {
  return `<div class="team-bar" role="region" aria-label="${t('Team preview')}">
    <span class="team-tag">${t('Team preview')}</span>
    <span class="team-note">${t('Setup is skipped and the sample restaurant is filled in. Customers never see this bar.')}</span>
    <label class="team-ctl">${t('Look')}<select id="teamLook">${Object.entries(VENUES).map(([id, v]) => `<option value="${id}" ${effectiveVenue() === id ? 'selected' : ''}>${t(v.name)}</option>`).join('')}</select></label>
    <label class="team-ctl">${t('Setup screens')}<select id="teamStep"><option value="">${t('Choose…')}</option>${WIZARD_STEPS.map((s, i) => `<option value="${i}">${i + 1}. ${t(s.title)}</option>`).join('')}</select></label>
    <button type="button" class="btn sm" id="teamReset">${t('Reset demo')}</button>
  </div>`;
}

function mountTeamBar() {
  if (!PREVIEW) return;
  $('.team-bar')?.remove();
  $('.main-col').insertAdjacentHTML('afterbegin', teamBarHtml());
  $('#teamLook').addEventListener('change', async (e) => {
    // clear any per-location look so the choice is visible on every location
    const b = state.branches.find((x) => x.id === state.branchId);
    if (b?.venue) { await api('PATCH', `/api/branches/${b.id}`, { venue: '' }); b.venue = ''; }
    await savePrefs({ venue: e.target.value });
    mountTeamBar();
    render();
  });
  $('#teamStep').addEventListener('change', (e) => { if (e.target.value !== '') openWizard(Number(e.target.value)); e.target.value = ''; });
  $('#teamReset').addEventListener('click', () => confirmDialog(t('Reset the demo?'), t('Puts back the sample restaurant with fresh orders, stock and prices.'), t('Reset demo'), async () => {
    await api('POST', '/api/reset');
    await completeDemoProfile();
    location.reload();
  }));
}
