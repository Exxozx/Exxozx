'use strict';
/*
 * Stock count: a phone-first counting screen.
 * - Big − / + buttons and a number pad, one row per ingredient.
 * - Barcode: a handheld (USB/Bluetooth) scanner types into the scan box; on phones with a
 *   camera and the browser's BarcodeDetector, "Scan with camera" works too.
 * - Keeps working offline: the count is saved on this device as you go, and if sending fails
 *   (Wi-Fi dropped) it is kept and sent again automatically when the connection returns.
 */
const COUNT_KEY = (b) => `muratab.count.${b}`;
const QUEUE_KEY = 'muratab.count.queue';
const readLS = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || '') ?? d; } catch { return d; } };
const writeLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

function countSession() {
  const b = state.branchId;
  state.counts ||= {};
  if (!state.counts[b]) state.counts[b] = readLS(COUNT_KEY(b), null) || { id: `cnt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, values: {}, startedAt: new Date().toISOString() };
  return state.counts[b];
}
const saveSession = () => writeLS(COUNT_KEY(state.branchId), countSession());
const stepFor = (unit) => (unit === 'pcs' || unit === 'case' || unit === 'bottle' || unit === 'dozen' ? 1 : 0.5);

/** Send queued counts; keeps anything that fails for the next try. */
async function flushCountQueue() {
  const queue = readLS(QUEUE_KEY, []);
  if (!queue.length) return 0;
  const left = [];
  for (const job of queue) {
    try { await api('POST', `/api/branches/${job.branchId}/counts`, job.body); } catch (e) { if (/fetch|network|Failed/i.test(e.message)) left.push(job); else toast(e.message, true); }
  }
  writeLS(QUEUE_KEY, left);
  if (queue.length !== left.length) toast(t('{n} saved counts sent', { n: queue.length - left.length }));
  if (state.view === 'count') render();
  return queue.length - left.length;
}
window.addEventListener('online', () => flushCountQueue());

views.count = async () => {
  const rows = await api('GET', `/api/branches/${state.branchId}/inventory`);
  state.countRows = rows;
  const sess = countSession();
  const q = (state.countSearch || '').toLowerCase();
  const shown = rows.filter((r) => !q || r.name.toLowerCase().includes(q) || r.category.toLowerCase().includes(q));
  const done = rows.filter((r) => sess.values[r.ingredientId] !== undefined).length;
  const queued = readLS(QUEUE_KEY, []).length;
  const camera = 'BarcodeDetector' in window && navigator.mediaDevices?.getUserMedia;
  return `
  <div class="page-head"><div><h1>${t('Stock count')} · ${esc(branchName(state.branchId))}</h1>
    <p>${t('{d} of {n} counted', { d: done, n: rows.length })} · ${t('saved on this device as you go')}</p></div></div>
  ${!navigator.onLine || queued ? `<div class="callout offline">${!navigator.onLine ? t('You are offline. Keep counting – everything is saved on this phone.') : ''} ${queued ? t('{n} finished counts will be sent when the connection is back.', { n: queued }) : ''}</div>` : ''}
  <div class="count-bar card">
    <div class="progress" aria-hidden="true"><i style="width:${rows.length ? (done / rows.length) * 100 : 0}%"></i></div>
    <div class="count-tools">
      <input id="scanBox" class="scan" placeholder="${t('Scan or type a barcode')}" inputmode="numeric" autocomplete="off" aria-label="${t('Scan or type a barcode')}">
      ${camera ? `<button type="button" class="btn" id="camBtn">${t('Scan with camera')}</button>` : ''}
      <input id="countSearch" type="search" placeholder="${t('Find an ingredient')}" value="${esc(state.countSearch || '')}" aria-label="${t('Find an ingredient')}">
    </div>
    <video id="camView" playsinline muted hidden></video>
  </div>
  <div class="count-list">${shown.map((r) => {
    const v = sess.values[r.ingredientId];
    const diff = v !== undefined ? v - r.qty : null;
    return `<div class="count-row ${v !== undefined ? 'done' : ''} ${state.countFocus === r.ingredientId ? 'focus' : ''}" data-ing="${r.ingredientId}" id="row-${r.ingredientId}">
      <div class="count-name"><strong>${esc(r.name)}</strong><span class="sub muted">${t('System says {q} {u}', { q: num(r.qty, 2), u: esc(t(r.unit)) })}${diff ? ` · <span class="${diff < 0 ? 'up' : 'down'}">${diff > 0 ? '+' : ''}${num(diff, 2)}</span>` : ''}</span></div>
      <div class="count-ctl">
        <button type="button" class="big-btn" data-step="-${stepFor(r.unit)}" aria-label="${t('Less')}">−</button>
        <input type="number" inputmode="decimal" min="0" step="any" value="${v ?? ''}" placeholder="${num(r.qty, 2)}" data-input aria-label="${esc(r.name)}">
        <button type="button" class="big-btn" data-step="${stepFor(r.unit)}" aria-label="${t('More')}">+</button>
        <button type="button" class="btn sm" data-same title="${t('Same as the system')}">${t('Same')}</button>
      </div></div>`;
  }).join('')}</div>
  <div class="count-foot card">
    <span>${t('{d} of {n} counted', { d: done, n: rows.length })}</span>
    <div class="actions"><button type="button" class="btn" id="countClear" ${done ? '' : 'disabled'}>${t('Start again')}</button>
      <button type="button" class="btn primary" id="countSubmit" ${done ? '' : 'disabled'}>${t('Finish count')}</button></div>
  </div>`;
};

views.count.bind = (root) => {
  const sess = countSession();
  const setVal = (id, v) => {
    if (v === '' || v === null || Number.isNaN(v)) delete sess.values[id];
    else sess.values[id] = Math.max(0, Math.round(v * 1000) / 1000);
    saveSession();
  };
  root.querySelectorAll('.count-row').forEach((rowEl) => {
    const id = rowEl.dataset.ing;
    const input = rowEl.querySelector('[data-input]');
    const base = () => (input.value === '' ? state.countRows.find((r) => r.ingredientId === id).qty : Number(input.value));
    rowEl.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => { input.value = Math.max(0, Math.round((base() + Number(b.dataset.step)) * 1000) / 1000); setVal(id, Number(input.value)); refreshProgress(root); }));
    rowEl.querySelector('[data-same]').addEventListener('click', () => { input.value = state.countRows.find((r) => r.ingredientId === id).qty; setVal(id, Number(input.value)); refreshProgress(root); });
    input.addEventListener('change', () => { setVal(id, input.value === '' ? '' : Number(input.value)); refreshProgress(root); });
  });
  const search = $('#countSearch', root);
  search.addEventListener('input', () => { state.countSearch = search.value; clearTimeout(search._t); search._t = setTimeout(async () => { await render(); const s = $('#countSearch'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }, 250); });
  const scan = $('#scanBox', root);
  scan.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); findBarcode(scan.value); scan.value = ''; } });
  $('#camBtn', root)?.addEventListener('click', () => startCamera(root));
  $('#countClear', root).addEventListener('click', () => confirmDialog(t('Start the count again?'), t('Clears what you have counted on this device.'), t('Start again'), async () => { delete state.counts[state.branchId]; try { localStorage.removeItem(COUNT_KEY(state.branchId)); } catch {} }));
  $('#countSubmit', root).addEventListener('click', submitCountNow);
  if (state.countFocus) { $(`#row-${state.countFocus} [data-input]`, root)?.focus(); state.countFocus = null; }
};

function refreshProgress(root) {
  const sess = countSession();
  const n = state.countRows.length;
  const d = state.countRows.filter((r) => sess.values[r.ingredientId] !== undefined).length;
  root.querySelector('.progress i').style.width = `${n ? (d / n) * 100 : 0}%`;
  root.querySelector('.count-foot span').textContent = t('{d} of {n} counted', { d, n });
  root.querySelector('#countSubmit').disabled = !d;
  root.querySelector('#countClear').disabled = !d;
  root.querySelectorAll('.count-row').forEach((el) => el.classList.toggle('done', sess.values[el.dataset.ing] !== undefined));
}

function findBarcode(code) {
  const c = String(code || '').trim();
  if (!c) return;
  const ing = state.ingredients.find((i) => i.barcode && i.barcode === c);
  if (!ing) return toast(t('No ingredient has barcode {c}. Add it in Setup → Ingredients.', { c: esc(c) }), true);
  state.countSearch = '';
  state.countFocus = ing.id;
  render().then(() => document.getElementById(`row-${ing.id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
}

async function startCamera(root) {
  const video = $('#camView', root);
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const detector = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'qr_code'] });
    video.srcObject = stream;
    video.hidden = false;
    await video.play();
    const stop = () => { stream.getTracks().forEach((tr) => tr.stop()); video.hidden = true; };
    const tick = async () => {
      if (video.hidden || !document.body.contains(video)) return stop();
      const codes = await detector.detect(video).catch(() => []);
      if (codes[0]) { stop(); findBarcode(codes[0].rawValue); return; }
      requestAnimationFrame(tick);
    };
    tick();
  } catch {
    toast(t('The camera isn’t available here. Use a handheld scanner or type the code.'), true);
  }
}

async function submitCountNow() {
  const sess = countSession();
  const counts = Object.entries(sess.values).map(([ingredientId, countedQty]) => ({ ingredientId, countedQty }));
  const rows = new Map(state.countRows.map((r) => [r.ingredientId, r]));
  const big = counts.filter((c) => { const r = rows.get(c.ingredientId); return r && Math.abs(c.countedQty - r.qty) > Math.max(1, r.qty * 0.2); });
  confirmDialog(t('Finish the count?'), `${t('{n} items will be updated.', { n: counts.length })}${big.length ? `<br><b>${t('Check these big differences:')}</b> ${big.map((c) => esc(rows.get(c.ingredientId).name)).join(', ')}` : ''}`, t('Finish count'), async () => {
    const job = { branchId: state.branchId, body: { countId: sess.id, counts, countedAt: new Date().toISOString(), countedBy: state.profile?.managerName || '' } };
    delete state.counts[state.branchId];
    try { localStorage.removeItem(COUNT_KEY(state.branchId)); } catch {}
    try {
      const r = await api('POST', `/api/branches/${job.branchId}/counts`, job.body);
      toast(t('Count saved – {n} items changed', { n: r.changed }));
    } catch (e) {
      if (!/fetch|network|Failed/i.test(e.message)) throw e;
      writeLS(QUEUE_KEY, [...readLS(QUEUE_KEY, []), job]); // no connection: keep it and send later
      toast(t('No connection – the count is saved on this phone and will be sent automatically.'));
    }
  });
}
