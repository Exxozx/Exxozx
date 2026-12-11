'use strict';
/* Home: a calm welcome – who you are, what needs you now, and your restaurant at a glance. */

function greeting() {
  const h = new Date().getHours();
  return t(h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening');
}

const editLink = (step, label = 'Edit') => `<button type="button" class="btn sm" data-edit-step="${step}">${t(label)}</button>`;

const TILE_ICONS = {
  locations: '<path d="M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  menu: '<path d="M7 3v8a2 2 0 0 0 2 2v8M11 3v8M15 3c-1.5 2-2 4-2 6s1 3 2 3v9"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  stock: '<path d="M3 7l9-4 9 4-9 4z"/><path d="M3 7v10l9 4 9-4V7"/>',
  kitchen: '<path d="M4 11h16v3a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6z"/><path d="M8 8c0-2 2-2 2-4M12 8c0-2 2-2 2-4"/>',
  channels: '<path d="M4 12h4l3-8 4 16 3-8h2"/>',
};
const tileIcon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TILE_ICONS[k]}</svg>`;

const prepTime = (iftarMin) => { const m = iftarMin - 60; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

function brandMarkHtml(p) {
  const name = p.restaurantName || 'M';
  return `<span class="brand-mark" aria-hidden="true">${p.logo ? `<img src="${esc(p.logo)}" alt="">` : `<span>${esc(name.trim().charAt(0).toUpperCase())}</span>`}</span>`;
}

/** At most five things that need a decision now, each with the button that deals with it. */
function attentionItems(s) {
  const items = [];
  const r = s.ramadan;
  if (r?.active) items.push({ dot: 'green', text: t('Ramadan: iftar at {i} – have the before-sunset prep ready by {p}', { i: digits(r.today.iftar), p: digits(r.today.iftar === '' ? '' : prepTime(r.today.iftarMin)) }), label: 'Open plan', go: { view: 'ramadan' } });
  else if (r?.daysUntil && r.daysUntil <= 30 && r.settings.mode !== 'off') items.push({ dot: 'green', text: t('Ramadan starts in {n} days – check stock for the iftar and suhoor peaks', { n: r.daysUntil }), label: 'Plan Ramadan', go: { view: 'ramadan' } });
  if (s.attention.ordersWaiting) items.push({ dot: 'blue', text: t('{n} delivery orders are waiting to be accepted', { n: s.attention.ordersWaiting }), label: 'Open kitchen', go: { view: 'orders', tab: 'kitchen' } });
  for (const l of s.locations) if (l.stock.short) items.push({ dot: 'red', text: t(l.stock.short === 1 ? '{loc}: 1 ingredient running low' : '{loc}: {n} ingredients running low', { loc: esc(l.name), n: l.stock.short }), label: 'Review', go: { view: 'dashboard', branch: l.id } });
  if (s.kitchenware.low.length) items.push({ dot: '', text: t('{n} kitchenware items are below their minimum', { n: s.kitchenware.low.length }), label: 'Update counts', step: 5 });
  if (s.attention.transfersWaiting) items.push({ dot: 'blue', text: t('{n} stock transfers between locations are open', { n: s.attention.transfersWaiting }), label: 'View', go: { view: 'transfers' } });
  if (!s.menu.dishes) items.push({ dot: '', text: t('Your menu is empty'), label: 'Add dishes', step: 4 });
  return items.slice(0, 5);
}

views.home = async () => {
  const [s, rs] = await Promise.all([api('GET', '/api/profile/summary'), api('GET', '/api/ramadan')]);
  s.ramadan = rs;
  state.profile = s.profile;
  state.homeAttention = attentionItems(s);
  const p = s.profile;
  const today = digits(new Date().toLocaleDateString(LOCALES[currentLang] || 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', numberingSystem: 'latn' }));
  const tables = s.locations.reduce((a, l) => a + l.tables, 0);
  const seats = s.locations.reduce((a, l) => a + l.seats, 0);
  const kwTotal = Object.values(s.kitchenware.byCategory).reduce((a, b) => a + b, 0);
  const channelsOn = s.channels.filter((c) => c.enabled);
  const top = s.bestSellers[0];
  const tile = (icon, label, value, note, attrs, small = false) => `<button type="button" class="tile" ${attrs}>
    <span class="tile-label">${tileIcon(icon)}${t(label)}</span><span class="tile-value" ${small ? 'style="font-size:19px"' : ''}>${value}</span><span class="tile-note">${note}</span></button>`;

  return `
  <section class="hero card ${p.cover ? 'has-cover' : ''}" ${p.cover ? `style="--cover:url('${esc(p.cover)}')"` : ''}>
    <div class="hero-id">${brandMarkHtml(p)}<div><span class="eyebrow">${esc(today)}</span>
      <div class="hero-sub"><strong>${esc(p.restaurantName)}</strong>${p.cuisine ? ` · ${esc(p.cuisine)}` : ''}</div></div></div>
    <h1>${greeting()}${p.managerName ? `${t(',')} ${esc(p.managerName.split(' ')[0])}` : ''}</h1>
    ${p.tagline ? `<p class="hero-sub">${esc(p.tagline)}</p>` : ''}
    <div class="hero-stats">
      <div><b>${s.today.orders}</b><span>${t('orders today')}</span></div>
      <div><b>${money(s.today.revenue)}</b><span>${t('sales today')}</span></div>
      <div><b>${s.today.active}</b><span>${t('in the kitchen')}</span></div>
    </div>
    <div class="actions">
      <button class="btn primary" data-go="orders" data-sub="new">${t('New order')}</button>
      <button class="btn" data-go="orders" data-sub="kitchen">${t('Kitchen board')}</button>
    </div>
  </section>

  <section>
    <div class="section-title"><h2>${t('Needs your attention')}</h2></div>
    <div class="card attention">${state.homeAttention.map((a, i) => `<div class="attention-item"><span class="dot ${a.dot}" aria-hidden="true"></span><p>${a.text}</p>
      <button type="button" class="btn sm" data-attn="${i}">${t(a.label)}</button></div>`).join('')
      || `<div class="all-good"><span class="tick ok" aria-hidden="true">✓</span>${t('All good – nothing needs you right now.')}</div>`}</div>
  </section>

  <section>
    <div class="section-title"><h2>${t('Your restaurant')}</h2><button type="button" class="btn sm" id="homeLook">${t('Look & feel')}</button></div>
    <div class="tiles">
      ${tile('locations', 'Locations', s.locations.length, t('{t} tables · {s} seats', { t: tables, s: seats }), 'data-edit-step="2"')}
      ${tile('menu', 'Menu', s.menu.dishes, s.menu.picks.length ? `★ ${esc(s.menu.picks.map((d) => d.name).slice(0, 2).join(', '))}` : t('{n} categories', { n: Object.keys(s.menu.categories).length }), 'data-edit-step="4"')}
      ${tile('star', 'Best seller', top ? esc(top.name) : '—', top ? t('{n} sold in 14 days', { n: num(top.qty, 0) }) : t('No orders yet'), 'data-go="orders" data-sub="history"', true)}
      ${tile('stock', 'Stock', s.stock.ingredients, s.stock.short ? `<span class="up">${t('{n} need restocking', { n: s.stock.short })}</span>` : t('All stocked'), 'data-go="dashboard"')}
      ${tile('kitchen', 'Kitchenware', num(kwTotal, 0), s.kitchenware.low.length ? `<span class="up">${t('{n} below minimum', { n: s.kitchenware.low.length })}</span>` : t('{n} types of item', { n: s.kitchenware.items }), 'data-edit-step="5"')}
      ${tile('channels', 'Ordering channels', channelsOn.length, esc(channelsOn.map((c) => channelName(c.id)).join(', ')) || t('None yet'), 'data-edit-step="6"')}
    </div>
  </section>`;
};

views.home.bind = (root) => {
  root.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.sub) state.ordersTab = b.dataset.sub;
    state.view = b.dataset.go;
    render();
  }));
  root.querySelectorAll('[data-edit-step]').forEach((b) => b.addEventListener('click', () => openWizard(Number(b.dataset.editStep))));
  root.querySelectorAll('[data-attn]').forEach((b) => b.addEventListener('click', () => {
    const a = state.homeAttention[Number(b.dataset.attn)];
    if (a.step) return openWizard(a.step);
    if (a.go.tab) state.ordersTab = a.go.tab;
    state.view = a.go.view;
    if (a.go.branch && a.go.branch !== state.branchId) return setBranch(a.go.branch);
    render();
  }));
  $('#homeLook', root)?.addEventListener('click', openLook);
};
