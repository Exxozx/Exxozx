'use strict';
/*
 * Built-in help: one short tip at the top of each page (dismissible), a help panel with a
 * few tips for the current screen, and a WhatsApp button to the support team.
 */
const HELP = {
  home: ['Start here each shift: the attention list shows only what needs a decision now.', 'Tap a tile to change that part of your restaurant’s profile.'],
  orders: ['Accepting an order takes its ingredients out of stock.', 'Delivery-app orders wait in “New from apps” unless auto-accept is on.', 'Tap a free table to start an order for it.'],
  dashboard: ['Critical means it runs out before a supplier can deliver.', 'Use “Auto-order” to draft orders for everything that is short.'],
  inventory: ['Count and Waste keep the system honest – do a full count weekly.', '“More columns” shows daily use, targets and incoming stock.'],
  count: ['Count on your phone: big buttons, or scan the barcode on the shelf label.', 'If the Wi-Fi drops, keep counting – it is saved on the phone and sent later.'],
  suppliers: ['Only trusted suppliers can receive orders.', 'A yellow warning means the order may spoil before you use it, or outlast Ramadan.'],
  invoices: ['Every invoice is checked against what you ordered and received.', 'Add your TRN and your suppliers’ TRNs to be ready for e-invoicing.'],
  transfers: ['Send surplus to the branch that is short before buying more.', 'Each branch signs its own side of every transfer.'],
  prices: ['Prices update live; red means the cost went up.', 'Food cost uses the best price from a trusted supplier.'],
  profit: ['Enter your real commission rates under Channel costs.', 'Red cells are dishes that lose money on that app – raise the app price or remove the dish there.'],
  ramadan: ['Set Ramadan mode to Automatic and it switches on with the calendar.', 'Prepare the “before sunset” list by the time shown.'],
  setup: ['Everything about your restaurant can be changed here at any time.'],
  wizard: ['Every step saves straight away – you can stop and come back later.', 'Import your menu from a spreadsheet instead of typing it.'],
};

const tipsHidden = () => { try { return JSON.parse(localStorage.getItem('muratab.tips.hidden') || '{}'); } catch { return {}; } };
function hideTip(view) {
  const h = tipsHidden();
  h[view] = true;
  try { localStorage.setItem('muratab.tips.hidden', JSON.stringify(h)); } catch {}
}

/** One-line tip shown at the top of a page until dismissed. */
function tipBanner(view) {
  const tips = HELP[view];
  if (!tips || tipsHidden()[view] || tipsHidden().all) return '';
  return `<div class="tip" role="note"><span class="tip-icon" aria-hidden="true">?</span><span>${esc(t(tips[0]))}</span>
    <button type="button" class="btn sm" data-tip-more>${t('More tips')}</button><button type="button" class="tip-x" data-tip-close="${view}" aria-label="${t('Hide tip')}">✕</button></div>`;
}

function bindTip(root) {
  root.querySelector('[data-tip-close]')?.addEventListener('click', (e) => { hideTip(e.currentTarget.dataset.tipClose); e.currentTarget.closest('.tip').remove(); });
  root.querySelector('[data-tip-more]')?.addEventListener('click', openHelp);
}

async function openHelp() {
  const view = state.view;
  const sup = state.support || (state.support = await api('GET', '/api/support').catch(() => ({})));
  const msg = t('Hello Muratab support, I need help with the {screen} screen at {name} ({branch}).', { screen: t(VIEW_NAMES[view] || view), name: state.meta.chainName, branch: branchName(state.branchId) });
  const wa = sup.whatsapp ? `https://wa.me/${sup.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(msg)}` : '';
  modal(`<h2>${t('Help')} · ${t(VIEW_NAMES[view] || view)}</h2>
    <ul class="help-tips">${(HELP[view] || HELP.home).map((x) => `<li>${esc(t(x))}</li>`).join('')}</ul>
    <div class="support card">
      <div><strong>${t('Talk to a person')}</strong><span class="sub muted">${esc(sup.hours || t('We usually reply within minutes'))}</span></div>
      ${wa ? `<a class="btn whatsapp" href="${esc(wa)}" target="_blank" rel="noopener">${t('Chat on WhatsApp')}</a><span class="sub mono">${esc(sup.whatsapp)}</span>`
        : `<span class="sub muted">${t('The support WhatsApp number isn’t set yet (SUPPORT_WHATSAPP on the server, or in build settings).')}</span>`}
    </div>
    <label class="check"><input type="checkbox" id="tipsAll" ${tipsHidden().all ? '' : 'checked'}> ${t('Show a tip at the top of each page')}</label>
    <div class="foot"><button class="btn primary">${t('Done')}</button></div>`, async () => {}, { wide: false });
  $('#tipsAll').addEventListener('change', (e) => {
    try { localStorage.setItem('muratab.tips.hidden', JSON.stringify(e.target.checked ? {} : { all: true })); } catch {}
    render();
  });
}

const VIEW_NAMES = { home: 'Home', orders: 'Orders', dashboard: 'Stock', inventory: 'Inventory', count: 'Stock count', suppliers: 'Suppliers', invoices: 'Invoices', transfers: 'Transfers', prices: 'Live prices', profit: 'Profit', ramadan: 'Ramadan', setup: 'Setup', wizard: 'Setup' };
