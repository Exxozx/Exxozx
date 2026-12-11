'use strict';
/*
 * Muratab web client – vanilla JS, no build step.
 * Talks to the HTTP server, or, in the standalone prototype build, straight to the
 * same back end running inside the page (window.MuratabLocal).
 */
const LOCAL = window.MuratabLocal || null;

const state = {
  view: 'dashboard',
  branchId: null,
  branches: [],
  ingredients: [],
  menu: [],
  meta: {},
  cart: {},
  invFilter: 'all',
  invSearch: '',
  prices: null,
  prevPrices: {},
  priceSearch: '',
  priceCat: 'all',
  setupTab: 'menu',
};

// ---------- helpers ----------
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n, d = 1) => (n == null ? '—' : digits(Number(n).toLocaleString('en-US', { maximumFractionDigits: d })));
const price = (n) => (n == null ? '—' : `${state.meta.currency || ''} ${digits(Number(n).toFixed(2))}`);
const money = (n) => `${state.meta.currency || ''} ${digits(Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 }))}`;
const when = (iso) => (iso ? digits(new Date(iso).toLocaleString(LOCALES[currentLang] || 'en-GB', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', numberingSystem: 'latn' })) : '—');
const LOCALES = { en: 'en-GB', ar: 'ar-AE', hi: 'hi-IN', ur: 'ur-PK', tl: 'fil-PH' };
const branchName = (id) => (id === 'HQ' ? 'HQ' : state.branches.find((b) => b.id === id)?.name || id);
const ingName = (id) => state.ingredients.find((i) => i.id === id)?.name || id;
const ingUnit = (id) => t(state.ingredients.find((i) => i.id === id)?.unit || '');
const STATUS_LABEL = { out: 'Out of stock', critical: 'Critical', low: 'Low', ok: 'Healthy', excess: 'Excess', idle: 'No usage',
  requested: 'Requested', in_transit: 'In transit', received: 'Received', rejected: 'Rejected', cancelled: 'Cancelled', draft: 'Draft', sent: 'Sent',
  accepted: 'Accepted', preparing: 'Preparing', ready: 'Ready', completed: 'Completed', simulated: 'Simulated', pending: 'Sending', error: 'Failed' };
const chip = (s, label) => `<span class="chip s-${esc(s)}">${esc(t(label || STATUS_LABEL[s] || s))}</span>`;
const linesText = (lines) => lines.map((l) => `${num(l.qty, 2)} ${ingUnit(l.ingredientId)} ${ingName(l.ingredientId)}`).join(', ');

async function api(method, path, body) {
  let status;
  let data;
  if (LOCAL) {
    ({ status, data } = await LOCAL.request(method, path, body));
  } else {
    const res = await fetch(path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    status = res.status;
    data = await res.json().catch(() => ({}));
  }
  if (status >= 400) {
    let msg = data.error || `Request failed (${status})`;
    if (data.shortages) msg += ': ' + data.shortages.map((s) => `${ingName(s.ingredientId)} needs ${num(s.needed, 2)}, has ${num(s.available, 2)}`).join('; ');
    throw new Error(msg);
  }
  return data;
}

let toastTimer;
function toast(msg, isError = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.className = `toast show${isError ? ' error' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = 'toast'), isError ? 5000 : 2600);
}

/** Run an action, toast the result, re-render. */
async function act(fn, okMsg) {
  try {
    await fn();
    if (okMsg) toast(okMsg);
  } catch (e) {
    toast(e.message, true);
  }
  render();
}

/**
 * Open a form dialog. `onSubmit(data, form)` may throw to keep the dialog open.
 * Row editors: an element with [data-rows="name"] holds rows; a button with
 * [data-add-row="name"] appends ROW_TEMPLATES[name](); [data-del-row] removes its row.
 */
const ROW_TEMPLATES = {};
function modal(html, onSubmit, { wide = false } = {}) {
  const dlg = $('#modal');
  const form = $('#modalForm');
  dlg.classList.toggle('wide', wide);
  form.innerHTML = html;
  form.onclick = (ev) => {
    const add = ev.target.closest('[data-add-row]');
    const del = ev.target.closest('[data-del-row]');
    if (add) {
      ev.preventDefault();
      form.querySelector(`[data-rows="${add.dataset.addRow}"]`).insertAdjacentHTML('beforeend', ROW_TEMPLATES[add.dataset.addRow]());
    } else if (del) {
      ev.preventDefault();
      del.closest('.edit-row').remove();
    }
  };
  form.onsubmit = async (ev) => {
    if (ev.submitter?.value === 'cancel') return;
    ev.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    try {
      await onSubmit(data, form);
      dlg.close();
      render();
    } catch (e) {
      toast(e.message, true);
    }
  };
  dlg.showModal();
}

/** Read every .edit-row inside [data-rows=name] as an object of its named fields. */
const readRows = (form, name) =>
  [...form.querySelectorAll(`[data-rows="${name}"] .edit-row`)].map((row) =>
    Object.fromEntries([...row.querySelectorAll('[data-f]')].map((el) => [el.dataset.f, el.type === 'number' ? (el.value === '' ? '' : Number(el.value)) : el.value]))
  );

function confirmDialog(title, body, okLabel, onOk) {
  modal(`<h2>${esc(title)}</h2><p style="margin:0">${body}</p>
    <div class="foot"><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary">${esc(okLabel)}</button></div>`, onOk);
}

const modalFoot = (label) => `<div class="foot"><button class="btn" value="cancel" formnovalidate>${t('Cancel')}</button><button class="btn primary">${t(label)}</button></div>`;

const otherBranchOptions = (selected) =>
  state.branches.filter((b) => b.id !== state.branchId).map((b) => `<option value="${b.id}" ${b.id === selected ? 'selected' : ''}>${esc(b.name)}</option>`).join('');
const ingredientOptions = (ids, selected) =>
  state.ingredients.filter((i) => !ids || ids.includes(i.id)).map((i) => `<option value="${i.id}" ${i.id === selected ? 'selected' : ''}>${esc(i.name)} (${t(i.unit)})</option>`).join('');

// ---------- views ----------
const views = {};

views.dashboard = async () => {
  const [ov, rows] = await Promise.all([api('GET', '/api/overview'), api('GET', `/api/branches/${state.branchId}/inventory`)]);
  const me = ov.branches.find((b) => b.id === state.branchId);
  const attention = rows.filter((r) => ['out', 'critical', 'low'].includes(r.status)).sort((a, b) => (a.daysOfCover ?? 0) - (b.daysOfCover ?? 0));
  const excess = rows.filter((r) => r.status === 'excess');
  const shortCount = me.counts.out + me.counts.critical;

  const suggestionAction = (s) => {
    if (s.fromBranchId === state.branchId)
      return `<button class="btn sm primary" data-sugg="send" data-s='${esc(JSON.stringify(s))}'>${t('Send now')}</button>`;
    if (s.toBranchId === state.branchId)
      return `<button class="btn sm primary" data-sugg="request" data-s='${esc(JSON.stringify(s))}'>${t('Request')}</button>`;
    return `<button class="btn sm" data-switch="${s.toBranchId}">${t('Act as {b}', { b: esc(branchName(s.toBranchId)) })}</button>`;
  };

  const seg = (c, n, total) => (n ? `<i style="width:${(n / total) * 100}%;background:${c}" title="${n}"></i>` : '');
  const branchCards = ov.branches.map((b) => {
    const total = Object.values(b.counts).reduce((a, c) => a + c, 0) || 1;
    return `<div class="card branch-card">
      <div style="display:flex;justify-content:space-between;align-items:start;gap:8px">
        <div><h3>${esc(b.name)}</h3><span class="muted" style="font-size:12px">${esc(b.location)}</span></div>
        ${b.id === state.branchId ? chip('ok', 'You') : `<button class="btn sm" data-switch="${b.id}">${t('Switch')}</button>`}
      </div>
      <div class="bar">${seg('var(--red)', b.counts.out + b.counts.critical, total)}${seg('var(--amber)', b.counts.low, total)}${seg('var(--green)', b.counts.ok, total)}${seg('var(--blue)', b.counts.excess, total)}${seg('var(--border)', b.counts.idle, total)}</div>
      <div class="legend"><span style="--c:var(--red)">${t('{n} critical', { n: b.counts.out + b.counts.critical })}</span><span style="--c:var(--amber)">${t('{n} low', { n: b.counts.low })}</span><span style="--c:var(--green)">${t('{n} ok', { n: b.counts.ok })}</span><span style="--c:var(--blue)">${t('{n} excess', { n: b.counts.excess })}</span></div>
      <div class="stats"><div>${t('Stock value')}<b>${money(b.stockValue)}</b></div><div>${t('Sales 24h')}<b>${money(b.revenue24h)}</b></div><div>${t('Open POs')}<b>${b.openPurchaseOrders}</b></div></div>
    </div>`;
  }).join('');

  return `
  <div class="page-head">
    <div><h1>${t('{b} overview', { b: esc(me.name) })}</h1><p>${esc(me.location)} · ${t('stock levels are forecast from the last 14 days of orders.')}</p></div>
    <button class="btn primary" id="autoPo" ${attention.length ? '' : 'disabled'}>${t('Auto-order from trusted suppliers')}</button>
  </div>
  <section class="kpis">
    <div class="card kpi ${shortCount ? 'alert' : ''}"><div class="label">${t('Critical / out of stock')}</div><div class="value">${shortCount}</div><div class="sub">${t('runs out before a delivery')}</div></div>
    <div class="card kpi ${me.counts.low ? 'warn' : ''}"><div class="label">${t('Below reorder point')}</div><div class="value">${me.counts.low}</div><div class="sub">${t('order soon')}</div></div>
    <div class="card kpi"><div class="label">${t('Excess items')}</div><div class="value">${me.counts.excess}</div><div class="sub">${t('spoilage risk · can be transferred')}</div></div>
    <div class="card kpi"><div class="label">${t('Stock on hand')}</div><div class="value">${money(me.stockValue)}</div><div class="sub">${t('at best trusted price')}</div></div>
  </section>

  <section class="grid cols-2">
    <div class="card">
      <div class="card-head"><h2>${t('Needs attention')}</h2><span class="muted">${t('{n} items', { n: attention.length })}</span></div>
      <div class="list">${attention.length ? attention.map((r) => `
        <div class="list-item">
          <div><strong>${esc(r.name)}</strong> ${chip(r.status)}
            <span class="sub muted" style="display:block;font-size:12px">${t('{q} {u} on hand · {d} days cover · lead time {l} days', { q: num(r.qty, 2), u: t(r.unit), d: num(r.daysOfCover), l: r.leadTimeDays })}${r.incoming ? ` · ${t('{q} {u} inbound', { q: num(r.incoming, 2), u: t(r.unit) })}` : ''}</span></div>
          <div class="num">${r.recommendedOrderQty ? `<strong>+${num(r.recommendedOrderQty, 2)} ${t(r.unit)}</strong><span class="sub muted" style="display:block;font-size:12px">${esc(r.supplier?.name || '')}</span>` : `<span class="muted">${t('covered by inbound')}</span>`}</div>
        </div>`).join('') : `<div class="empty">${t('Everything is above its reorder point.')}</div>`}
      </div>
    </div>
    <div class="card">
      <div class="card-head"><h2>${t('Rebalance between branches')}</h2><span class="muted">${t('surplus → shortage')}</span></div>
      <div class="list">${ov.suggestions.length ? ov.suggestions.map((s) => `
        <div class="list-item">
          <div><span class="route">${esc(branchName(s.fromBranchId))}<span class="arrow">→</span>${esc(branchName(s.toBranchId))}</span>
            <span class="muted" style="display:block;font-size:12px">${num(s.qty, 2)} ${t(s.unit)} ${esc(s.name)} · ${t('avoids ~{v} of purchasing', { v: money(s.estimatedSavings) })}</span></div>
          ${suggestionAction(s)}
        </div>`).join('') : `<div class="empty">${t('No surplus matches a shortage right now.')}</div>`}
      </div>
    </div>
  </section>

  <section>
    <div class="page-head" style="margin-bottom:12px"><h2>${t('Branch network')}</h2>
      <span class="chip ${ov.ledger.valid ? 's-ok' : 's-critical'}">${t(ov.ledger.valid ? 'Ledger verified · {n} blocks' : 'Ledger INVALID · {n} blocks', { n: ov.ledger.blocks })}</span></div>
    <div class="grid cols-3">${branchCards}</div>
  </section>
  ${excess.length ? `<p class="muted">${t('Excess here:')} ${excess.map((r) => `${esc(r.name)} (${t('{q} {u} above target', { q: num(r.surplusQty, 2), u: t(r.unit) })})`).join(', ')}</p>` : ''}`;
};

views.dashboard.bind = (root) => {
  $('#autoPo', root)?.addEventListener('click', () =>
    act(async () => {
      const pos = await api('POST', `/api/branches/${state.branchId}/purchase-orders/auto`);
      if (!pos.length) throw new Error('Nothing to order – inbound stock already covers the shortfall');
      state.view = 'suppliers';
      toast(`Created ${pos.length} draft purchase order${pos.length > 1 ? 's' : ''}. Review and send them below.`);
    })
  );
  root.querySelectorAll('[data-sugg]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const s = JSON.parse(btn.dataset.s);
      const lines = [{ ingredientId: s.ingredientId, qty: s.qty }];
      if (btn.dataset.sugg === 'send')
        act(() => api('POST', '/api/transfers/dispatch', { branchId: state.branchId, toBranchId: s.toBranchId, lines, note: 'Rebalancing suggestion' }), t('Transfer dispatched and signed onto the ledger'));
      else
        act(() => api('POST', '/api/transfers/request', { branchId: state.branchId, fromBranchId: s.fromBranchId, lines, note: 'Rebalancing suggestion' }), t('Request signed onto the ledger'));
    })
  );
};

views.inventory = async () => {
  const rows = await api('GET', `/api/branches/${state.branchId}/inventory`);
  const branch = state.branches.find((b) => b.id === state.branchId);
  const f = state.invFilter;
  const q = state.invSearch.toLowerCase();
  const shown = rows.filter((r) =>
    (f === 'all' || (f === 'reorder' && ['out', 'critical', 'low'].includes(r.status)) || (f === 'excess' && r.status === 'excess')) &&
    (!q || r.name.toLowerCase().includes(q) || r.category.toLowerCase().includes(q))
  );
  const barColor = { out: 'var(--red)', critical: 'var(--red)', low: 'var(--amber)', ok: 'var(--green)', excess: 'var(--blue)', idle: 'var(--border)' };
  const totalValue = rows.reduce((s, r) => s + r.stockValue, 0);

  return `
  <div class="page-head">
    <div><h1>${t('Inventory')} · ${esc(branch.name)}</h1><p>${t('{n} ingredients · {v} on hand', { n: rows.length, v: money(totalValue) })}</p></div>
    <button class="btn" id="settingsBtn">${t('Thresholds')}</button>
  </div>
  <div class="card">
    <div class="card-head">
      <div class="seg">${[['all', 'All'], ['reorder', 'Needs reorder'], ['excess', 'Excess']].map(([k, l]) => `<button data-filter="${k}" class="${f === k ? 'on' : ''}">${t(l)}</button>`).join('')}</div>
      <div class="actions"><input id="invSearch" type="search" placeholder="${t('Search ingredient or category')}" value="${esc(state.invSearch)}" />
        <button type="button" class="btn sm" id="invDetails" aria-pressed="${Boolean(state.invDetails)}">${t(state.invDetails ? 'Fewer columns' : 'More columns')}</button></div>
    </div>
    <div class="table-wrap ${state.invDetails ? 'show-details' : ''}"><table>
      <thead><tr><th>${t('Ingredient')}</th><th>${t('Status')}</th><th class="num">${t('On hand')}</th><th class="num detail">${t('Daily use')}</th><th>${t('Days of cover')}</th>
        <th class="num detail">${t('Reorder / target')}</th><th class="num detail">${t('Inbound')}</th><th class="num">${t('Order')}</th><th class="num detail">${t('Surplus')}</th><th></th></tr></thead>
      <tbody>${shown.map((r) => `
        <tr>
          <td><strong>${esc(r.name)}</strong><span class="sub">${esc(r.category)}</span></td>
          <td>${chip(r.status)}</td>
          <td class="num">${num(r.qty, 2)} ${t(r.unit)}</td>
          <td class="num detail">${num(r.avgDailyUsage, 2)}</td>
          <td><span class="cover-bar"><i style="width:${Math.min(100, ((r.daysOfCover ?? 0) / 14) * 100)}%;background:${barColor[r.status]}"></i></span> ${num(r.daysOfCover)}d</td>
          <td class="num detail">${num(r.reorderPoint, 1)} / ${num(r.targetLevel, 1)}</td>
          <td class="num detail">${r.incoming ? num(r.incoming, 2) : '<span class="muted">—</span>'}</td>
          <td class="num">${r.recommendedOrderQty ? `<strong>${num(r.recommendedOrderQty, 2)}</strong>` : '<span class="muted">—</span>'}</td>
          <td class="num detail">${r.surplusQty ? num(r.surplusQty, 2) : '<span class="muted">—</span>'}</td>
          <td><div class="actions"><button class="btn sm" data-count="${r.ingredientId}">${t('Count')}</button><button class="btn sm" data-waste="${r.ingredientId}">${t('Waste')}</button></div></td>
        </tr>`).join('') || `<tr><td colspan="10" class="empty">${t('No ingredients match.')}</td></tr>`}
      </tbody>
    </table></div>
  </div>`;
};

views.inventory.bind = (root) => {
  $('#invDetails', root).addEventListener('click', () => { state.invDetails = !state.invDetails; render(); });
  root.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => { state.invFilter = b.dataset.filter; render(); }));
  const search = $('#invSearch', root);
  search.addEventListener('input', () => {
    state.invSearch = search.value;
    clearTimeout(search._t);
    search._t = setTimeout(async () => { await render(); const s = $('#invSearch'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }, 250);
  });
  root.querySelectorAll('[data-count]').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.count;
    modal(`<h2>Stock count · ${esc(ingName(id))}</h2>
      <label>Counted quantity (${ingUnit(id)})<input name="countedQty" type="number" step="any" min="0" required autofocus></label>
      <div class="foot"><button class="btn" value="cancel" formnovalidate>${t('Cancel')}</button><button class="btn primary">${t('Save count')}</button></div>`,
      (d) => api('POST', `/api/branches/${state.branchId}/inventory/adjust`, { ingredientId: id, countedQty: Number(d.countedQty), reason: 'stock count' }).then(() => toast(t('Count saved'))));
  }));
  root.querySelectorAll('[data-waste]').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.waste;
    modal(`<h2>Record waste · ${esc(ingName(id))}</h2>
      <label>Quantity wasted (${ingUnit(id)})<input name="qty" type="number" step="any" min="0" required autofocus></label>
      <label>${t('Reason')}<select name="reason"><option>${t('spoiled')}</option><option>${t('dropped / damaged')}</option><option>${t('expired')}</option><option>${t('other')}</option></select></label>
      <div class="foot"><button class="btn" value="cancel" formnovalidate>${t('Cancel')}</button><button class="btn primary">${t('Record')}</button></div>`,
      (d) => api('POST', `/api/branches/${state.branchId}/inventory/adjust`, { ingredientId: id, delta: -Number(d.qty), reason: `waste: ${d.reason}` }).then(() => toast(t('Waste recorded'))));
  }));
  $('#settingsBtn', root).addEventListener('click', () => {
    const s = state.branches.find((b) => b.id === state.branchId).settings;
    modal(`<h2>${t('Stock thresholds')}</h2>
      <p class="muted" style="margin:0">${t("Applied on top of each supplier's lead time. Fresh items are capped by shelf life.")}</p>
      <div class="row"><label>${t('Safety days (reorder point)')}<input name="safetyDays" type="number" min="0" step="0.5" value="${s.safetyDays}"></label>
      <label>${t('Target days of cover')}<input name="targetDays" type="number" min="0" step="0.5" value="${s.targetDays}"></label></div>
      <label>${t('Excess above (days of cover)')}<input name="maxDays" type="number" min="0" step="0.5" value="${s.maxDays}"></label>
      <div class="foot"><button class="btn" value="cancel" formnovalidate>${t('Cancel')}</button><button class="btn primary">${t('Save')}</button></div>`,
      async (d) => {
        await api('PATCH', `/api/branches/${state.branchId}/settings`, d);
        state.branches = await api('GET', '/api/branches');
        toast(t('Thresholds updated'));
      });
  });
};

views.suppliers = async () => {
  const [suppliers, pos] = await Promise.all([api('GET', '/api/suppliers'), api('GET', `/api/purchase-orders?branchId=${state.branchId}`)]);
  state.suppliers = suppliers;
  const poActions = (p) => {
    if (p.status === 'draft') return `<button class="btn sm primary" data-po="send" data-id="${p.id}">${t('Send to supplier')}</button><button class="btn sm danger" data-po="cancel" data-id="${p.id}">${t('Cancel')}</button>`;
    if (p.status === 'sent') return `<button class="btn sm primary" data-po="receive" data-id="${p.id}">${t('Mark received')}</button><button class="btn sm danger" data-po="cancel" data-id="${p.id}">${t('Cancel')}</button>`;
    return '';
  };
  return `
  <div class="page-head">
    <div><h1>${t('Suppliers & purchasing')}</h1><p>${t('Only trusted suppliers can receive orders. The best supplier per item balances price and on-time delivery.')}</p></div>
    <div class="actions"><button class="btn" id="newPo">${t('New purchase order')}</button><button class="btn primary" id="autoPo">${t('Auto-order shortages')}</button></div>
  </div>
  <div class="card"><div class="card-head"><h2>${t('Purchase orders')} · ${esc(branchName(state.branchId))}</h2><span class="muted">${t('{n} total', { n: pos.length })}</span></div>
    <div class="table-wrap"><table><thead><tr><th>${t('Order')}</th><th>${t('Supplier')}</th><th>${t('Lines')}</th><th class="num">${t('Total')}</th><th>${t('Status')}</th><th>${t('Expected')}</th><th></th></tr></thead><tbody>
    ${pos.map((p) => `<tr>
      <td><span class="mono">${esc(p.id)}</span><span class="sub">${when(p.createdAt)}${p.auto ? ' · auto' : ''}</span></td>
      <td>${esc(p.supplierName)}${p.confirmation ? `<span class="sub mono">${esc(p.confirmation)}</span>` : ''}</td>
      <td>${esc(linesText(p.lines))}${p.lines.filter((l) => l.warnings).map((l) => l.warnings.map((w) => `<span class="sub warn-line">⚠ ${esc(ingName(l.ingredientId))}: ${esc(orderWarning(w))}</span>`).join('')).join('')}</td>
      <td class="num">${money(p.total)}</td>
      <td>${chip(p.status)}</td>
      <td>${p.status === 'received' ? `<span class="muted">received ${when(p.receivedAt)}</span>` : when(p.expectedAt)}</td>
      <td><div class="actions">${poActions(p)}</div></td></tr>`).join('') || `<tr><td colspan="7" class="empty">${t('No purchase orders yet. Use “Auto-order shortages” to draft them from the forecast.')}</td></tr>`}
    </tbody></table></div></div>
  <section class="grid cols-3">${suppliers.map((s) => `
    <div class="card branch-card">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:start">
        <div><h3>${esc(s.name)}</h3><span class="muted" style="font-size:12px">${esc(s.contact)}</span></div>
        ${chip(s.trusted ? 'trusted' : 'untrusted', s.trusted ? 'Trusted' : 'Not trusted')}
      </div>
      <div class="stats"><div>${t('Rating')}<b>${s.rating.toFixed(1)} / 5</b></div><div>${t('On time')}<b>${Math.round(s.onTimeRate * 100)}%</b></div><div>${t('Items')}<b>${s.catalog.length}</b></div></div>
      <div style="font-size:12px" class="muted">${s.catalog.map((c) => `${esc(ingName(c.ingredientId))} ${money(c.unitPrice)}/${ingUnit(c.ingredientId)} · ${t('{n} days', { n: c.leadTimeDays })}`).join('<br>')}</div>
      <button class="btn sm" data-trust="${s.id}" data-val="${!s.trusted}">${t(s.trusted ? 'Revoke trust' : 'Mark as trusted')}</button>
    </div>`).join('')}
  </section>`;
};

views.suppliers.bind = (root) => {
  $('#autoPo', root).addEventListener('click', () => act(async () => {
    const pos = await api('POST', `/api/branches/${state.branchId}/purchase-orders/auto`);
    if (!pos.length) throw new Error('Nothing to order – no shortages that are not already covered');
    toast(`Created ${pos.length} draft purchase order${pos.length > 1 ? 's' : ''}`);
  }));
  root.querySelectorAll('[data-po]').forEach((b) => b.addEventListener('click', () => {
    const labels = { send: 'Order sent to supplier', receive: 'Delivery received – stock added', cancel: 'Purchase order cancelled' };
    act(() => api('POST', `/api/purchase-orders/${b.dataset.id}/${b.dataset.po}`), labels[b.dataset.po]);
  }));
  root.querySelectorAll('[data-trust]').forEach((b) => b.addEventListener('click', () =>
    act(() => api('PATCH', `/api/suppliers/${b.dataset.trust}`, { trusted: b.dataset.val === 'true' }), 'Supplier updated')));
  $('#newPo', root).addEventListener('click', () => {
    const trusted = state.suppliers.filter((s) => s.trusted);
    const opts = (sid) => ingredientOptions(trusted.find((s) => s.id === sid).catalog.map((c) => c.ingredientId));
    modal(`<h2>${t('New purchase order')}</h2>
      <label>${t('Trusted supplier')}<select name="supplierId" id="poSupplier">${trusted.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
      <div class="row"><label>${t('Ingredient')}<select name="ingredientId" id="poIng">${opts(trusted[0].id)}</select></label>
      <label>${t('Quantity')}<input name="qty" type="number" min="0" step="any" required></label></div>
      <div class="foot"><button class="btn" value="cancel" formnovalidate>${t('Cancel')}</button><button class="btn primary">${t('Create draft')}</button></div>`,
      (d) => api('POST', '/api/purchase-orders', { branchId: state.branchId, supplierId: d.supplierId, lines: [{ ingredientId: d.ingredientId, qty: Number(d.qty) }] }).then(() => toast(t('Draft created'))));
    $('#poSupplier').addEventListener('change', (e) => ($('#poIng').innerHTML = opts(e.target.value)));
  });
};

views.transfers = async () => {
  const [transfers, blocks, verify] = await Promise.all([
    api('GET', `/api/transfers?branchId=${state.branchId}`),
    api('GET', '/api/ledger'),
    api('GET', '/api/ledger/verify'),
  ]);
  const me = state.branchId;
  const actions = (tr) => {
    const a = [];
    if (tr.status === 'requested' && tr.fromBranchId === me) a.push(`<button class="btn sm primary" data-tr="fulfil" data-id="${tr.id}">Approve &amp; send</button>`, `<button class="btn sm danger" data-tr="reject" data-id="${tr.id}">${t('Reject')}</button>`);
    if (tr.status === 'requested' && tr.toBranchId === me) a.push(`<button class="btn sm danger" data-tr="cancel" data-id="${tr.id}">${t('Cancel')}</button>`);
    if (tr.status === 'in_transit' && tr.toBranchId === me) a.push(`<button class="btn sm primary" data-tr="receive" data-id="${tr.id}">${t('Confirm receipt')}</button>`);
    return a.join('');
  };
  const txSummary = (tx) => {
    const p = tx.payload;
    if (tx.type === 'GENESIS' || tx.type === 'MEMBER_ADD') return t('Registered {names} as signing members', { names: p.members.map((m) => esc(m.name)).join(', ') });
    const tr = transfers.find((x) => x.id === p.transferId);
    const route = p.fromBranchId ? `${esc(branchName(p.fromBranchId))} → ${esc(branchName(p.toBranchId))}` : tr ? `${esc(branchName(tr.fromBranchId))} → ${esc(branchName(tr.toBranchId))}` : '';
    return `<span class="mono">${esc(p.transferId)}</span> ${route}${p.lines ? ` · ${esc(linesText(p.lines))}` : ''}${p.reason ? ` · “${esc(p.reason)}”` : ''}`;
  };
  return `
  <div class="page-head">
    <div><h1>${t('Branch transfers')}</h1><p>${t('Every movement of stock between branches is a signed block on the shared ledger. Each branch can only sign its own side.')}</p></div>
    <div class="actions"><button class="btn" id="reqBtn">${t('Request stock')}</button><button class="btn primary" id="sendBtn">${t('Send stock')}</button></div>
  </div>
  <div class="card"><div class="card-head"><h2>${t('Transfers involving {b}', { b: esc(branchName(me)) })}</h2><span class="muted">${transfers.length}</span></div>
    <div class="table-wrap"><table><thead><tr><th>${t('Transfer')}</th><th>${t('Route')}</th><th>${t('Items')}</th><th>${t('Status')}</th><th>${t('Last update')}</th><th></th></tr></thead><tbody>
    ${transfers.map((tr) => {
      const last = tr.history[tr.history.length - 1];
      return `<tr><td><span class="mono">${esc(tr.id)}</span>${tr.note ? `<span class="sub">${esc(tr.note)}</span>` : ''}</td>
        <td><span class="route">${esc(branchName(tr.fromBranchId))}<span class="arrow">→</span>${esc(branchName(tr.toBranchId))}</span></td>
        <td>${esc(linesText(tr.lines))}</td><td>${chip(tr.status)}</td>
        <td>${when(last.at)}<span class="sub">${t('block #{n} · signed by {b}', { n: last.block, b: esc(branchName(last.by)) })}</span></td>
        <td><div class="actions">${actions(tr)}</div></td></tr>`;
    }).join('') || `<tr><td colspan="6" class="empty">${t('No transfers yet.')}</td></tr>`}
    </tbody></table></div></div>

  <div class="card">
    <div class="card-head"><h2>${t('Shared ledger')}</h2><button class="btn sm" id="verifyBtn">${t('Re-verify chain')}</button></div>
    <div class="card-body" style="padding-bottom:0">
      <div class="verify ${verify.valid ? 'ok' : 'bad'}"><strong>${t(verify.valid ? '✓ Chain valid' : '✗ Chain invalid')}</strong>
        <span>${t('{n} blocks · every hash link and Ed25519 signature checked', { n: verify.blocks })}${verify.errors.length ? ' · ' + esc(verify.errors.join('; ')) : ''}</span></div>
    </div>
    <div class="chain">${blocks.map((b) => `
      <div class="block">
        <div class="block-index">#${b.index}</div>
        <div><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><strong>${esc(t(b.tx.type.replace('_', ' ').toLowerCase()))}</strong>
          <span class="muted">${t('signed by {b}', { b: esc(branchName(b.validator)) })} · ${when(b.timestamp)}</span></div>
          <div>${txSummary(b.tx)}</div>
          <div class="hashes mono"><span>hash ${esc(b.hash)}</span><span>prev ${esc(b.prevHash)}</span><span>sig ${esc(b.signature.slice(0, 44))}…</span></div>
        </div>
      </div>`).join('')}
    </div>
  </div>`;
};

views.transfers.bind = (root) => {
  const lineForm = (title, who, btn) => `<h2>${title}</h2>
    <label>${who}<select name="other" required>${otherBranchOptions()}</select></label>
    <div class="row"><label>${t('Ingredient')}<select name="ingredientId">${ingredientOptions()}</select></label>
    <label>${t('Quantity')}<input name="qty" type="number" min="0" step="any" required></label></div>
    <label>${t('Note')}<input name="note" placeholder="optional"></label>
    <div class="foot"><button class="btn" value="cancel" formnovalidate>${t('Cancel')}</button><button class="btn primary">${btn}</button></div>`;
  $('#sendBtn', root).addEventListener('click', () => modal(lineForm('Send stock to another branch', 'Destination branch', 'Sign &amp; dispatch'), (d) =>
    api('POST', '/api/transfers/dispatch', { branchId: state.branchId, toBranchId: d.other, lines: [{ ingredientId: d.ingredientId, qty: Number(d.qty) }], note: d.note }).then(() => toast(t('Dispatched – block added to ledger')))));
  $('#reqBtn', root).addEventListener('click', () => modal(lineForm('Request stock from another branch', 'Ask branch', 'Sign &amp; request'), (d) =>
    api('POST', '/api/transfers/request', { branchId: state.branchId, fromBranchId: d.other, lines: [{ ingredientId: d.ingredientId, qty: Number(d.qty) }], note: d.note }).then(() => toast(t('Request added to ledger')))));
  $('#verifyBtn', root).addEventListener('click', () => act(() => api('GET', '/api/ledger/verify').then((v) => { if (!v.valid) throw new Error(v.errors.join('; ')); }), t('Every block verified')));
  root.querySelectorAll('[data-tr]').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.id;
    const body = { branchId: state.branchId };
    if (b.dataset.tr === 'fulfil') return act(() => api('POST', '/api/transfers/dispatch', { ...body, transferId: id }), t('Request approved and dispatched'));
    if (b.dataset.tr === 'reject') return modal(`<h2>${t('Reject request')}</h2><label>${t('Reason')}<input name="reason" required autofocus></label>
      <div class="foot"><button class="btn" value="cancel" formnovalidate>${t('Cancel')}</button><button class="btn primary">${t('Reject')}</button></div>`,
      (d) => api('POST', `/api/transfers/${id}/reject`, { ...body, reason: d.reason }).then(() => toast(t('Request rejected'))));
    const msg = { receive: 'Receipt confirmed – stock added', cancel: 'Request cancelled' }[b.dataset.tr];
    act(() => api('POST', `/api/transfers/${id}/${b.dataset.tr}`, body), msg);
  }));
};

// ---------- live prices ----------
const dirOf = (pct) => (pct > 0.05 ? 'up' : pct < -0.05 ? 'down' : 'flat');
const pctText = (p) => `${p > 0.05 ? '▲' : p < -0.05 ? '▼' : '•'} ${digits(Math.abs(p).toFixed(1))}%`;
const shortName = (n) => { const w = n.split(' '); return w[0].length < 4 && w[1] ? `${w[0]} ${w[1]}` : w[0]; };
function spark(values, cls) {
  if (!values || values.length < 2) return '<span class="muted">—</span>';
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * 118 + 1).toFixed(1)},${(27 - ((v - min) / span) * 25).toFixed(1)}`).join(' ');
  return `<svg class="spark ${cls}" viewBox="0 0 120 28" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}"/></svg>`;
}

views.prices = async () => {
  if (!state.prices) state.prices = await api('GET', '/api/prices');
  const cats = [...new Set(state.ingredients.map((i) => i.category))];
  return `
  <div class="page-head">
    <div><h1>${t('Live prices')}</h1><p id="priceSub"></p></div>
    <div class="actions"><button class="btn" id="tickBtn">${t('Refresh now')}</button><button class="btn" id="feedToggle">${t('Pause feed')}</button></div>
  </div>
  <section class="kpis" id="priceKpis"></section>
  <div class="card">
    <div class="card-head">
      <div class="seg">${['all', ...cats].map((c) => `<button data-pcat="${esc(c)}" class="${state.priceCat === c ? 'on' : ''}">${c === 'all' ? t('All') : esc(c)}</button>`).join('')}</div>
      <input id="priceSearch" type="search" placeholder="${t('Search ingredient')}" value="${esc(state.priceSearch)}" />
    </div>
    <div class="table-wrap"><table>
      <thead><tr><th>${t('Ingredient')}</th><th class="num" title="Median of every supplier quote, trusted or not">${t('Market price')}</th><th>${t('Trend')}</th><th class="num">${t('Change')}</th><th>${t('Best trusted offer')}</th><th class="hide-sm">${t('All supplier quotes')}</th></tr></thead>
      <tbody id="priceRows"></tbody>
    </table></div>
  </div>
  <div class="card">
    <div class="card-head"><h2>${t('Menu cost at live prices')}</h2><span class="muted">${t('food cost = recipe × best trusted price')}</span></div>
    <div class="table-wrap"><table>
      <thead><tr><th>${t('Dish')}</th><th class="num">${t('Menu price')}</th><th class="num">${t('Food cost')}</th><th>${t('Food cost %')}</th><th class="num">${t('Margin per dish')}</th></tr></thead>
      <tbody id="menuCostRows"></tbody>
    </table></div>
  </div>`;
};

function paintPrices() {
  const snap = state.prices;
  const rowsEl = $('#priceRows');
  if (!snap || !rowsEl) return;
  const st = snap.status;
  const src = st.mode === 'http' ? `feed ${esc(st.url)}`
    : LOCAL ? t('simulated market (the server version can connect a real supplier feed)')
    : t('simulated market (connect a real feed with PRICE_FEED_URL)');
  $('#priceSub').innerHTML = `${t('Source:')} ${src} · ${st.running ? t('updates every {n}s', { n: st.intervalMs / 1000 }) : t('paused')} · ${t('last update')} ${snap.at ? digits(new Date(snap.at).toLocaleTimeString(LOCALES[currentLang] || 'en-GB', { numberingSystem: 'latn' })) : '—'}${st.error ? ` · <span class="up">${esc(st.error)}</span>` : ''}`;
  $('#feedToggle').textContent = t(st.running ? 'Pause feed' : 'Resume feed');

  const ings = snap.ingredients.filter((i) => i.marketPrice != null);
  const sorted = [...ings].sort((a, b) => b.changePct - a.changePct);
  const up = ings.filter((i) => dirOf(i.changePct) === 'up').length;
  const down = ings.filter((i) => dirOf(i.changePct) === 'down').length;
  const avgFc = snap.menu.length ? snap.menu.reduce((s, m) => s + (m.foodCostPct || 0), 0) / snap.menu.length : 0;
  const kpi = (label, value, sub, cls = '') => `<div class="card kpi"><div class="label">${t(label)}</div><div class="value ${cls}">${value}</div><div class="sub">${sub}</div></div>`;
  $('#priceKpis').innerHTML = sorted.length ? [
    kpi('Biggest increase', pctText(sorted[0].changePct), `${esc(sorted[0].name)} · ${t('last {n} min', { n: snap.windowMinutes })}`, dirOf(sorted[0].changePct)),
    kpi('Biggest drop', pctText(sorted.at(-1).changePct), `${esc(sorted.at(-1).name)} · ${t('last {n} min', { n: snap.windowMinutes })}`, dirOf(sorted.at(-1).changePct)),
    kpi('Rising / falling', `${up} / ${down}`, t('of {n} priced ingredients', { n: ings.length })),
    kpi('Avg. food cost', `${avgFc.toFixed(1)}%`, t('of menu price, at live prices'), avgFc > 35 ? 'up' : ''),
  ].join('') : '';

  const q = state.priceSearch.toLowerCase();
  const shown = snap.ingredients.filter((i) => (state.priceCat === 'all' || i.category === state.priceCat) && (!q || i.name.toLowerCase().includes(q)));
  rowsEl.innerHTML = shown.map((i) => {
    const prev = state.prevPrices[i.ingredientId];
    const flash = prev != null && i.marketPrice != null && prev !== i.marketPrice ? (i.marketPrice > prev ? 'flash-up' : 'flash-down') : '';
    const d = dirOf(i.changePct);
    return `<tr>
      <td><strong>${esc(i.name)}</strong><span class="sub">${esc(i.category)} · ${t('per {u}', { u: esc(t(i.unit)) })}</span></td>
      <td class="num ${flash}"><strong>${price(i.marketPrice)}</strong><span class="sub ${dirOf(i.tickPct)}">${i.marketPrice == null ? t('no supplier') : `${pctText(i.tickPct)} ${t('last tick')}`}</span></td>
      <td>${spark(i.history, d)}</td>
      <td class="num ${d}">${i.marketPrice == null ? '—' : pctText(i.changePct)}</td>
      <td>${i.bestTrusted ? `${price(i.bestTrusted.price)}<span class="sub">${esc(i.bestTrusted.supplierName)}</span>` : `<span class="muted">${t('no trusted supplier')}</span>`}</td>
      <td class="hide-sm"><div class="quotes">${i.quotes.map((x) => `<span class="quote ${x.trusted ? '' : 'untrusted'} ${i.bestTrusted?.supplierId === x.supplierId ? 'best' : ''}" title="List price ${price(x.basePrice)} · ${x.vsListPct > 0 ? '+' : ''}${x.vsListPct}% vs list${x.trusted ? '' : ' · not trusted'}">${esc(shortName(x.supplierName))} ${Number(x.price).toFixed(2)}</span>`).join('')}</div></td>
    </tr>`;
  }).join('') || `<tr><td colspan="6" class="empty">${t('No ingredients match.')}</td></tr>`;

  $('#menuCostRows').innerHTML = snap.menu.map((m) => {
    const pct = m.foodCostPct ?? 0;
    const color = pct > 40 ? 'var(--red)' : pct > 30 ? 'var(--amber)' : 'var(--green)';
    return `<tr><td><strong>${esc(m.name)}</strong></td><td class="num">${price(m.price)}</td><td class="num">${price(m.foodCost)}</td>
      <td><span class="meter"><i style="width:${Math.min(100, pct)}%;background:${color}"></i></span>${pct.toFixed(1)}%</td>
      <td class="num">${price(m.margin)}</td></tr>`;
  }).join('') || `<tr><td colspan="5" class="empty">${t('No dishes yet – add some in Setup.')}</td></tr>`;
}

views.prices.bind = (root) => {
  paintPrices();
  root.querySelectorAll('[data-pcat]').forEach((b) => b.addEventListener('click', () => {
    state.priceCat = b.dataset.pcat;
    root.querySelectorAll('[data-pcat]').forEach((x) => x.classList.toggle('on', x === b));
    paintPrices();
  }));
  $('#priceSearch', root).addEventListener('input', (e) => { state.priceSearch = e.target.value; paintPrices(); });
  $('#tickBtn', root).addEventListener('click', async () => {
    try { onPrices(await api('POST', '/api/prices/tick')); } catch (e) { toast(e.message, true); }
  });
  $('#feedToggle', root).addEventListener('click', async () => {
    try {
      const status = await api('POST', `/api/prices/${state.prices.status.running ? 'stop' : 'start'}`);
      state.prices.status = status;
      updateLivePill();
      paintPrices();
    } catch (e) { toast(e.message, true); }
  });
};

// ---------- setup (edit everything) ----------
const UNITS = ['pcs', 'kg', 'g', 'L', 'ml', 'dozen', 'case', 'bottle'];
const typeBtn = (attrs, label, cls = 'btn sm') => `<button type="button" class="${cls}" ${attrs}>${label}</button>`;

ROW_TEMPLATES.recipe = (r = {}) => `<div class="edit-row">
  <select data-f="ingredientId" aria-label="Ingredient">${ingredientOptions(null, r.ingredientId)}</select>
  <input data-f="qty" type="number" step="any" min="0" value="${r.qty ?? ''}" placeholder="qty per dish" aria-label="Quantity per dish" required>
  ${typeBtn('data-del-row title="Remove line"', t('✕'), 'btn danger')}</div>`;

ROW_TEMPLATES.catalog = (c = {}) => `<div class="edit-row cat">
  <select data-f="ingredientId" aria-label="Ingredient">${ingredientOptions(null, c.ingredientId)}</select>
  <input data-f="unitPrice" type="number" step="0.01" min="0" value="${c.basePrice ?? c.unitPrice ?? ''}" placeholder="price" aria-label="List price" required>
  <input data-f="leadTimeDays" type="number" step="1" min="0" value="${c.leadTimeDays ?? 1}" aria-label="Lead time days" required>
  <input data-f="minOrderQty" type="number" step="any" min="0" value="${c.minOrderQty ?? 0}" aria-label="Minimum order">
  ${typeBtn('data-del-row title="Remove item"', t('✕'), 'btn danger')}</div>`;

const ORDER_CHANNELS = [['dine_in', 'Dine-in'], ['takeaway', 'Takeaway'], ['talabat', 'Talabat'], ['deliveroo', 'Deliveroo'], ['careem', 'Careem Food'], ['website', 'Website / app']];
/** Why a purchase line looks like over-ordering (see src/ramadan.js overOrderWarnings). */
function orderWarning(w) {
  if (w.code === 'SPOILS') return t('lasts {d} days but keeps {s} – may spoil', { d: num(w.days, 0), s: w.shelfLifeDays });
  if (w.code === 'PAST_RAMADAN') return t('lasts {d} days, Ramadan ends in {r} – demand drops after Eid', { d: num(w.days, 0), r: w.daysLeft });
  return t('not used in any recipe sold recently');
}
const channelName = (id) => t(ORDER_CHANNELS.find(([c]) => c === id)?.[1] || id);

function dishForm(m) {
  const cats = [...new Set(state.menu.map((x) => x.category).filter(Boolean))];
  const on = (c) => !m?.channels || m.channels.includes(c);
  if (!state.ingredients.length) return toast(t('Add your ingredients first – recipes are built from them.'), true);
  modal(`<h2>${m ? t('Edit {name}', { name: esc(m.name) }) : t('Add a dish')}</h2>
    <div class="row"><label>${t('Dish name')}<input name="name" value="${esc(m?.name)}" required></label>
    <label>${t('Menu price')} (${esc(state.meta.currency)})<input name="price" type="number" step="0.01" min="0" value="${m?.price ?? ''}" required></label></div>
    <div class="row"><label>${t('Category')}<input name="category" list="dishCats" value="${esc(m?.category || '')}" placeholder="${t('e.g. Mains')}" required></label>
    <label>${t('Short description')}<input name="description" value="${esc(m?.description || '')}"></label></div>
    <datalist id="dishCats">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
    <label class="check"><input type="checkbox" name="popular" ${m?.popular ? 'checked' : ''}> ${t('One of our most popular dishes (shown on the home screen)')}</label>
    <div class="edit-rows"><div class="edit-head">${t('Sold through')}</div>
      <div class="checks">${ORDER_CHANNELS.map(([c, l]) => `<label class="check"><input type="checkbox" name="ch_${c}" ${on(c) ? 'checked' : ''}> ${t(l)}</label>`).join('')}</div></div>
    <div class="edit-rows"><div class="edit-head">${t("Recipe – how much of each ingredient one portion uses (in the ingredient's unit)")}</div>
      <div class="edit-rows" data-rows="recipe">${(m?.recipe || [{}]).map(ROW_TEMPLATES.recipe).join('')}</div>
      <div>${typeBtn('data-add-row="recipe"', t('+ Add ingredient'))}</div></div>
    ${modalFoot(m ? 'Save dish' : 'Add dish')}`,
  async (d, form) => {
    const body = {
      name: d.name, price: Number(d.price), recipe: readRows(form, 'recipe'),
      category: d.category, description: d.description, popular: d.popular === 'on',
      channels: ORDER_CHANNELS.map(([c]) => c).filter((c) => d[`ch_${c}`] === 'on'),
    };
    await api(m ? 'PUT' : 'POST', m ? `/api/menu/${m.id}` : '/api/menu', body);
    await refreshRefs();
    toast(t(m ? 'Dish saved' : 'Dish added to the menu'));
  }, { wide: true });
}

function ingredientForm(i) {
  const cats = [...new Set(state.ingredients.map((x) => x.category))];
  modal(`<h2>${i ? `Edit ${esc(i.name)}` : 'Add an ingredient'}</h2>
    <label>${t('Name')}<input name="name" value="${esc(i?.name)}" required></label>
    <div class="row"><label>${t('Unit')}<input name="unit" list="unitList" value="${esc(i?.unit || 'kg')}" required></label>
    <label>${t('Category')}<input name="category" list="catList" value="${esc(i?.category)}" required></label></div>
    <div class="row"><label>${t('Shelf life (days)')}<input name="shelfLifeDays" type="number" min="1" step="1" value="${i?.shelfLifeDays ?? 7}" required></label>
    <label>${t('Barcode (for scanning during counts)')}<input name="barcode" value="${esc(i?.barcode || '')}" inputmode="numeric" placeholder="${t('scan or type')}"></label></div>
    <datalist id="unitList">${UNITS.map((u) => `<option value="${u}">`).join('')}</datalist>
    <datalist id="catList">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
    ${i ? '' : `<p class="muted" style="margin:0">${t("Starts at 0 in every branch. Add it to a supplier's catalog to get a live price, and to a dish's recipe so orders use it.")}</p>`}
    ${modalFoot(i ? 'Save' : 'Add ingredient')}`,
  async (d) => {
    await api(i ? 'PUT' : 'POST', i ? `/api/ingredients/${i.id}` : '/api/ingredients', { ...d, shelfLifeDays: Number(d.shelfLifeDays) });
    await refreshRefs();
    toast(t(i ? 'Ingredient saved' : 'Ingredient added'));
  });
}

function supplierForm(s) {
  modal(`<h2>${s ? `Edit ${esc(s.name)}` : 'Add a supplier'}</h2>
    <div class="row"><label>${t('Supplier name')}<input name="name" value="${esc(s?.name)}" required></label>
    <label>${t('Contact')}<input name="contact" value="${esc(s?.contact)}" placeholder="email or phone"></label></div>
    <div class="row"><label>${t('Rating (0–5)')}<input name="rating" type="number" min="0" max="5" step="0.1" value="${s?.rating ?? 4}"></label>
    <label>${t('On-time delivery %')}<input name="onTime" type="number" min="0" max="100" step="1" value="${Math.round((s?.onTimeRate ?? 0.9) * 100)}"></label></div>
    <div class="row"><label>${t('Legal name')}<input name="legalName" value="${esc(s?.legalName || '')}"></label>
    <label>${t('Tax Registration Number (TRN)')}<input name="trn" value="${esc(s?.trn || '')}" inputmode="numeric" placeholder="${t('15 digits')}"></label></div>
    <label class="check"><input type="checkbox" name="trusted" ${s?.trusted ?? true ? 'checked' : ''}> ${t('Trusted supplier – allowed to receive purchase orders')}</label>
    <div class="edit-rows"><div class="edit-row cat edit-head"><span>${t('Catalog item')}</span><span>${t('List price')}</span><span>${t('Lead days')}</span><span>${t('Min order')}</span><span></span></div>
      <div class="edit-rows" data-rows="catalog">${(s?.catalog || []).map(ROW_TEMPLATES.catalog).join('')}</div>
      <div>${typeBtn('data-add-row="catalog"', t('+ Add catalog item'))}</div></div>
    ${modalFoot(s ? 'Save supplier' : 'Add supplier')}`,
  async (d, form) => {
    const body = { name: d.name, contact: d.contact, rating: Number(d.rating), onTimeRate: Number(d.onTime) / 100, trusted: d.trusted === 'on', catalog: readRows(form, 'catalog'), legalName: d.legalName, trn: d.trn };
    await api(s ? 'PUT' : 'POST', s ? `/api/suppliers/${s.id}` : '/api/suppliers', body);
    toast(t(s ? 'Supplier saved' : 'Supplier added'));
  }, { wide: true });
}

function branchForm(b) {
  modal(`<h2>${b ? `Edit ${esc(b.name)}` : 'Add a branch'}</h2>
    <label>${t('Branch name')}<input name="name" value="${esc(b?.name)}" required></label>
    <label>${t('Location')}<input name="location" value="${esc(b?.location)}"></label>
    ${b ? '' : `<p class="muted" style="margin:0">${t('The new branch gets its own signing key, and HQ adds it to the ledger with a new block, so it can send and receive transfers right away. Stock starts at 0.')}</p>`}
    ${modalFoot(b ? 'Save' : 'Add branch')}`,
  async (d) => {
    const nb = await api(b ? 'PATCH' : 'POST', b ? `/api/branches/${b.id}` : '/api/branches', d);
    await refreshRefs();
    toast(b ? 'Branch saved' : `${nb.name} added and registered on the ledger`);
  });
}

const setupPanels = {
  async menu() {
    const snap = await api('GET', '/api/prices');
    const cost = Object.fromEntries(snap.menu.map((m) => [m.menuItemId, m]));
    return `<div class="card"><div class="card-head"><h2>${t('Menu & recipes')}</h2>${typeBtn('data-act="add-dish"', t('Add dish'), 'btn primary')}</div>
      <div class="table-wrap"><table><thead><tr><th>${t('Dish')}</th><th class="num">${t('Price')}</th><th>${t('Recipe (per portion)')}</th><th class="num">${t('Food cost')}</th><th></th></tr></thead><tbody>
      ${state.menu.map((m) => `<tr><td><strong>${esc(m.name)}</strong></td><td class="num">${price(m.price)}</td>
        <td>${esc(m.recipe.map((r) => `${r.qty} ${ingUnit(r.ingredientId)} ${ingName(r.ingredientId)}`).join(', '))}</td>
        <td class="num">${cost[m.id] ? `${cost[m.id].foodCostPct}%` : '—'}</td>
        <td><div class="actions">${typeBtn(`data-act="edit-dish" data-id="${m.id}"`, t('Edit'))}${typeBtn(`data-act="del-dish" data-id="${m.id}"`, t('Delete'), 'btn sm danger')}</div></td></tr>`).join('') || `<tr><td colspan="5" class="empty">${t('No dishes yet.')}</td></tr>`}
      </tbody></table></div></div>`;
  },
  async ingredients() {
    const suppliers = await api('GET', '/api/suppliers');
    return `<div class="card"><div class="card-head"><h2>${t('Ingredients')}</h2>${typeBtn('data-act="add-ing"', t('Add ingredient'), 'btn primary')}</div>
      <div class="table-wrap"><table><thead><tr><th>${t('Ingredient')}</th><th>${t('Unit')}</th><th>${t('Category')}</th><th class="num">${t('Shelf life')}</th><th>${t('Used in')}</th><th>${t('Suppliers')}</th><th></th></tr></thead><tbody>
      ${state.ingredients.map((i) => {
        const used = state.menu.filter((m) => m.recipe.some((r) => r.ingredientId === i.id)).length;
        const sup = suppliers.filter((s) => s.catalog.some((c) => c.ingredientId === i.id)).length;
        return `<tr><td><strong>${esc(i.name)}</strong></td><td>${esc(t(i.unit))}</td><td>${esc(i.category)}</td><td class="num">${i.shelfLifeDays}d</td>
          <td>${used} dish${used === 1 ? '' : 'es'}</td><td>${sup || `<span class="up">${t('none – no price')}</span>`}</td>
          <td><div class="actions">${typeBtn(`data-act="edit-ing" data-id="${i.id}"`, t('Edit'))}${typeBtn(`data-act="del-ing" data-id="${i.id}"`, t('Delete'), 'btn sm danger')}</div></td></tr>`;
      }).join('') || `<tr><td colspan="7" class="empty">${t('No ingredients yet.')}</td></tr>`}
      </tbody></table></div></div>`;
  },
  async suppliers() {
    state.suppliers = await api('GET', '/api/suppliers');
    return `<div class="card"><div class="card-head"><h2>${t('Suppliers')}</h2>${typeBtn('data-act="add-sup"', t('Add supplier'), 'btn primary')}</div>
      <div class="table-wrap"><table><thead><tr><th>${t('Supplier')}</th><th>${t('Status')}</th><th class="num">${t('Rating')}</th><th class="num">${t('On time')}</th><th>${t('Supplies')}</th><th></th></tr></thead><tbody>
      ${state.suppliers.map((s) => `<tr><td><strong>${esc(s.name)}</strong><span class="sub">${esc(s.contact)}</span></td>
        <td>${chip(s.trusted ? 'trusted' : 'untrusted', s.trusted ? 'Trusted' : 'Not trusted')}</td>
        <td class="num">${s.rating.toFixed(1)}</td><td class="num">${Math.round(s.onTimeRate * 100)}%</td>
        <td>${esc(s.catalog.map((c) => ingName(c.ingredientId)).join(', ')) || `<span class="muted">${t('nothing yet')}</span>`}</td>
        <td><div class="actions">${typeBtn(`data-act="edit-sup" data-id="${s.id}"`, t('Edit'))}${typeBtn(`data-act="del-sup" data-id="${s.id}"`, t('Delete'), 'btn sm danger')}</div></td></tr>`).join('') || `<tr><td colspan="6" class="empty">${t('No suppliers yet.')}</td></tr>`}
      </tbody></table></div></div>`;
  },
  async branches() {
    return `<div class="card"><div class="card-head"><h2>${t('Branches')}</h2>${typeBtn('data-act="add-branch"', t('Add branch'), 'btn primary')}</div>
      <div class="table-wrap"><table><thead><tr><th>${t('Branch')}</th><th>${t('Location')}</th><th>ID</th><th>${t('Ledger')}</th><th></th></tr></thead><tbody>
      ${state.branches.map((b) => `<tr><td><strong>${esc(b.name)}</strong></td><td>${esc(b.location) || '<span class="muted">—</span>'}</td><td class="mono">${esc(b.id)}</td>
        <td>${chip('ok', 'Signing member')}</td><td>${typeBtn(`data-act="edit-branch" data-id="${b.id}"`, t('Edit'))}</td></tr>`).join('')}
      </tbody></table></div></div>`;
  },
  async business() {
    return `<section class="grid cols-2">
      <div class="card"><div class="card-head"><h2>${t('Business details')}</h2></div>
        <form class="card-body edit-rows" id="metaForm">
          <label class="edit-rows"><span class="edit-head">${t('Business / group name')}</span><input name="chainName" value="${esc(state.meta.chainName)}" required></label>
          <label class="edit-rows"><span class="edit-head">${t('Currency code')}</span><input name="currency" value="${esc(state.meta.currency)}" maxlength="6" required></label>
          <div><button class="btn primary">${t('Save details')}</button></div>
        </form></div>
      <div class="card"><div class="card-head"><h2>${t('Your data')}</h2></div>
        <div class="card-body edit-rows">
          <p class="muted" style="margin:0">Export everything (branches, menu, recipes, ingredients, suppliers, stock, orders, POs) as JSON. Edit it by hand or keep it as a backup, then import it here or on another device.${LOCAL ? ` This prototype ${LOCAL.persistent ? 'saves your data in this browser only' : 'cannot save in this browser, so data is lost when you close the tab'}.` : ''}</p>
          <div class="actions">${typeBtn('data-act="export"', t('Export JSON'), 'btn primary')}
            <label class="btn">${t('Import file')}<input type="file" id="importFile" accept="application/json,.json" hidden></label>
            ${typeBtn('data-act="paste"', t('Paste JSON'), 'btn')}</div>
        </div></div>
      <div class="card danger-zone"><div class="card-head"><h2>${t('Start over')}</h2></div>
        <div class="card-body edit-rows">
          <p class="muted" style="margin:0"><b>${t('Blank template')}</b>${t(': one empty branch, no menu or suppliers, ready to fill with your own data.')} <b>${t('Demo data')}</b>${t(': puts back the three-branch sample group.')}</p>
          <div class="actions">${typeBtn('data-act="blank"', t('Start from blank'), 'btn danger')}${typeBtn('data-act="reset"', t('Restore demo data'), 'btn danger')}</div>
        </div></div>
    </section>`;
  },
};

views.setup = async () => {
  const tabs = [['menu', 'Menu & recipes'], ['ingredients', 'Ingredients'], ['suppliers', 'Suppliers'], ['branches', 'Branches'], ['business', 'Business & data']].map(([k, l]) => [k, t(l)]);
  return `
  <div class="page-head"><div><h1>${t('Setup')}</h1><p>${t('Everything here can be edited, so you can turn the demo into your own business. Changes save straight away and show up on every screen.')}</p></div><button type="button" class="btn primary" id="openProfile">${t('Edit restaurant profile')}</button></div>
  <div class="seg" style="overflow-x:auto;max-width:100%;justify-self:start">${tabs.map(([k, l]) => `<button data-stab="${k}" class="${state.setupTab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
  ${await setupPanels[state.setupTab]()}`;
};

views.setup.bind = (root) => {
  $('#openProfile', root)?.addEventListener('click', () => openWizard(1));
  root.querySelectorAll('[data-stab]').forEach((b) => b.addEventListener('click', () => { state.setupTab = b.dataset.stab; render(); }));
  const del = (what, name, url, after) => confirmDialog(`Delete ${what}?`, `<b>${esc(name)}</b> will be removed. This can't be undone (but you can restore the demo data or import a backup).`, 'Delete',
    async () => { await api('DELETE', url); if (after) await after(); toast(`${name} deleted`); });
  const handlers = {
    'add-dish': () => dishForm(),
    'edit-dish': (id) => dishForm(state.menu.find((m) => m.id === id)),
    'del-dish': (id) => del('dish', state.menu.find((m) => m.id === id).name, `/api/menu/${id}`, refreshRefs),
    'add-ing': () => ingredientForm(),
    'edit-ing': (id) => ingredientForm(state.ingredients.find((i) => i.id === id)),
    'del-ing': (id) => del('ingredient', ingName(id), `/api/ingredients/${id}`, refreshRefs),
    'add-sup': () => supplierForm(),
    'edit-sup': (id) => supplierForm(state.suppliers.find((s) => s.id === id)),
    'del-sup': (id) => del('supplier', state.suppliers.find((s) => s.id === id).name, `/api/suppliers/${id}`),
    'add-branch': () => branchForm(),
    'edit-branch': (id) => branchForm(state.branches.find((b) => b.id === id)),
    export: async () => {
      const data = await api('GET', '/api/export');
      const text = JSON.stringify(data, null, 2);
      if (LOCAL) {
        // Downloads can be blocked where the prototype is embedded, so offer the JSON to copy.
        modal(`<h2>${t('Export data')}</h2><p class="muted" style="margin:0">${t('Copy this and save it as a')} <span class="mono">${t('.json')}</span> ${t('file. Use “Paste JSON” or “Import file” to load it back.')}</p>
          <textarea id="exportText" readonly rows="12" class="mono" style="width:100%">${esc(text)}</textarea>
          <div class="foot"><button class="btn" value="cancel" formnovalidate>${t('Close')}</button><button class="btn primary">${t('Copy to clipboard')}</button></div>`,
        async () => {
          const ta = $('#exportText');
          try {
            await navigator.clipboard.writeText(text);
            toast(t('Copied – paste it into a .json file'));
          } catch {
            ta.focus();
            ta.select();
            throw new Error('Copy is blocked here – the text is selected, press Ctrl/Cmd+C');
          }
        }, { wide: true });
        return;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      a.download = `muratab-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    },
    paste: () => modal(`<h2>${t('Paste exported data')}</h2>
      <textarea id="pasteText" name="json" rows="12" class="mono" style="width:100%" placeholder='{"format":"muratab/v1", ...}' required></textarea>
      <p class="muted" style="margin:0">${t('This replaces the current data and starts a fresh ledger for the imported branches.')}</p>
      ${modalFoot('Import')}`,
    async (d) => {
      let json;
      try { json = JSON.parse(d.json); } catch { throw new Error('That is not valid JSON – paste the whole export'); }
      await api('POST', '/api/import', json);
      state.prices = null;
      await refreshRefs();
      toast(t('Data imported'));
    }, { wide: true }),
    blank: () => confirmDialog('Start from a blank template?', 'All current branches, menu, suppliers, stock, orders and ledger history will be replaced with one empty branch. Export first if you want to keep them.', 'Replace with blank',
      async () => {
        await api('POST', '/api/import', { data: { meta: state.meta, branches: [{ id: 'main-branch', name: 'Main branch', location: '' }], ingredients: [], menu: [], suppliers: [] } });
        state.prices = null;
        await refreshRefs();
        state.setupTab = 'ingredients';
        toast(t('Blank template ready – start by adding ingredients'));
      }),
    reset: () => confirmDialog('Restore demo data?', 'Everything will be replaced with the three-branch sample group.', 'Restore demo',
      async () => { await api('POST', '/api/reset'); state.prices = null; await refreshRefs(); toast(t('Demo data restored')); }),
  };
  root.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => handlers[b.dataset.act](b.dataset.id)));
  $('#metaForm', root)?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    act(async () => { await api('PATCH', '/api/meta', Object.fromEntries(new FormData(ev.target))); await refreshRefs(); }, t('Details saved'));
  });
  $('#importFile', root)?.addEventListener('change', (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    act(async () => {
      let json;
      try { json = JSON.parse(await file.text()); } catch { throw new Error('That file is not valid JSON'); }
      await api('POST', '/api/import', json);
      state.prices = null;
      await refreshRefs();
    }, t('Data imported – a fresh ledger was started for the imported branches'));
  });
};

// ---------- shell ----------
async function render() {
  const root = $('#view');
  if (render.busy) return void (render.again = true);
  render.busy = true;
  document.querySelectorAll('.nav-item[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === state.view));
  document.body.classList.remove('nav-open');
  document.body.classList.toggle('setup-mode', state.view === 'wizard' && !state.profile?.setupComplete);
  try {
    root.innerHTML = tipBanner(state.view) + (await views[state.view]());
    bindTip(root);
    views[state.view].bind?.(root);
  } catch (e) {
    root.innerHTML = `<div class="card empty">${t('Could not load')}: ${esc(e.message)}</div>`;
  }
  root.querySelectorAll('[data-switch]').forEach((b) => b.addEventListener('click', () => setBranch(b.dataset.switch)));
  render.busy = false;
  if (render.again) {
    render.again = false;
    render();
  }
}

/** Reload reference data after edits in Setup (or an import). */
async function refreshRefs() {
  const [branches, ingredients, menu, ov] = await Promise.all([api('GET', '/api/branches'), api('GET', '/api/ingredients'), api('GET', '/api/menu'), api('GET', '/api/overview')]);
  Object.assign(state, { branches, ingredients, menu, meta: ov.meta });
  if (!branches.some((b) => b.id === state.branchId)) state.branchId = branches[0].id;
  applyLook();
  const sel = $('#branchSelect');
  sel.innerHTML = branches.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('');
  sel.value = state.branchId;
}

// ---------- live price stream ----------
function updateLivePill() {
  const pill = $('#livePill');
  const st = state.prices?.status;
  const connected = state.streamOpen;
  pill.classList.toggle('on', Boolean(connected && st?.running && !st?.error));
  pill.classList.toggle('err', Boolean(st?.error) || !connected);
  $('#liveText').textContent = t(!connected ? 'Offline' : st?.error ? 'Feed error' : st?.running ? 'Live prices' : 'Prices paused');
}

function onPrices(snap) {
  const prev = {};
  for (const i of state.prices?.ingredients || []) prev[i.ingredientId] = i.marketPrice;
  state.prevPrices = prev;
  state.prices = snap;
  updateLivePill();
  if (state.view === 'prices') paintPrices();
}

function connectPrices() {
  if (LOCAL) {
    state.streamOpen = true;
    LOCAL.subscribe(onPrices);
    return;
  }
  const es = new EventSource('/api/prices/stream');
  es.addEventListener('open', () => { state.streamOpen = true; updateLivePill(); });
  es.addEventListener('prices', (e) => { state.streamOpen = true; onPrices(JSON.parse(e.data)); });
  es.addEventListener('error', () => { state.streamOpen = false; updateLivePill(); });
}

function setBranch(id) {
  state.branchId = id;
  state.cart = {};
  if (state.pos) Object.assign(state.pos, { cart: {}, tableId: '' });
  $('#branchSelect').value = id;
  try { localStorage.setItem('muratab.branch', id); } catch {}
  applyLook(); // a location can have its own look
  mountTeamBar();
  render();
}

