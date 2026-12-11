'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/app');
const ramadan = require('../src/ramadan');
const einv = require('../src/einvoice');
const { parseCSV, rowsToDishes } = require('../src/menuimport');
const { createMenuPhotoReader } = require('../src/menuphoto');

const freshApp = (now = Date.parse('2026-12-11T08:00:00Z'), opts = {}) => createApp({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'muratab-')), now: () => now, ...opts });
const row = (app, b, i) => app.inventory(b).find((r) => r.ingredientId === i);

test('Ramadan dates come from the Umm al-Qura calendar and iftar/suhoor from the sun', () => {
  assert.deepEqual(ramadan.ramadanDates(Date.parse('2026-12-11T08:00:00Z')), { start: '2027-02-08', end: '2027-03-08', hijriYear: 1448 });
  const s = ramadan.status({ city: 'dubai' }, Date.parse('2027-03-01T08:00:00Z'));
  assert.equal(s.active, true);
  assert.equal(s.dayNumber, 22);
  assert.equal(s.daysLeft, 8);
  // Dubai, 1 March 2027: Fajr ≈ 05:25, Maghrib ≈ 18:22 in published timetables (allow a few minutes)
  const near = (hhmm, ref) => Math.abs(Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) - ref) <= 6;
  assert.ok(near(s.today.suhoorEnds, 5 * 60 + 25), s.today.suhoorEnds);
  assert.ok(near(s.today.iftar, 18 * 60 + 22), s.today.iftar);
  assert.equal(ramadan.status({ mode: 'off' }, Date.parse('2027-03-01T08:00:00Z')).active, false);
});

test('Ramadan mode raises the forecast, plans iftar prep and flags over-ordering', () => {
  const app = freshApp();
  assert.equal(app.ramadanStatus().active, false);
  assert.equal(app.ramadanStatus().daysUntil, 59);
  const before = row(app, 'downtown', 'beef-patty').avgDailyUsage;
  app.updateRamadan({ mode: 'on', uplift: 1.4 });
  assert.ok(Math.abs(row(app, 'downtown', 'beef-patty').avgDailyUsage - before * 1.4) < 0.01);
  const { plan } = app.ramadanPlan('downtown');
  assert.equal(plan.source, 'estimate');
  const iftar = plan.windows.find((w) => w.id === 'iftar');
  assert.ok(iftar.portions > plan.windows.find((w) => w.id === 'day').portions * 3);
  assert.ok(plan.dishes[0].beforeSunset > 0 && plan.ingredients.length > 0);
  assert.equal(plan.hourly.length, 24);
  const po = app.createPurchaseOrder({ branchId: 'downtown', supplierId: 'gulf-fresh', lines: [{ ingredientId: 'lettuce', qty: 250 }] });
  const lines = app.listPurchaseOrders('downtown').find((p) => p.id === po.id).lines;
  assert.equal(lines[0].warnings[0].code, 'SPOILS');
  assert.throws(() => app.updateRamadan({ city: 'atlantis' }), (e) => e.status === 400);
});

test('true profit per channel subtracts commission, fees and packaging', () => {
  const app = freshApp();
  const r = app.profitReport();
  assert.equal(r.exampleRates, true);
  const burger = r.dishes.find((d) => d.menuItemId === 'classic-burger');
  const dine = burger.byChannel.dine_in;
  const tal = burger.byChannel.talabat;
  assert.ok(tal.net < dine.net);
  assert.equal(tal.commission, 42 * 0.25);
  assert.ok(tal.matchDineInPrice > 42);
  // a 60% commission makes a cheap dish lose money
  const r2 = app.updateChannelCosts({ talabat: { commissionPct: 60, packagingPerItem: 5 } });
  assert.equal(r2.dishes.find((d) => d.menuItemId === 'fries').byChannel.talabat.losing, true);
  assert.equal(r2.exampleRates, false);
  const tChan = r2.channels.find((c) => c.id === 'talabat');
  assert.ok(tChan.orders > 0 && tChan.netPerOrder < r2.channels.find((c) => c.id === 'dine_in').netPerOrder);
  assert.throws(() => app.updateChannelCosts({ talabat: { commissionPct: 90 } }), (e) => e.status === 400);
});

test('quick setup: CSV menu import with Arabic headers, recipes and updates', () => {
  const app = freshApp();
  const csv = 'الطبق,القسم,السعر,المكونات\n"Lamb Machboos",Mains,"55","Rice 0.2; Onion 30g"\nKarak Tea,Drinks,8,\nNo Price Dish,Mains,,\n';
  const rows = parseCSV(csv);
  assert.equal(rows.length, 3);
  const res = app.importMenu({ rows });
  assert.equal(res.imported, 2);
  assert.equal(res.skipped[0].reason, 'no price');
  const lamb = app.menu().find((m) => m.name === 'Lamb Machboos');
  assert.deepEqual(lamb.recipe, [{ ingredientId: 'rice', qty: 0.2 }, { ingredientId: 'onion', qty: 0.03 }]);
  assert.equal(res.withoutRecipe, 1);
  assert.equal(app.importMenu({ rows: [{ name: 'Karak Tea', price: '9' }] }).updated, 1);
  assert.equal(app.menu().find((m) => m.name === 'Karak Tea').price, 9);
  const ing = app.importIngredients({ rows: parseCSV('name;unit;qty;barcode\nDates;kg;12;6291000099999\n'), branchId: 'marina' });
  assert.equal(ing.created, 1);
  assert.equal(row(app, 'marina', 'dates').qty, 12);
  assert.equal(app.ingredients().find((i) => i.id === 'dates').barcode, '6291000099999');
});

test('menu photos are read with Claude on the server, and refused without a key', async () => {
  const app = freshApp();
  await assert.rejects(app.readMenuPhoto({ image: 'data:image/png;base64,AAAA' }), (e) => e.status === 501);
  let sent;
  const fakeFetch = async (url, init) => {
    sent = { url, body: JSON.parse(init.body), headers: init.headers };
    return { ok: true, json: async () => ({ content: [{ type: 'text', text: 'Here you go: [{"name":"Hummus","category":"Mezze","price":22,"description":""}]' }] }) };
  };
  const withKey = freshApp(undefined, { menuPhotoReader: createMenuPhotoReader({ apiKey: 'test-key', fetchImpl: fakeFetch }) });
  const r = await withKey.readMenuPhoto({ image: 'data:image/jpeg;base64,/9j/AAAA' });
  assert.equal(sent.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(sent.headers['x-api-key'], 'test-key');
  assert.equal(sent.body.messages[0].content[0].source.media_type, 'image/jpeg');
  assert.equal(r.preview.dishes[0].name, 'Hummus');
  assert.equal(r.preview.dishes[0].price, 22);
});

test('stock counts apply once, even when a phone retries after losing Wi-Fi', () => {
  const app = freshApp();
  const counts = [{ ingredientId: 'tomato', countedQty: 7 }, { ingredientId: 'onion', countedQty: 3.5 }];
  const first = app.submitCount('marina', { countId: 'cnt-phone-1', counts, countedBy: 'Ravi' });
  assert.equal(first.lines, 2);
  assert.equal(row(app, 'marina', 'tomato').qty, 7);
  app.adjustStock('marina', { ingredientId: 'tomato', delta: -1 });
  const again = app.submitCount('marina', { countId: 'cnt-phone-1', counts });
  assert.equal(again.duplicate, true);
  assert.equal(row(app, 'marina', 'tomato').qty, 6); // the retry did not overwrite later changes
  assert.ok(app.ingredients().every((i) => /^\d{13}$/.test(i.barcode)));
  assert.throws(() => app.saveIngredient('onion', { name: 'Onion', unit: 'kg', category: 'Produce', shelfLifeDays: 30, barcode: app.ingredients()[0].barcode }), (e) => e.status === 409);
});

test('e-invoices: PINT AE XML round-trip, VAT, TRN checks and three-way matching', () => {
  const app = freshApp();
  const list = app.listInvoices();
  assert.equal(list.length, 2);
  assert.equal(list.find((i) => i.supplierId === 'gulf-fresh').status, 'matched');
  const changed = list.find((i) => i.supplierId === 'prime-meats');
  assert.equal(changed.status, 'discrepancy');
  assert.equal(changed.match.issues[0].code, 'PRICE');
  const { xml } = app.invoiceXml(changed.id);
  assert.match(xml, /<cbc:CustomizationID>urn:peppol:pint:billing-1@ae-1<\/cbc:CustomizationID>/);
  const back = einv.fromUBL(xml);
  assert.equal(back.supplier.trn, '100623456700003');
  assert.equal(back.buyer.trn, '100234567800003');
  assert.equal(einv.totals(back.lines).vat, Math.round(back.lines[0].qty * back.lines[0].unitPrice * 5) / 100);
  assert.throws(() => app.importInvoiceXml(xml), (e) => e.status === 409); // same invoice twice
  assert.throws(() => app.setInvoiceStatus(changed.id, 'paid'), (e) => e.status === 409);
  app.setInvoiceStatus(changed.id, 'approved');
  assert.equal(app.setInvoiceStatus(changed.id, 'paid').status, 'paid');
  assert.throws(() => app.updateTax({ trn: '12345' }), (e) => e.status === 400);
  const ready = app.einvoiceReadiness();
  assert.equal(ready.checks.find((c) => c.id === 'asp').ok, false);
  assert.equal(app.updateTax({ asp: 'Example ASP' }).ready, true);
  assert.throws(() => einv.fromUBL('<Order/>'), (e) => e.status === 400);
  const po = app.createPurchaseOrder({ branchId: 'downtown', supplierId: 'al-noor-dairy', lines: [{ ingredientId: 'cream', qty: 10 }] });
  const manual = app.createInvoice({ poId: po.id, invoiceNumber: 'AN-1001' });
  assert.equal(manual.match.issues[0].code, 'NOT_RECEIVED');
});

test('order history can be searched by customer name, phone, order number, app code and table', () => {
  const app = freshApp();
  const all = (q) => app.hub.listOrders({ q, limit: 500 });
  const aisha = all('mariam');
  assert.ok(aisha.length >= 4 && aisha.every((o) => o.customer.name === 'Mariam Al Suwaidi'));
  assert.equal(all('Suwaidi Mariam').length, aisha.length); // word order doesn't matter
  assert.equal(all('050 123 4567').length, aisha.length); // local format matches +971 numbers
  assert.equal(all('4567').length, aisha.length); // last digits are enough
  const one = aisha[0];
  assert.deepEqual(all(`#${one.number}`).map((o) => o.id), [one.id]);
  const coded = app.hub.listOrders({ channel: 'talabat', q: 'T4001', limit: 500 });
  assert.ok(coded.length > 0 && coded.every((o) => o.external.code.startsWith('T4001')));
  assert.ok(all('t3').some((o) => o.tableId === 'downtown-t3'));
  assert.equal(all('nobody by this name').length, 0);
  // search respects the location filter
  assert.ok(app.hub.listOrders({ q: 'mariam', branchId: 'marina', limit: 500 }).every((o) => o.branchId === 'marina'));
});
