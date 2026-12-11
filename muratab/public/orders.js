'use strict';
/* Orders: take orders (dine-in by table, takeaway), run the kitchen board, and manage delivery apps. */

state.ordersTab ||= 'new';
state.pos = { channel: 'dine_in', tableId: '', cart: {}, customer: '', phone: '', notes: '' };

const ORDER_TABS = [['new', 'New order'], ['kitchen', 'Kitchen board'], ['tables', 'Tables'], ['history', 'Order history'], ['apps', 'Delivery apps']];
const KITCHEN_COLUMNS = [['received', 'New from apps'], ['accepted', 'Accepted'], ['preparing', 'Preparing'], ['ready', 'Ready']];
const minutesAgo = (iso) => Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
const tableLabel = (id) => state.branches.find((b) => b.id === state.branchId)?.tables?.find((x) => x.id === id)?.label || '';

/** Table or customer for the history list, with the phone when there is one. */
function historyWho(o) {
  const tb = o.tableId && state.branches.flatMap((b) => b.tables || []).find((x) => x.id === o.tableId);
  if (tb) return `${t('Table')} ${esc(tb.label)}`;
  if (o.customer?.name || o.customer?.phone) return `${esc(o.customer.name || '')}${o.customer.phone ? `<span class="sub muted mono">${esc(o.customer.phone)}</span>` : ''}`;
  return `<span class="muted">${o.covers ? t('Walk-in orders ({n})', { n: o.covers }) : channelName(o.channel || 'dine_in')}</span>`;
}

/** Everything about one order, for checking it. */
function orderDetails(o) {
  const tb = o.tableId && state.branches.flatMap((b) => b.tables || []).find((x) => x.id === o.tableId);
  modal(`<h2>${t('Order')} #${o.number} ${chip(o.status || 'completed')}</h2>
    <div class="form-grid detail-grid">
      <div><span class="edit-head">${t('Customer')}</span><div>${esc(o.customer?.name || '—')}</div>${o.customer?.phone ? `<span class="sub mono">${esc(o.customer.phone)}</span>` : ''}</div>
      <div><span class="edit-head">${t('Channel')}</span><div>${channelName(o.channel || 'dine_in')}</div>${o.external?.code ? `<span class="sub mono">${esc(o.external.code)}</span>` : ''}</div>
      <div><span class="edit-head">${t('Location')}</span><div>${esc(branchName(o.branchId))}</div>${tb ? `<span class="sub">${t('Table')} ${esc(tb.label)}</span>` : ''}</div>
      <div><span class="edit-head">${t('Placed')}</span><div>${when(o.at)}</div></div>
    </div>
    <div class="table-wrap"><table><thead><tr><th>${t('Item')}</th><th class="num">${t('Qty')}</th><th class="num">${t('Unit price')}</th><th class="num">${t('Amount')}</th></tr></thead>
      <tbody>${o.items.map((it) => `<tr><td>${esc(it.name || it.menuItemId)}${it.notes ? `<span class="sub muted">${esc(it.notes)}</span>` : ''}</td><td class="num">${num(it.qty, 0)}</td><td class="num">${price(it.unitPrice)}</td><td class="num">${price(it.qty * (it.unitPrice ?? 0))}</td></tr>`).join('')}
      <tr><td colspan="3" class="num"><b>${t('Total')}</b></td><td class="num"><b>${price(o.total)}</b></td></tr></tbody></table></div>
    ${o.notes ? `<p class="note-box">${esc(o.notes)}</p>` : ''}
    ${o.rejectReason ? `<p class="up">${t('Reason')}: ${esc(t(o.rejectReason))}</p>` : ''}
    ${o.history?.length ? `<div class="edit-head">${t('What happened')}</div><ol class="timeline">${o.history.map((h) => `<li><b>${t(STATUS_LABEL[h.status] || h.status)}</b> <span class="muted">${when(h.at)}</span>${h.reason ? ` · ${esc(t(h.reason))}` : ''}</li>`).join('')}</ol>` : ''}
    <div class="foot">${o.customer?.name || o.customer?.phone ? `<button type="button" class="btn" id="moreFromCustomer">${t('All orders from this customer')}</button>` : ''}<button class="btn primary" value="cancel" formnovalidate>${t('Close')}</button></div>`, async () => {}, { wide: true });
  $('#moreFromCustomer')?.addEventListener('click', () => {
    state.historyFilter = { ...(state.historyFilter || {}), q: o.customer.phone || o.customer.name, all: true, channel: '', status: '' };
    $('#modal').close();
    render();
  });
}

function orderWho(o) {
  if (o.tableId) return `${t('Table')} ${esc(tableLabel(o.tableId) || '?')}`;
  if (o.customer?.name) return esc(o.customer.name);
  return channelName(o.channel || 'dine_in');
}

const ACTIONS = {
  received: [['accept', 'Accept', 'primary'], ['reject', 'Reject', 'danger']],
  accepted: [['start', 'Start cooking', 'primary'], ['cancel', 'Cancel', 'danger']],
  preparing: [['ready', 'Mark ready', 'primary']],
  ready: [['complete', 'Served / picked up', 'primary']],
};

function orderCard(o) {
  const age = minutesAgo(o.at);
  const late = o.status !== 'ready' && age > (o.prepMinutes || 20);
  return `<article class="ticket ${late ? 'late' : ''}" data-order="${o.id}">
    <header><strong>#${o.number}</strong><span class="ch ch-${esc(o.channel)}">${channelName(o.channel)}</span><span class="age ${late ? 'up' : 'muted'}">${t('{n} min', { n: age })}</span></header>
    <div class="who">${orderWho(o)}${o.external?.code ? ` <span class="muted mono">${esc(o.external.code)}</span>` : ''}${o.external?.simulated ? ` <span class="chip s-simulated">${t('Simulated')}</span>` : ''}</div>
    <ul>${o.items.map((i) => `<li><b>${i.qty}×</b> ${esc(i.name)}${i.notes ? `<span class="sub muted">${esc(i.notes)}</span>` : ''}</li>`).join('')}</ul>
    ${o.notes ? `<p class="note">${esc(o.notes)}</p>` : ''}
    <footer><span class="num">${price(o.total)}</span><div class="actions">${(ACTIONS[o.status] || []).map(([a, l, cls]) => `<button type="button" class="btn sm ${cls}" data-act-order="${a}" data-id="${o.id}">${t(l)}</button>`).join('')}</div></footer>
  </article>`;
}

const orderPanels = {
  async new() {
    const [avail, tables] = await Promise.all([api('GET', `/api/branches/${state.branchId}/menu-availability`), api('GET', `/api/branches/${state.branchId}/tables`)]);
    const pos = state.pos;
    if (pos.tableId && !tables.some((x) => x.id === pos.tableId)) pos.tableId = '';
    const byId = Object.fromEntries(avail.map((a) => [a.menuItemId, a]));
    const groups = {};
    for (const m of state.menu) if (!m.channels || m.channels.includes(pos.channel)) (groups[m.category || t('Menu')] ||= []).push(m);
    const cart = Object.entries(pos.cart).filter(([id, q]) => q > 0 && byId[id]);
    const total = cart.reduce((s, [id, q]) => s + q * byId[id].price, 0);
    return `<section class="grid pos">
      <div class="card"><div class="card-head">
        <div class="seg">${[['dine_in', 'Dine-in'], ['takeaway', 'Takeaway']].map(([c, l]) => `<button type="button" data-pos-ch="${c}" class="${pos.channel === c ? 'on' : ''}">${t(l)}</button>`).join('')}</div>
        <span class="muted">${t('portions you can still make')}</span></div>
        <div class="card-body edit-rows">${Object.entries(groups).map(([cat, dishes]) => `<div class="edit-head">${esc(cat)}</div>
          <div class="menu-grid">${dishes.map((m) => { const a = byId[m.id] || { portions: 0 }; return `
            <button type="button" class="dish" data-add="${m.id}" ${a.portions <= (pos.cart[m.id] || 0) ? 'disabled' : ''}>
              <strong>${m.popular ? '★ ' : ''}${esc(m.name)}</strong><span class="price">${price(m.price)}</span>
              <span class="avail ${a.portions < 20 ? 'lowp' : ''}">${a.portions <= 0 ? t('Sold out') : t('{n} portions', { n: a.portions })}</span>
            </button>`; }).join('')}</div>`).join('') || `<div class="empty">${t('No dishes yet – add them in Setup.')}</div>`}
        </div></div>
      <div class="card cart"><div class="card-head"><h2>${t('Current order')}</h2></div>
        <div class="card-body edit-rows">
          ${pos.channel === 'dine_in' ? `<label>${t('Table')}<select id="posTable"><option value="">${t('No table (bar / counter)')}</option>${tables.map((x) => `<option value="${x.id}" ${x.id === pos.tableId ? 'selected' : ''}>${esc(x.label)} · ${t('{n} seats', { n: x.seats })} · ${esc(x.area)}${x.occupied ? ` · ${t('in use')}` : ''}</option>`).join('')}</select></label>`
          : `<div class="row"><label>${t('Customer name')}<input id="posCustomer" value="${esc(pos.customer)}"></label><label>${t('Phone')}<input id="posPhone" type="tel" value="${esc(pos.phone)}"></label></div>`}
          ${cart.map(([id, q]) => `<div class="cart-line"><span>${esc(byId[id].name)}</span>
            <span class="qty"><button type="button" data-dec="${id}" aria-label="${t('Remove one')}">−</button><b>${q}</b><button type="button" data-add="${id}" aria-label="${t('Add one')}" ${q >= byId[id].portions ? 'disabled' : ''}>+</button></span></div>`).join('') || `<div class="empty">${t('Tap a dish to add it.')}</div>`}
          <label>${t('Kitchen note')}<input id="posNotes" value="${esc(pos.notes)}" placeholder="${t('e.g. no onions, allergy…')}"></label>
          <div class="cart-total"><strong>${t('Total')}</strong><strong>${price(total)}</strong></div>
          <div class="actions"><button type="button" class="btn primary" id="placeOrder" ${cart.length ? '' : 'disabled'}>${t('Send to kitchen')}</button><button type="button" class="btn" id="clearCart" ${cart.length ? '' : 'disabled'}>${t('Clear')}</button></div>
        </div></div>
    </section>`;
  },

  async kitchen() {
    const orders = await api('GET', `/api/orders?branchId=${state.branchId}&status=active&limit=200`);
    return `<p class="muted">${t('Orders from every channel in one place. Accepting an order takes its ingredients out of stock; delivery apps are told about every change.')}</p>
    <section class="board">${KITCHEN_COLUMNS.map(([s, l]) => {
      const list = orders.filter((o) => o.status === s).reverse();
      return `<div class="col col-${s}"><h3>${t(l)} <span class="count">${list.length}</span></h3>${list.map(orderCard).join('') || `<div class="empty">${t('Nothing here')}</div>`}</div>`;
    }).join('')}</section>`;
  },

  async tables() {
    const tables = await api('GET', `/api/branches/${state.branchId}/tables`);
    const areas = {};
    for (const x of tables) (areas[x.area] ||= []).push(x);
    return `<p class="muted">${t('{free} of {n} tables free. Tap a free table to start an order for it.', { free: tables.filter((x) => !x.occupied).length, n: tables.length })}</p>
    ${Object.entries(areas).map(([area, list]) => `<h3>${esc(area)}</h3><div class="tables-grid">${list.map((x) => `
      <button type="button" class="table-tile ${x.occupied ? 'busy' : ''}" data-table="${x.id}">
        <strong>${esc(x.label)}</strong><span>${t('{n} seats', { n: x.seats })}</span>
        <span class="state">${x.occupied ? `${price(x.openTotal)} · ${t('{n} min', { n: minutesAgo(x.since) })}` : t('Free')}</span>
      </button>`).join('')}</div>`).join('') || `<div class="card empty">${t('No tables yet.')} ${editLink(2, 'Add tables')}</div>`}`;
  },

  async history() {
    const f = (state.historyFilter ||= { q: '', channel: '', status: '', all: false });
    const params = new URLSearchParams({ limit: f.q ? '300' : '60' });
    if (!f.all) params.set('branchId', state.branchId);
    for (const k of ['q', 'channel', 'status']) if (f[k]) params.set(k, f[k]);
    const orders = await api('GET', `/api/orders?${params}`);
    state.historyOrders = orders;
    // when the results are one person's orders, show their summary
    const people = new Set(orders.map((o) => (o.customer?.phone || o.customer?.name || '').replace(/\D/g, '') || o.customer?.name).filter(Boolean));
    const person = f.q && orders.length && people.size === 1 && orders.every((o) => o.customer) ? orders[0].customer : null;
    let summary = '';
    if (person) {
      const done = orders.filter((o) => !['rejected', 'cancelled'].includes(o.status));
      const fav = {};
      for (const o of done) for (const i of o.items) fav[i.name || i.menuItemId] = (fav[i.name || i.menuItemId] || 0) + i.qty;
      const top = Object.entries(fav).sort((a, b) => b[1] - a[1])[0];
      const chans = [...new Set(orders.map((o) => channelName(o.channel)))];
      summary = `<div class="card person"><div class="person-id"><span class="avatar" aria-hidden="true">${esc(person.name.trim().charAt(0).toUpperCase() || '?')}</span>
        <div><strong>${esc(person.name)}</strong>${person.phone ? `<span class="sub muted mono">${esc(person.phone)}</span>` : ''}</div></div>
        <div class="stats"><div>${t('Orders')}<b>${num(orders.length, 0)}</b></div><div>${t('Spent')}<b>${money(done.reduce((s, o) => s + o.total, 0))}</b></div>
        <div>${t('Last order')}<b>${when(orders[0].at)}</b></div><div>${t('Usually orders')}<b>${top ? esc(top[0]) : '—'}</b></div></div>
        <span class="sub muted">${t('Orders through')} ${esc(chans.join(', '))}</span></div>`;
    }
    const sel = (name, options) => `<select data-hf="${name}" aria-label="${t(name === 'channel' ? 'Channel' : 'Status')}">${options.map(([v, l]) => `<option value="${v}" ${f[name] === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    return `<div class="card history-tools">
        <input type="search" id="historySearch" value="${esc(f.q)}" placeholder="${t('Search by customer, phone, order number or table')}" aria-label="${t('Search orders')}" autocomplete="off">
        ${sel('channel', [['', t('All channels')], ...ORDER_CHANNELS.map(([c, l]) => [c, t(l)])])}
        ${sel('status', [['', t('Any status')], ...['completed', 'received', 'accepted', 'preparing', 'ready', 'rejected', 'cancelled'].map((x) => [x, t(STATUS_LABEL[x])])])}
        <label class="check"><input type="checkbox" data-hf="all" ${f.all ? 'checked' : ''}> ${t('All locations')}</label>
      </div>
      ${summary}
      <p class="muted small">${f.q || f.channel || f.status ? t('{n} orders found', { n: orders.length }) : t('Latest {n} orders – search to look further back', { n: orders.length })}</p>
      <div class="card"><div class="table-wrap"><table class="clickable">
      <thead><tr><th>#</th><th>${t('Time')}</th>${f.all ? `<th>${t('Location')}</th>` : ''}<th>${t('Channel')}</th><th>${t('Table / customer')}</th><th>${t('Items')}</th><th class="num">${t('Total')}</th><th>${t('Status')}</th></tr></thead>
      <tbody>${orders.map((o, i) => `<tr data-hist="${i}" tabindex="0"><td class="mono">${o.number ?? '—'}</td><td>${when(o.at)}</td>${f.all ? `<td>${esc(branchName(o.branchId))}</td>` : ''}<td>${channelName(o.channel || 'dine_in')}</td>
        <td>${historyWho(o)}</td>
        <td>${esc(o.items.map((it) => `${it.qty}× ${it.name || state.menu.find((m) => m.id === it.menuItemId)?.name || it.menuItemId}`).join(', '))}</td>
        <td class="num">${price(o.total)}</td><td>${chip(o.status || 'completed')}${o.rejectReason ? `<span class="sub muted">${esc(t(o.rejectReason))}</span>` : ''}</td></tr>`).join('')
        || `<tr><td colspan="8" class="empty">${t('No orders match. Try part of the name, or the last digits of the phone number.')}</td></tr>`}</tbody>
    </table></div></div>`;
  },

  async apps() {
    const [{ list, config }, log] = await Promise.all([api('GET', '/api/channels'), api('GET', '/api/integrations/log')]);
    state.integrationLog = log;
    const ext = list.filter((c) => c.kind !== 'internal');
    return `<div class="callout">${LOCAL
      ? t('This prototype simulates the delivery apps: “Simulate order” creates a realistic platform order and sends it through the same webhook code a real platform would call. Status updates back to the app are recorded below instead of being sent.')
      : t('Platforms send orders to the webhook shown in Setup → Ordering channels. Status updates are sent for real when the platform’s API URL and token are set on the server (for example TALABAT_API_URL and TALABAT_API_TOKEN); otherwise they are recorded below as simulated.')}</div>
    <div class="channel-grid">${ext.map((c) => {
      const cfg = config[c.id] || {};
      const store = cfg.storeIds?.[state.branchId];
      return `<div class="card channel-card"><div class="card-head"><h3>${esc(channelName(c.id))}</h3>${chip(cfg.enabled ? 'ok' : 'idle', cfg.enabled ? 'On' : 'Off')}</div>
        <div class="card-body edit-rows"><span class="sub muted">${esc(c.platform)}</span>
          <span>${store ? `${t('Store ID')}: <span class="mono">${esc(store)}</span>` : `<span class="muted">${t('No store ID for {b}', { b: esc(branchName(state.branchId)) })}</span>`}</span>
          <span class="sub muted">${cfg.autoAccept ? t('Accepts orders automatically') : t('Orders wait for you to accept')}</span>
          <div class="actions">
            <button type="button" class="btn sm primary" data-sim="${c.id}" ${cfg.enabled && store ? '' : 'disabled'}>${t('Simulate order')}</button>
            <button type="button" class="btn sm" data-menu-sync="${c.id}" ${cfg.enabled ? '' : 'disabled'}>${t('Send menu')}</button>
            ${editLink(6, 'Settings')}
          </div></div></div>`;
    }).join('')}</div>
    <div class="card"><div class="card-head"><h2>${t('Activity with delivery apps')}</h2><span class="muted">${t('latest first')}</span></div>
      <div class="table-wrap"><table><thead><tr><th>${t('Time')}</th><th></th><th>${t('App')}</th><th>${t('Event')}</th><th>${t('Details')}</th><th>${t('Status')}</th><th></th></tr></thead>
      <tbody>${log.map((e, i) => `<tr><td>${when(e.at)}</td><td title="${t(e.direction === 'in' ? 'Received from the app' : 'Sent to the app')}">${e.direction === 'in' ? '↓' : '↑'}</td>
        <td>${channelName(e.channel)}</td><td>${esc(t(e.event || ''))}</td><td>${esc(e.summary || e.error || '')}</td><td>${chip(e.status)}</td>
        <td>${e.request ? `<button type="button" class="btn sm" data-payload="${i}">${t('View data')}</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="7" class="empty">${t('No activity yet.')}</td></tr>`}</tbody></table></div></div>`;
  },
};

views.orders = async () => {
  const tab = state.ordersTab;
  return `<div class="page-head"><div><h1>${t('Orders')} · ${esc(branchName(state.branchId))}</h1></div>
    <div class="seg">${ORDER_TABS.map(([k, l]) => `<button type="button" data-otab="${k}" class="${tab === k ? 'on' : ''}">${t(l)}</button>`).join('')}</div></div>
    ${await orderPanels[tab]()}`;
};

views.orders.bind = (root) => {
  const pos = state.pos;
  root.querySelectorAll('[data-otab]').forEach((b) => b.addEventListener('click', () => { state.ordersTab = b.dataset.otab; render(); }));
  const hs = $('#historySearch', root);
  if (hs) {
    hs.addEventListener('input', () => {
      state.historyFilter.q = hs.value;
      clearTimeout(hs._t);
      hs._t = setTimeout(async () => { await render(); const box = $('#historySearch'); box.focus(); box.setSelectionRange(box.value.length, box.value.length); }, 300);
    });
    root.querySelectorAll('[data-hf]').forEach((el) => el.addEventListener('change', () => { state.historyFilter[el.dataset.hf] = el.type === 'checkbox' ? el.checked : el.value; render(); }));
    root.querySelectorAll('[data-hist]').forEach((tr) => {
      const open = () => orderDetails(state.historyOrders[Number(tr.dataset.hist)]);
      tr.addEventListener('click', open);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    });
  }
  root.querySelectorAll('[data-edit-step]').forEach((b) => b.addEventListener('click', () => openWizard(Number(b.dataset.editStep))));
  const keepFields = () => {
    pos.tableId = $('#posTable')?.value ?? pos.tableId;
    pos.customer = $('#posCustomer')?.value ?? pos.customer;
    pos.phone = $('#posPhone')?.value ?? pos.phone;
    pos.notes = $('#posNotes')?.value ?? pos.notes;
  };
  root.querySelectorAll('[data-pos-ch]').forEach((b) => b.addEventListener('click', () => { keepFields(); pos.channel = b.dataset.posCh; render(); }));
  root.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => { keepFields(); pos.cart[b.dataset.add] = (pos.cart[b.dataset.add] || 0) + 1; render(); }));
  root.querySelectorAll('[data-dec]').forEach((b) => b.addEventListener('click', () => { keepFields(); pos.cart[b.dataset.dec] = Math.max(0, (pos.cart[b.dataset.dec] || 0) - 1); render(); }));
  $('#clearCart', root)?.addEventListener('click', () => { pos.cart = {}; pos.notes = ''; render(); });
  $('#placeOrder', root)?.addEventListener('click', () => act(async () => {
    keepFields();
    const items = Object.entries(pos.cart).filter(([, q]) => q > 0).map(([menuItemId, qty]) => ({ menuItemId, qty }));
    const o = await api('POST', `/api/branches/${state.branchId}/orders`, {
      items, channel: pos.channel, tableId: pos.channel === 'dine_in' ? pos.tableId || undefined : undefined,
      customer: pos.channel === 'takeaway' ? { name: pos.customer, phone: pos.phone } : undefined, notes: pos.notes,
    });
    Object.assign(pos, { cart: {}, notes: '', customer: '', phone: '', tableId: '' });
    toast(t('Order #{n} sent to the kitchen', { n: o.number }));
  }));
  root.querySelectorAll('[data-act-order]').forEach((b) => b.addEventListener('click', () => {
    const { actOrder: action, id } = b.dataset;
    if (action === 'reject' || action === 'cancel') {
      return modal(`<h2>${t(action === 'reject' ? 'Reject order' : 'Cancel order')}</h2>
        <label>${t('Reason (sent to the delivery app)')}<select name="reason">
          ${['ITEM_UNAVAILABLE', 'TOO_BUSY', 'CLOSED', 'ADDRESS_INCOMPLETE', 'OTHER'].map((r) => `<option value="${r}">${t(r)}</option>`).join('')}</select></label>
        ${modalFoot(action === 'reject' ? 'Reject order' : 'Cancel order')}`,
      (d) => api('POST', `/api/orders/${id}/${action}`, { reason: d.reason }).then(() => toast(t('Order updated'))));
    }
    act(() => api('POST', `/api/orders/${id}/${action}`), t('Order updated'));
  }));
  root.querySelectorAll('[data-table]').forEach((b) => b.addEventListener('click', () => {
    state.pos.channel = 'dine_in';
    state.pos.tableId = b.dataset.table;
    state.ordersTab = b.classList.contains('busy') ? 'kitchen' : 'new';
    render();
  }));
  root.querySelectorAll('[data-sim]').forEach((b) => b.addEventListener('click', () => act(async () => {
    const r = await api('POST', `/api/integrations/${b.dataset.sim}/simulate`, { branchId: state.branchId });
    toast(t('{app} order #{n} received – {status}', { app: channelName(b.dataset.sim), n: r.order.number, status: t(STATUS_LABEL[r.order.status]) }));
  })));
  root.querySelectorAll('[data-menu-sync]').forEach((b) => b.addEventListener('click', () => act(() => api('POST', `/api/integrations/${b.dataset.menuSync}/menu`), t('Menu sent'))));
  root.querySelectorAll('[data-payload]').forEach((b) => b.addEventListener('click', () => {
    const e = state.integrationLog[Number(b.dataset.payload)];
    modal(`<h2>${channelName(e.channel)} · ${esc(t(e.event))}</h2>
      ${e.request?.path ? `<div class="mono">${esc(e.request.method)} ${esc(e.request.path)}</div>` : ''}
      <pre class="payload mono">${esc(JSON.stringify(e.request?.body ?? e.request, null, 2))}</pre>
      ${e.response ? `<div class="edit-head">${t('Response')}</div><pre class="payload mono">${esc(JSON.stringify(e.response, null, 2))}</pre>` : ''}
      <div class="foot"><button class="btn" value="cancel" formnovalidate>${t('Close')}</button></div>`, async () => {}, { wide: true });
  }));
};

// Keep the kitchen board, tables and app activity fresh while they are on screen.
setInterval(() => {
  if (document.hidden || $('#modal').open || state.view !== 'orders' || !['kitchen', 'tables', 'apps'].includes(state.ordersTab)) return;
  render();
}, 5000);
