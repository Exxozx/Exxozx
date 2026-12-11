'use strict';
/* Supplier invoices and UAE e-invoicing readiness. */

const INV_STATUS = { matched: ['ok', 'Matches the order'], discrepancy: ['low', 'Needs review'], invalid: ['critical', 'Missing details'], unmatched: ['idle', 'No order linked'], approved: ['in_transit', 'Approved'], paid: ['completed', 'Paid'], received: ['idle', 'Received'] };
/** Match problems in the viewer's language. */
function issueText(x) {
  const T = { NO_PO: 'No purchase order linked', NOT_RECEIVED: 'Goods not marked as received yet', NOT_ON_PO: '{item}: not on the purchase order', QTY: '{item}: invoiced {a}, ordered {b}', PRICE: '{item}: invoiced {a}, agreed {b}', MISSING: '{item}: on the purchase order but not invoiced' };
  return T[x.code] ? t(T[x.code], { item: esc(x.code === 'MISSING' ? ingName(x.item) : x.item || ''), a: num(x.invoiced, 3), b: num(x.expected, 3) }) : esc(x.text);
}
const invChip = (s) => chip(INV_STATUS[s]?.[0] || 'idle', INV_STATUS[s]?.[1] || s);

views.invoices = async () => {
  const [ready, list, pos] = await Promise.all([api('GET', '/api/einvoicing'), api('GET', '/api/invoices'), api('GET', '/api/purchase-orders')]);
  state.invoiceList = list;
  state.einv = ready;
  const invoiced = new Set(list.map((i) => i.poId).filter(Boolean));
  state.receivedPOs = pos.filter((p) => p.status === 'received' && !invoiced.has(p.id));
  const done = ready.checks.filter((c) => c.ok).length;
  const today = new Date().toISOString().slice(0, 10);
  const next = ready.timeline.find((x) => x.date >= today);
  return `
  <div class="page-head"><div><h1>${t('Supplier invoices')}</h1><p>${t('Every invoice is checked against its purchase order and delivery, with VAT and tax numbers ready for UAE e-invoicing.')}</p></div>
    <div class="actions"><button type="button" class="btn" id="invImport">${t('Import e-invoice (XML)')}</button><button type="button" class="btn primary" id="invNew">${t('Record an invoice')}</button></div></div>

  <section class="grid cols-2">
    <div class="card"><div class="card-head"><h2>${t('E-invoicing readiness')}</h2>${chip(ready.ready ? 'ok' : 'low', ready.ready ? 'Ready' : t('{d} of {n} done', { d: done, n: ready.checks.length }))}</div>
      <div class="list">${ready.checks.map((c) => `<div class="list-item"><div class="dish-line"><span class="tick ${c.ok ? 'ok' : ''}" aria-hidden="true">${c.ok ? '✓' : '!'}</span>
        <div><span>${t(c.text)}</span>${c.detail?.length ? `<span class="sub muted">${t('Missing for:')} ${esc(c.detail.join(', '))}</span>` : ''}</div></div></div>`).join('')}</div>
      <div class="card-body"><button type="button" class="btn sm" id="taxBtn">${t('Tax details')}</button></div></div>
    <div class="card"><div class="card-head"><h2>${t('UAE timeline')}</h2></div>
      <div class="list">${ready.timeline.map((x) => `<div class="list-item ${x === next ? 'next' : ''}"><span class="mono">${digits(x.date)}</span><span>${t(x.text)}</span></div>`).join('')}</div>
      <div class="card-body"><p class="muted small" style="margin:0">${t('Dates as announced publicly – check the Ministry of Finance for the latest. Invoices are exchanged as PINT AE XML through an Accredited Service Provider; Muratab’s XML must be validated with yours before going live.')}</p></div></div>
  </section>

  <div class="card"><div class="card-head"><h2>${t('Invoices')}</h2>
    ${state.receivedPOs.length ? `<button type="button" class="btn sm" id="invSim">${t('Simulate a supplier e-invoice')}</button>` : ''}</div>
    <div class="table-wrap"><table><thead><tr><th>${t('Invoice')}</th><th>${t('Supplier')}</th><th>${t('Date')}</th><th class="num">${t('Total incl. VAT')}</th><th>${t('Check')}</th><th></th></tr></thead>
    <tbody>${list.map((i) => `<tr><td><strong class="mono">${esc(i.invoiceNumber)}</strong><span class="sub muted">${esc(t(i.source === 'manual' ? 'Typed in' : i.source === 'asp-simulated' ? 'E-invoice (simulated ASP)' : 'E-invoice XML'))}</span></td>
      <td>${esc(i.supplier.name)}<span class="sub muted mono">${esc(i.supplier.trn || t('no TRN'))}</span></td><td>${digits(i.issueDate)}</td>
      <td class="num">${price(i.totals.gross)}<span class="sub muted">${t('VAT')} ${price(i.totals.vat)}</span></td>
      <td>${invChip(i.status)}${i.match.issues.length && !['approved', 'paid'].includes(i.status) ? `<span class="sub muted">${issueText(i.match.issues[0])}</span>` : ''}</td>
      <td><button type="button" class="btn sm" data-inv="${i.id}">${t('Open')}</button></td></tr>`).join('') || `<tr><td colspan="6" class="empty">${t('No invoices yet.')}</td></tr>`}</tbody></table></div></div>`;
};

function invoiceModal(inv) {
  const can = (s) => (s === 'approved' ? !inv.errors.length && !['approved', 'paid'].includes(inv.status) : inv.status === 'approved');
  modal(`<h2>${t('Invoice')} ${esc(inv.invoiceNumber)}</h2>
    <div class="row"><div><span class="edit-head">${t('Supplier')}</span><div>${esc(inv.supplier.legalName || inv.supplier.name)}</div><span class="sub muted mono">TRN ${esc(inv.supplier.trn || '—')}</span></div>
    <div><span class="edit-head">${t('Billed to')}</span><div>${esc(inv.buyer.legalName || inv.buyer.name)}</div><span class="sub muted mono">TRN ${esc(inv.buyer.trn || '—')}</span></div></div>
    <div class="table-wrap"><table><thead><tr><th>${t('Item')}</th><th class="num">${t('Qty')}</th><th class="num">${t('Unit price')}</th><th class="num">${t('VAT')}</th><th class="num">${t('Amount')}</th></tr></thead>
      <tbody>${inv.lines.map((l) => `<tr><td>${esc(l.description)}</td><td class="num">${num(l.qty, 3)}</td><td class="num">${price(l.unitPrice)}</td><td class="num">${num(l.vatRate, 0)}%</td><td class="num">${price(l.qty * l.unitPrice)}</td></tr>`).join('')}
      <tr><td colspan="4" class="num">${t('Total excl. VAT')}</td><td class="num">${price(inv.totals.net)}</td></tr>
      <tr><td colspan="4" class="num">${t('VAT')}</td><td class="num">${price(inv.totals.vat)}</td></tr>
      <tr><td colspan="4" class="num"><b>${t('Total incl. VAT')}</b></td><td class="num"><b>${price(inv.totals.gross)}</b></td></tr></tbody></table></div>
    ${inv.errors.length ? `<div class="callout bad">${inv.errors.map((e) => esc(t(e))).join('<br>')}</div>` : ''}
    <div class="edit-head">${t('Three-way match')} ${invChip(inv.match.status)}</div>
    ${inv.match.issues.length ? `<ul class="issues">${inv.match.issues.map((x) => `<li>${issueText(x)}</li>`).join('')}</ul>` : `<span class="down">${t('Ordered, delivered and invoiced amounts agree.')}</span>`}
    <div class="foot"><button type="button" class="btn" id="invXml">${t('View PINT AE XML')}</button>
      ${can('approved') ? `<button type="button" class="btn primary" data-set="approved">${t('Approve')}</button>` : ''}${can('paid') ? `<button type="button" class="btn primary" data-set="paid">${t('Mark as paid')}</button>` : ''}
      <button class="btn" value="cancel" formnovalidate>${t('Close')}</button></div>`, async () => {}, { wide: true });
  const form = $('#modalForm');
  form.querySelectorAll('[data-set]').forEach((b) => b.addEventListener('click', async () => {
    try { await api('POST', `/api/invoices/${inv.id}/${b.dataset.set}`); $('#modal').close(); toast(t('Saved')); render(); } catch (e) { toast(e.message, true); }
  }));
  $('#invXml', form).addEventListener('click', async () => {
    const { xml } = await api('GET', `/api/invoices/${inv.id}/xml`);
    modal(`<h2>${t('PINT AE XML')}</h2><p class="muted" style="margin:0">${t('UBL 2.1 invoice in the PINT AE layout. Your Accredited Service Provider validates and exchanges it.')}</p>
      <pre class="payload mono" id="xmlText">${esc(xml)}</pre>
      <div class="foot"><button class="btn" value="cancel" formnovalidate>${t('Close')}</button><button class="btn primary">${t('Copy to clipboard')}</button></div>`,
    async () => { try { await navigator.clipboard.writeText(xml); toast(t('Copied')); } catch { throw new Error(t('Copy is blocked here – select the text and copy it')); } }, { wide: true });
  });
}

views.invoices.bind = (root) => {
  root.querySelectorAll('[data-inv]').forEach((b) => b.addEventListener('click', () => invoiceModal(state.invoiceList.find((i) => i.id === b.dataset.inv))));
  $('#taxBtn', root).addEventListener('click', () => {
    const tax = state.einv.tax;
    modal(`<h2>${t('Tax details')}</h2>
      <label>${t('Tax Registration Number (TRN)')}<input name="trn" value="${esc(tax.trn)}" inputmode="numeric" maxlength="20" placeholder="100XXXXXXXXXXXX"></label>
      <label>${t('Legal name')}<input name="legalName" value="${esc(tax.legalName)}"></label>
      <div class="row"><label>${t('City')}<input name="city" value="${esc(tax.city)}"></label><label>${t('Accredited Service Provider')}<input name="asp" value="${esc(tax.asp)}" placeholder="${t('chosen from the Ministry’s list')}"></label></div>
      ${modalFoot('Save')}`, async (d) => { await api('PATCH', '/api/einvoicing/tax', d); toast(t('Saved')); });
  });
  $('#invImport', root).addEventListener('click', () => {
    modal(`<h2>${t('Import e-invoice (XML)')}</h2>
      <label class="btn">${t('Choose XML file')}<input type="file" id="xmlFile" accept=".xml,text/xml,application/xml" hidden></label>
      <textarea id="xmlPaste" name="xml" rows="10" class="mono" placeholder="&lt;Invoice …&gt;"></textarea>
      ${modalFoot('Import')}`, async (d) => {
      const inv = await api('POST', '/api/invoices/import', { xml: d.xml });
      toast(t('Invoice {n} imported – {s}', { n: inv.invoiceNumber, s: t(INV_STATUS[inv.status]?.[1] || inv.status) }));
    }, { wide: true });
    $('#xmlFile').addEventListener('change', async (e) => { $('#xmlPaste').value = await e.target.files[0].text(); });
  });
  $('#invSim', root)?.addEventListener('click', () => {
    modal(`<h2>${t('Simulate a supplier e-invoice')}</h2><p class="muted" style="margin:0">${t('Pretends the supplier sent a PINT AE invoice through an ASP for a delivered order, so you can see matching at work.')}</p>
      <label>${t('Delivered order')}<select name="poId">${state.receivedPOs.map((p) => `<option value="${p.id}">${esc(p.supplierName)} · ${esc(linesText(p.lines))}</option>`).join('')}</select></label>
      <label class="check"><input type="checkbox" name="change"> ${t('Supplier charged a different price on one line')}</label>
      ${modalFoot('Send invoice')}`, async (d) => { await api('POST', '/api/invoices/simulate', { poId: d.poId, withPriceChange: d.change === 'on' }); toast(t('E-invoice received')); });
  });
  $('#invNew', root).addEventListener('click', async () => {
    const pos = (await api('GET', '/api/purchase-orders')).filter((p) => p.status !== 'cancelled');
    modal(`<h2>${t('Record an invoice')}</h2>
      <label>${t('For order')}<select name="poId">${pos.map((p) => `<option value="${p.id}">${esc(p.supplierName)} · ${esc(linesText(p.lines))} · ${t(STATUS_LABEL[p.status] || p.status)}</option>`).join('')}</select></label>
      <div class="row"><label>${t('Invoice number')}<input name="invoiceNumber" required></label><label>${t('Invoice date')}<input name="issueDate" type="date" value="${new Date().toISOString().slice(0, 10)}"></label></div>
      <p class="muted" style="margin:0">${t('Lines are copied from the order; open the invoice afterwards to check it.')}</p>
      ${modalFoot('Save')}`, async (d) => { const inv = await api('POST', '/api/invoices', d); toast(t('Invoice {n} recorded – {s}', { n: inv.invoiceNumber, s: t(INV_STATUS[inv.status]?.[1] || inv.status) })); }, { wide: true });
  });
};
