'use strict';
const { HttpError, DAY_MS, round, uid, assert } = require('./util');
const { Ledger, HQ, generateKeyPair } = require('./blockchain');
const inv = require('./inventory');
const { buildSeedData } = require('./seed');
const { createPriceFeed, simulatedSource, httpSource } = require('./prices');
const { defaultStorage } = require('./storage');
const { createOrderHub } = require('./orders');
const { createProfileService, VENUES } = require('./profile');
const { CHANNELS, DEFAULT_CHANNEL_CONFIG, simulatedTransport } = require('./integrations');
const ramadan = require('./ramadan');
const profit = require('./profit');
const einv = require('./einvoice');
const menuImport = require('./menuimport');

const OPEN_PO = ['draft', 'sent'];

function createApp({
  dataDir,
  storage = defaultStorage(dataDir),
  now = () => Date.now(),
  livePrices = false,
  priceFeedUrl,
  priceIntervalMs = 5000,
  onPriceTick = () => {},
  transport = simulatedTransport, // how platform calls (Talabat etc.) are sent; the server passes a real one
  webhookSecrets = {}, // per-channel shared secrets the server checks on incoming webhooks
  rand = Math.random,
  menuPhotoReader = null, // async (dataUrl) -> rows; the server sets this up when ANTHROPIC_API_KEY is present
  support = {}, // { whatsapp: '+9715…', hours: '…' } – the platform's support line
} = {}) {
  let db;
  let keys;
  let ledger;

  const iso = () => new Date(now()).toISOString();

  function save() {
    db.chain = ledger.chain;
    storage.saveDb(db);
  }

  function load() {
    const stored = storage.load();
    if (stored) {
      ({ db, keys } = stored);
      ledger = new Ledger(db.chain, db.hqPublicKey);
    } else {
      reseed();
    }
  }

  function reset() {
    reseed();
    feed.reset();
    feed.warmup();
    return overview();
  }

  function reseed() {
    db = buildSeedData(now());
    keys = { hq: generateKeyPair(), branches: {} };
    for (const b of db.branches) keys.branches[b.id] = generateKeyPair();
    db.hqPublicKey = keys.hq.publicKey;
    const t0 = new Date(now() - 15 * DAY_MS).toISOString();
    ledger = Ledger.create({
      hqKeys: keys.hq,
      members: db.branches.map((b) => ({ branchId: b.id, name: b.name, publicKey: keys.branches[b.id].publicKey })),
      timestamp: t0,
    });
    storage.saveKeys(keys);
    save();
    seedActivity();
  }

  /** A little ledger + purchasing history so every state is visible in the demo. */
  function seedActivity() {
    const t = dispatchTransfer({ branchId: 'marina', toBranchId: 'downtown', lines: [{ ingredientId: 'cheddar', qty: 2 }], note: 'Weekend top-up' });
    receiveTransfer(t.id, { branchId: 'downtown' });
    dispatchTransfer({ branchId: 'airport', toBranchId: 'marina', lines: [{ ingredientId: 'flour', qty: 10 }], note: 'Surplus flour' });
    requestTransfer({ branchId: 'downtown', fromBranchId: 'marina', lines: [{ ingredientId: 'salmon', qty: 1.5 }], note: 'Dinner rush' });
    const po = createPurchaseOrder({ branchId: 'downtown', supplierId: 'al-noor-dairy', lines: [{ ingredientId: 'mozzarella', qty: 20 }] });
    sendPurchaseOrder(po.id);
    // Live orders, so the kitchen board and tables start in a realistic state.
    const table = (label) => db.branches.find((b) => b.id === 'downtown').tables.find((x) => x.label === label).id;
    const dine = hub.placeOrder('downtown', { channel: 'dine_in', tableId: table('T3'), items: [{ menuItemId: 'classic-burger', qty: 2 }, { menuItemId: 'fries', qty: 2 }] });
    hub.transition(dine.id, 'start');
    hub.placeOrder('downtown', { channel: 'dine_in', tableId: table('T7'), items: [{ menuItemId: 'margherita', qty: 1 }, { menuItemId: 'garden-salad', qty: 2 }], notes: 'Birthday table' });
    hub.placeOrder('downtown', { channel: 'takeaway', customer: { name: 'Hamad' }, items: [{ menuItemId: 'chicken-bowl', qty: 1 }] });
    const dr = hub.simulateExternal('deliveroo', 'downtown').order;
    if (dr.status === 'accepted') hub.transition(dr.id, 'ready');
    hub.simulateExternal('talabat', 'downtown');
    hub.simulateExternal('talabat', 'marina');
    // supplier e-invoices: one that matches its delivery, one with a price change to review
    for (const [sid, ing, qty, change] of [['gulf-fresh', 'tomato', 30, false], ['prime-meats', 'chicken-breast', 15, true]]) {
      const p = createPurchaseOrder({ branchId: 'marina', supplierId: sid, lines: [{ ingredientId: ing, qty }] });
      sendPurchaseOrder(p.id);
      receivePurchaseOrder(p.id);
      simulateSupplierInvoice(p.id, { withPriceChange: change });
    }
  }

  // ---------- lookups ----------
  const branch = (id) => {
    const b = db.branches.find((x) => x.id === id);
    assert(b, 404, `Unknown branch: ${id}`);
    return b;
  };
  const ingredient = (id) => {
    const i = db.ingredients.find((x) => x.id === id);
    assert(i, 400, `Unknown ingredient: ${id}`);
    return i;
  };
  const supplier = (id) => {
    const s = db.suppliers.find((x) => x.id === id);
    assert(s, 404, `Unknown supplier: ${id}`);
    return s;
  };
  const purchaseOrder = (id) => {
    const p = db.purchaseOrders.find((x) => x.id === id);
    assert(p, 404, `Unknown purchase order: ${id}`);
    return p;
  };
  const stockOf = (branchId) => (db.stock[branchId] ||= {});

  function normaliseLines(lines) {
    assert(Array.isArray(lines) && lines.length > 0, 400, 'At least one line is required');
    const merged = new Map();
    for (const l of lines) {
      ingredient(l.ingredientId);
      const qty = Number(l.qty);
      assert(Number.isFinite(qty) && qty > 0, 400, `Quantity for ${l.ingredientId} must be positive`);
      merged.set(l.ingredientId, round((merged.get(l.ingredientId) || 0) + qty, 3));
    }
    return [...merged].map(([ingredientId, qty]) => ({ ingredientId, qty }));
  }

  function requireStock(branchId, lines) {
    const stock = stockOf(branchId);
    const shortages = lines
      .filter((l) => (stock[l.ingredientId] || 0) + 1e-9 < l.qty)
      .map((l) => ({ ingredientId: l.ingredientId, needed: l.qty, available: round(stock[l.ingredientId] || 0, 3) }));
    assert(shortages.length === 0, 409, 'Insufficient stock', { shortages });
  }

  function moveStock(branchId, lines, sign) {
    const stock = stockOf(branchId);
    for (const l of lines) stock[l.ingredientId] = round((stock[l.ingredientId] || 0) + sign * l.qty, 3);
  }

  // ---------- inventory ----------
  function incomingFor(branchId) {
    const incoming = {};
    const add = (id, q) => (incoming[id] = (incoming[id] || 0) + q);
    for (const po of db.purchaseOrders) {
      if (po.branchId === branchId && OPEN_PO.includes(po.status)) po.lines.forEach((l) => add(l.ingredientId, l.qty));
    }
    for (const t of ledger.transfers()) {
      if (t.toBranchId === branchId && t.status === 'in_transit') t.lines.forEach((l) => add(l.ingredientId, l.qty));
    }
    return incoming;
  }

  function inventory(branchId) {
    branch(branchId);
    const rs = ramadanStatus();
    return inv.branchReport({ db, branchId, now: now(), incoming: incomingFor(branchId), demandFactor: rs.active ? rs.settings.uplift : 1 });
  }

  // ---------- Ramadan mode ----------
  const ramadanStatus = () => ramadan.status(db.profile?.ramadan, now());

  function updateRamadan(body = {}) {
    const cur = { ...ramadan.DEFAULTS(), ...(db.profile.ramadan || {}) };
    if (body.mode !== undefined) { assert(['auto', 'on', 'off'].includes(body.mode), 400, 'Unknown Ramadan mode'); cur.mode = body.mode; }
    if (body.city !== undefined) { assert(ramadan.CITIES[body.city], 400, 'Unknown city'); cur.city = body.city; }
    if (body.uplift !== undefined) cur.uplift = round(number(body.uplift, 'Ramadan demand', { min: 0.5, max: 3 }), 2);
    if (body.shares) {
      for (const k of Object.keys(cur.shares)) if (body.shares[k] !== undefined) cur.shares[k] = number(body.shares[k], 'Share', { min: 0, max: 1 });
    }
    for (const k of ['startOverride', 'endOverride']) {
      if (body[k] !== undefined) {
        assert(body[k] === '' || /^\d{4}-\d{2}-\d{2}$/.test(body[k]), 400, 'Dates must look like 2027-02-08');
        cur[k] = body[k];
      }
    }
    db.profile.ramadan = cur;
    save();
    return ramadanStatus();
  }

  function ramadanPlan(branchId) {
    branch(branchId);
    const st = ramadanStatus();
    return { status: st, plan: ramadan.plan({ st, menu: db.menu, orders: db.orders, branchId, stock: stockOf(branchId), nowMs: now() }) };
  }

  /** Purchase lines that would likely spoil, or outlast Ramadan's extra demand. */
  function withWarnings(po) {
    if (!OPEN_PO.includes(po.status)) return po;
    const st = ramadanStatus();
    const rows = new Map(inventory(po.branchId).map((r) => [r.ingredientId, r]));
    return {
      ...po,
      lines: po.lines.map((l) => {
        const r = rows.get(l.ingredientId);
        const ing = db.ingredients.find((i) => i.id === l.ingredientId);
        if (!r || !ing) return l;
        // this PO is already inside r.incoming, so don't count it twice
        const w = ramadan.overOrderWarnings({ qty: l.qty, onHand: r.qty, incoming: Math.max(0, r.incoming - l.qty), usage: r.avgDailyUsage, shelfLifeDays: ing.shelfLifeDays, st });
        return w.length ? { ...l, warnings: w } : l;
      }),
    };
  }

  function adjustStock(branchId, { ingredientId, countedQty, delta, reason = 'manual' }) {
    branch(branchId);
    ingredient(ingredientId);
    const stock = stockOf(branchId);
    const before = stock[ingredientId] || 0;
    let after;
    if (countedQty !== undefined) after = Number(countedQty);
    else after = before + Number(delta);
    assert(Number.isFinite(after) && after >= 0, 400, 'Resulting quantity must be a non-negative number');
    stock[ingredientId] = round(after, 3);
    const entry = { id: uid('adj'), branchId, ingredientId, before, after: stock[ingredientId], reason, at: iso() };
    db.adjustments.push(entry);
    hub.syncAvailability(branchId);
    save();
    return entry;
  }

  function updateSettings(branchId, settings) {
    const b = branch(branchId);
    for (const k of ['safetyDays', 'targetDays', 'maxDays']) {
      if (settings[k] !== undefined) {
        const v = Number(settings[k]);
        assert(Number.isFinite(v) && v >= 0, 400, `${k} must be a non-negative number`);
        b.settings[k] = v;
      }
    }
    save();
    return b;
  }

  // ---------- orders (see orders.js for the full lifecycle) ----------
  const placeOrder = (branchId, body) => hub.placeOrder(branchId, body);
  const listOrders = (branchId, limit = 25) => hub.listOrders({ branchId, limit });

  function menuAvailability(branchId) {
    branch(branchId);
    return inv.menuAvailability(db.menu, stockOf(branchId));
  }

  // ---------- suppliers & purchase orders ----------
  function updateSupplier(id, patch) {
    const s = supplier(id);
    if (patch.trusted !== undefined) s.trusted = Boolean(patch.trusted);
    save();
    return s;
  }

  function createPurchaseOrder({ branchId, supplierId, lines, auto = false }) {
    branch(branchId);
    const s = supplier(supplierId);
    assert(s.trusted, 403, `${s.name} is not a trusted supplier`);
    const clean = normaliseLines(lines).map((l) => {
      const item = s.catalog.find((c) => c.ingredientId === l.ingredientId);
      assert(item, 400, `${s.name} does not supply ${l.ingredientId}`);
      return { ...l, unitPrice: item.unitPrice, leadTimeDays: item.leadTimeDays };
    });
    const po = {
      id: uid('po'),
      branchId,
      supplierId,
      supplierName: s.name,
      lines: clean,
      total: round(clean.reduce((sum, l) => sum + l.qty * l.unitPrice, 0), 2),
      status: 'draft',
      auto,
      createdAt: iso(),
    };
    db.purchaseOrders.push(po);
    save();
    return po;
  }

  /** Create draft POs (one per trusted supplier) for everything below its reorder point. */
  function autoReplenish(branchId) {
    const bySupplier = new Map();
    for (const r of inventory(branchId)) {
      if (r.recommendedOrderQty > 0 && r.supplier) {
        if (!bySupplier.has(r.supplier.id)) bySupplier.set(r.supplier.id, []);
        bySupplier.get(r.supplier.id).push({ ingredientId: r.ingredientId, qty: r.recommendedOrderQty });
      }
    }
    return [...bySupplier].map(([supplierId, lines]) => withWarnings(createPurchaseOrder({ branchId, supplierId, lines, auto: true })));
  }

  /**
   * Transmit a PO to the supplier. This simulates the supplier integration; in
   * production this is where an EDI / API adapter per supplier would be called.
   */
  function sendPurchaseOrder(id) {
    const po = purchaseOrder(id);
    assert(po.status === 'draft', 409, `Purchase order is ${po.status}`);
    const s = supplier(po.supplierId);
    assert(s.trusted, 403, `${s.name} is no longer a trusted supplier`);
    const lead = Math.max(...po.lines.map((l) => l.leadTimeDays));
    po.status = 'sent';
    po.sentAt = iso();
    po.expectedAt = new Date(now() + lead * DAY_MS).toISOString();
    po.confirmation = `${s.id.slice(0, 3).toUpperCase()}-${uid('').slice(1).toUpperCase()}`;
    save();
    return po;
  }

  function receivePurchaseOrder(id) {
    const po = purchaseOrder(id);
    assert(po.status === 'sent', 409, `Only sent purchase orders can be received (this one is ${po.status})`);
    moveStock(po.branchId, po.lines, +1);
    po.status = 'received';
    po.receivedAt = iso();
    hub.syncAvailability(po.branchId);
    save();
    return po;
  }

  function cancelPurchaseOrder(id) {
    const po = purchaseOrder(id);
    assert(OPEN_PO.includes(po.status), 409, `Purchase order is already ${po.status}`);
    po.status = 'cancelled';
    po.cancelledAt = iso();
    save();
    return po;
  }

  function listPurchaseOrders(branchId) {
    return db.purchaseOrders.filter((p) => !branchId || p.branchId === branchId).slice().reverse().map(withWarnings);
  }

  // ---------- inter-branch transfers (on the ledger) ----------
  function signAs(branchId, tx) {
    branch(branchId);
    try {
      return ledger.append(tx, branchId, keys.branches[branchId].privateKey, iso());
    } catch (e) {
      throw new HttpError(e.status || 400, e.message);
    }
  }

  const transfer = (id) => {
    const t = ledger.getTransfer(id);
    assert(t, 404, `Unknown transfer: ${id}`);
    return t;
  };

  /** Receiving branch asks another branch for stock. No stock moves yet. */
  function requestTransfer({ branchId, fromBranchId, lines, note }) {
    branch(fromBranchId);
    assert(branchId !== fromBranchId, 400, 'Cannot request stock from yourself');
    const transferId = uid('trf');
    signAs(branchId, { type: 'TRANSFER_REQUEST', payload: { transferId, fromBranchId, toBranchId: branchId, lines: normaliseLines(lines), note } });
    save();
    return transfer(transferId);
  }

  /** Sending branch ships stock (new, or fulfilling a request). Stock leaves the sender now. */
  function dispatchTransfer({ branchId, toBranchId, lines, note, transferId }) {
    let existing;
    if (transferId) {
      existing = transfer(transferId);
      assert(existing.fromBranchId === branchId, 403, 'Only the asked branch can fulfil this request');
      toBranchId = existing.toBranchId;
      lines = lines || existing.lines;
    }
    branch(toBranchId);
    assert(branchId !== toBranchId, 400, 'Cannot send stock to yourself');
    const clean = normaliseLines(lines);
    requireStock(branchId, clean);
    const id = transferId || uid('trf');
    signAs(branchId, { type: 'TRANSFER_DISPATCH', payload: { transferId: id, fromBranchId: branchId, toBranchId, lines: clean, note: note ?? existing?.note } });
    moveStock(branchId, clean, -1);
    save();
    return transfer(id);
  }

  /** Receiving branch confirms arrival. Stock is added to the receiver. */
  function receiveTransfer(id, { branchId }) {
    const t = transfer(id);
    assert(t.toBranchId === branchId, 403, 'Only the receiving branch can confirm receipt');
    signAs(branchId, { type: 'TRANSFER_RECEIVE', payload: { transferId: id, lines: t.lines } });
    moveStock(branchId, t.lines, +1);
    hub.syncAvailability(branchId);
    save();
    return transfer(id);
  }

  function rejectTransfer(id, { branchId, reason }) {
    assert(transfer(id).fromBranchId === branchId, 403, 'Only the asked branch can reject');
    signAs(branchId, { type: 'TRANSFER_REJECT', payload: { transferId: id, reason } });
    save();
    return transfer(id);
  }

  function cancelTransfer(id, { branchId }) {
    assert(transfer(id).toBranchId === branchId, 403, 'Only the requesting branch can cancel');
    signAs(branchId, { type: 'TRANSFER_CANCEL', payload: { transferId: id } });
    save();
    return transfer(id);
  }

  function listTransfers(branchId) {
    return ledger
      .transfers()
      .filter((t) => !branchId || t.fromBranchId === branchId || t.toBranchId === branchId)
      .reverse();
  }

  function allReports() {
    return Object.fromEntries(db.branches.map((b) => [b.id, inventory(b.id)]));
  }

  function suggestions() {
    return inv.transferSuggestions(allReports());
  }

  function ledgerBlocks() {
    return ledger.chain.slice().reverse();
  }

  // ---------- editable master data (menu, ingredients, suppliers, branches) ----------
  const slug = (v) => String(v || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'item';
  function uniqueId(list, name) {
    const base = slug(name);
    let id = base;
    for (let n = 2; list.some((x) => x.id === id); n++) id = `${base}-${n}`;
    return id;
  }
  function text(v, field, { required = true, max = 80 } = {}) {
    const out = String(v ?? '').trim();
    assert(!required || out, 400, `${field} is required`);
    assert(out.length <= max, 400, `${field} must be at most ${max} characters`);
    return out;
  }
  function number(v, field, { min = 0, max = Infinity, gt = false } = {}) {
    const n = Number(v);
    assert(v !== '' && v !== null && Number.isFinite(n) && (gt ? n > min : n >= min) && n <= max, 400,
      `${field} must be a number ${gt ? '>' : '≥'} ${min}${max !== Infinity ? ` and ≤ ${max}` : ''}`);
    return n;
  }
  const find404 = (list, id, what) => {
    const x = list.find((i) => i.id === id);
    assert(x, 404, `Unknown ${what}: ${id}`);
    return x;
  };
  const openTransfersWith = (ingredientId) =>
    ledger.transfers().some((t) => ['requested', 'in_transit'].includes(t.status) && t.lines.some((l) => l.ingredientId === ingredientId));

  function saveIngredient(id, body = {}) {
    const data = {
      name: text(body.name, 'Name'),
      unit: text(body.unit, 'Unit', { max: 12 }),
      category: text(body.category, 'Category', { max: 40 }),
      shelfLifeDays: number(body.shelfLifeDays, 'Shelf life (days)', { min: 0, gt: true }),
    };
    if (body.barcode !== undefined) {
      const code = String(body.barcode || '').replace(/\s/g, '');
      assert(code === '' || /^[\w-]{4,64}$/.test(code), 400, 'Barcode can only contain letters, digits and dashes');
      const clash = code && db.ingredients.find((i) => i.barcode === code && i.id !== id);
      assert(!clash, 409, `That barcode already belongs to ${clash?.name}`);
      data.barcode = code;
    }
    if (id) {
      const ing = find404(db.ingredients, id, 'ingredient');
      Object.assign(ing, data);
      save();
      return ing;
    }
    const ing = { id: uniqueId(db.ingredients, data.name), ...data };
    db.ingredients.push(ing);
    for (const b of db.branches) stockOf(b.id)[ing.id] = 0;
    save();
    return ing;
  }

  function deleteIngredient(id) {
    find404(db.ingredients, id, 'ingredient');
    const usedIn = db.menu.filter((m) => m.recipe.some((r) => r.ingredientId === id)).map((m) => m.name);
    assert(!usedIn.length, 409, `Still used in: ${usedIn.join(', ')}. Remove it from those recipes first.`);
    assert(!db.purchaseOrders.some((p) => OPEN_PO.includes(p.status) && p.lines.some((l) => l.ingredientId === id)), 409,
      'There are open purchase orders for this ingredient');
    assert(!openTransfersWith(id), 409, 'There are open transfers for this ingredient');
    db.ingredients = db.ingredients.filter((i) => i.id !== id);
    for (const s of db.suppliers) s.catalog = s.catalog.filter((c) => c.ingredientId !== id);
    for (const b of Object.keys(db.stock)) delete db.stock[b][id];
    save();
    return { deleted: id };
  }

  function cleanRecipe(recipe) {
    // A recipe can be empty for now (e.g. a dish imported from a spreadsheet); stock just isn't tracked for it until one is added.
    if (recipe === undefined || recipe === null) return [];
    assert(Array.isArray(recipe), 400, 'Recipe must be a list');
    const merged = new Map();
    for (const r of recipe) {
      ingredient(r.ingredientId);
      merged.set(r.ingredientId, round((merged.get(r.ingredientId) || 0) + number(r.qty, `Quantity of ${r.ingredientId}`, { gt: true }), 4));
    }
    return [...merged].map(([ingredientId, qty]) => ({ ingredientId, qty }));
  }

  function saveMenuItem(id, body = {}) {
    const data = {
      name: text(body.name, 'Dish name'),
      price: round(number(body.price, 'Price'), 2),
      recipe: cleanRecipe(body.recipe),
      category: text(body.category || 'Mains', 'Category', { max: 40 }),
      description: text(body.description, 'Description', { required: false, max: 200 }),
      popular: Boolean(body.popular),
    };
    if (body.channels !== undefined) {
      assert(Array.isArray(body.channels) && body.channels.every((c) => CHANNELS[c]), 400, 'Unknown ordering channel');
      data.channels = body.channels;
    }
    if (body.externalCodes !== undefined) {
      data.externalCodes = {};
      for (const [c, code] of Object.entries(body.externalCodes || {})) {
        assert(CHANNELS[c], 400, `Unknown ordering channel: ${c}`);
        const v = text(code, 'Platform item code', { required: false, max: 60 });
        if (v) data.externalCodes[c] = v;
      }
    }
    if (id) {
      const m = find404(db.menu, id, 'menu item');
      Object.assign(m, data);
      save();
      return m;
    }
    const m = { id: uniqueId(db.menu, data.name), ...data };
    db.menu.push(m);
    save();
    return m;
  }

  function deleteMenuItem(id) {
    find404(db.menu, id, 'menu item');
    db.menu = db.menu.filter((m) => m.id !== id);
    save();
    return { deleted: id };
  }

  function cleanCatalog(catalog = [], existing = []) {
    assert(Array.isArray(catalog), 400, 'Catalog must be a list');
    const seen = new Set();
    return catalog.map((c) => {
      ingredient(c.ingredientId);
      assert(!seen.has(c.ingredientId), 400, `${ingName(c.ingredientId)} is listed twice`);
      seen.add(c.ingredientId);
      const listPrice = round(number(c.unitPrice, `Price of ${ingName(c.ingredientId)}`, { gt: true }), 2);
      const prev = existing.find((x) => x.ingredientId === c.ingredientId);
      // Editing the list price resets the live quote to it; otherwise keep the live price running.
      const unchanged = prev && (prev.basePrice ?? prev.unitPrice) === listPrice;
      return {
        ingredientId: c.ingredientId,
        unitPrice: unchanged ? prev.unitPrice : listPrice,
        basePrice: listPrice,
        leadTimeDays: number(c.leadTimeDays, 'Lead time (days)'),
        minOrderQty: number(c.minOrderQty ?? 0, 'Minimum order'),
      };
    });
  }
  const ingName = (id) => db.ingredients.find((i) => i.id === id)?.name || id;

  function saveSupplier(id, body = {}) {
    const existing = id ? find404(db.suppliers, id, 'supplier') : null;
    const data = {
      name: text(body.name, 'Supplier name'),
      contact: text(body.contact, 'Contact', { required: false, max: 120 }),
      rating: round(number(body.rating ?? 0, 'Rating', { max: 5 }), 1),
      onTimeRate: round(number(body.onTimeRate ?? 0.9, 'On-time rate', { max: 1 }), 3),
      trusted: Boolean(body.trusted),
      catalog: cleanCatalog(body.catalog, existing?.catalog),
      trn: einv.cleanTRN(body.trn ?? existing?.trn ?? ''),
      legalName: text(body.legalName ?? existing?.legalName ?? '', 'Legal name', { required: false, max: 120 }),
    };
    assert(data.trn === '' || einv.validTRN(data.trn), 400, 'A supplier TRN has 15 digits');
    if (existing) {
      Object.assign(existing, data);
      save();
      return existing;
    }
    const s = { id: uniqueId(db.suppliers, data.name), ...data };
    db.suppliers.push(s);
    save();
    return s;
  }

  function deleteSupplier(id) {
    find404(db.suppliers, id, 'supplier');
    assert(!db.purchaseOrders.some((p) => p.supplierId === id && OPEN_PO.includes(p.status)), 409,
      'This supplier has open purchase orders. Receive or cancel them first.');
    db.suppliers = db.suppliers.filter((s) => s.id !== id);
    save();
    return { deleted: id };
  }

  /** New branches get their own signing key and are admitted to the ledger by HQ. */
  function createBranch(body = {}) {
    const name = text(body.name, 'Branch name', { max: 60 });
    const location = text(body.location, 'Location', { required: false, max: 80 });
    const id = uniqueId([...db.branches, ...[...ledger.state.members.keys()].map((k) => ({ id: k }))], name);
    keys.branches[id] = generateKeyPair();
    storage.saveKeys(keys);
    ledger.append({ type: 'MEMBER_ADD', payload: { members: [{ branchId: id, name, publicKey: keys.branches[id].publicKey }] } }, HQ, keys.hq.privateKey, iso());
    const b = { id, name, location, settings: { safetyDays: 2, targetDays: 5, maxDays: 14 } };
    db.branches.push(b);
    db.stock[id] = Object.fromEntries(db.ingredients.map((i) => [i.id, 0]));
    save();
    return b;
  }

  function updateBranch(id, body = {}) {
    const b = branch(id);
    if (body.name !== undefined) b.name = text(body.name, 'Branch name', { max: 60 });
    if (body.location !== undefined) b.location = text(body.location, 'Location', { required: false, max: 80 });
    if (body.phone !== undefined) b.phone = text(body.phone, 'Phone', { required: false, max: 30 });
    if (body.hours !== undefined) b.hours = text(body.hours, 'Opening hours', { required: false, max: 60 });
    if (body.venue !== undefined) {
      assert(body.venue === '' || VENUES.includes(body.venue), 400, 'Unknown look');
      b.venue = body.venue;
    }
    save();
    return b;
  }

  /** Close a location. HQ records the removal on the ledger; its history stays verifiable. */
  function deleteBranch(id) {
    const b = branch(id);
    assert(db.branches.length > 1, 409, 'A restaurant needs at least one location');
    assert(!ledger.transfers().some((t) => (t.fromBranchId === id || t.toBranchId === id) && ['requested', 'in_transit'].includes(t.status)), 409,
      `${b.name} has transfers in progress – finish or cancel them first`);
    assert(!db.purchaseOrders.some((p) => p.branchId === id && OPEN_PO.includes(p.status)), 409, `${b.name} has open purchase orders – receive or cancel them first`);
    assert(!db.orders.some((o) => o.branchId === id && hub.ACTIVE.includes(o.status)), 409, `${b.name} has orders in the kitchen – complete them first`);
    ledger.append({ type: 'MEMBER_REMOVE', payload: { branchId: id } }, HQ, keys.hq.privateKey, iso());
    db.branches = db.branches.filter((x) => x.id !== id);
    delete db.stock[id];
    for (const c of Object.values(db.channels || {})) if (c.storeIds) delete c.storeIds[id];
    save();
    return { deleted: id };
  }

  function updateMeta(body = {}) {
    if (body.chainName !== undefined) db.meta.chainName = text(body.chainName, 'Business name', { max: 80 });
    if (body.currency !== undefined) db.meta.currency = text(body.currency, 'Currency', { max: 6 }).toUpperCase();
    save();
    return db.meta;
  }

  // ---------- export / import (work on a draft data set, share it, load it back) ----------
  const DATA_KEYS = ['meta', 'profile', 'branches', 'ingredients', 'menu', 'suppliers', 'stock', 'orders', 'adjustments', 'purchaseOrders', 'equipment', 'channels'];

  function exportData() {
    return {
      format: 'muratab/v1',
      exportedAt: iso(),
      data: Object.fromEntries(DATA_KEYS.map((k) => [k, db[k]])),
      ledger: ledger.chain, // for reference; signatures cannot be re-used without the original keys
    };
  }

  function importData(file = {}) {
    const d = file.data || file;
    for (const k of ['branches', 'ingredients', 'menu', 'suppliers']) assert(Array.isArray(d[k]), 400, `Import is missing "${k}"`);
    assert(d.branches.length > 0, 400, 'Import needs at least one branch');
    const ingIds = new Set(d.ingredients.map((i) => i.id));
    for (const m of d.menu) {
      for (const r of m.recipe || []) assert(ingIds.has(r.ingredientId), 400, `Dish "${m.name}" uses unknown ingredient ${r.ingredientId}`);
    }
    for (const s of d.suppliers) {
      for (const c of s.catalog || []) assert(ingIds.has(c.ingredientId), 400, `Supplier "${s.name}" lists unknown ingredient ${c.ingredientId}`);
    }
    const next = {
      meta: { chainName: 'My Restaurant Group', currency: 'AED', ...(d.meta || {}), importedAt: iso() },
      branches: d.branches.map((b) => ({ location: '', ...b, settings: { safetyDays: 2, targetDays: 5, maxDays: 14, ...(b.settings || {}) } })),
      ingredients: d.ingredients,
      menu: d.menu,
      suppliers: d.suppliers.map((s) => ({ contact: '', rating: 0, onTimeRate: 0.9, trusted: false, catalog: [], ...s })),
      stock: d.stock || {},
      orders: d.orders || [],
      adjustments: d.adjustments || [],
      purchaseOrders: d.purchaseOrders || [],
      profile: d.profile || undefined,
      equipment: d.equipment || [],
      channels: { ...DEFAULT_CHANNEL_CONFIG(), ...(d.channels || {}) },
      integrationLog: [],
      chain: [],
    };
    for (const b of next.branches) next.stock[b.id] ||= {};
    // A fresh ledger is started: private keys are never exported, so old blocks can't be re-signed.
    db = next;
    keys = { hq: generateKeyPair(), branches: {} };
    for (const b of db.branches) keys.branches[b.id] = generateKeyPair();
    db.hqPublicKey = keys.hq.publicKey;
    ledger = Ledger.create({
      hqKeys: keys.hq,
      members: db.branches.map((b) => ({ branchId: b.id, name: b.name, publicKey: keys.branches[b.id].publicKey })),
      timestamp: iso(),
    });
    storage.saveKeys(keys);
    save();
    feed.reset();
    feed.warmup();
    return overview();
  }

  // ---------- overview ----------
  function overview() {
    const reports = allReports();
    const cutoff = now() - DAY_MS;
    const branches = db.branches.map((b) => {
      const rows = reports[b.id];
      const count = (s) => rows.filter((r) => r.status === s).length;
      const recent = db.orders.filter((o) => o.branchId === b.id && Date.parse(o.at) >= cutoff && !['rejected', 'cancelled'].includes(o.status));
      return {
        id: b.id,
        name: b.name,
        location: b.location,
        settings: b.settings,
        counts: { out: count('out'), critical: count('critical'), low: count('low'), ok: count('ok'), excess: count('excess'), idle: count('idle') },
        stockValue: round(rows.reduce((s, r) => s + r.stockValue, 0), 2),
        openPurchaseOrders: db.purchaseOrders.filter((p) => p.branchId === b.id && OPEN_PO.includes(p.status)).length,
        inboundTransfers: ledger.transfers().filter((t) => t.toBranchId === b.id && t.status === 'in_transit').length,
        pendingRequests: ledger.transfers().filter((t) => t.fromBranchId === b.id && t.status === 'requested').length,
        revenue24h: recent.reduce((s, o) => s + o.total, 0),
        orders24h: recent.length,
      };
    });
    return {
      meta: db.meta,
      branches,
      suggestions: inv.transferSuggestions(reports),
      ledger: ledger.verify(),
    };
  }

  // ---------- live prices ----------
  let lastPriceSave = 0;
  const feed = createPriceFeed({
    getDb: () => db,
    source: priceFeedUrl ? httpSource(priceFeedUrl) : simulatedSource(),
    now,
    intervalMs: priceIntervalMs,
    onTick: (snap) => {
      if (Date.now() - lastPriceSave > 30000) {
        lastPriceSave = Date.now();
        save();
      }
      onPriceTick(snap);
    },
  });

  // ---------- stock counts (phone counting screen, works offline) ----------
  /** Apply a whole count in one go. `countId` makes retries after a lost connection safe. */
  function submitCount(branchId, { countId, counts, countedAt, countedBy } = {}) {
    branch(branchId);
    assert(Array.isArray(counts) && counts.length > 0, 400, 'Nothing was counted');
    db.countLog ||= [];
    const done = countId && db.countLog.find((c) => c.countId === countId);
    if (done) return { ...done, duplicate: true };
    const stock = stockOf(branchId);
    const lines = counts.map((c) => {
      ingredient(c.ingredientId);
      const after = round(number(c.countedQty, 'Counted quantity'), 3);
      const before = stock[c.ingredientId] || 0;
      stock[c.ingredientId] = after;
      db.adjustments.push({ id: uid('adj'), branchId, ingredientId: c.ingredientId, before, after, reason: 'stock count', at: countedAt || iso(), by: countedBy || '' });
      return { ingredientId: c.ingredientId, before: round(before, 3), after, difference: round(after - before, 3) };
    });
    const entry = { countId: countId || uid('cnt'), branchId, at: iso(), countedAt: countedAt || iso(), countedBy: countedBy || '', lines: lines.length, changed: lines.filter((l) => l.difference !== 0).length };
    db.countLog.push(entry);
    if (db.countLog.length > 200) db.countLog.splice(0, db.countLog.length - 200);
    hub.syncAvailability(branchId);
    save();
    return { ...entry, details: lines };
  }

  // ---------- true profit per channel ----------
  function profitReport() {
    const snap = feed.snapshot();
    const bestPrice = Object.fromEntries(snap.ingredients.map((i) => [i.ingredientId, i.bestTrusted?.price ?? i.marketPrice ?? 0]));
    return profit.report({ menu: db.menu, channels: db.channels, channelList: Object.values(CHANNELS), orders: db.orders, menuCosts: snap.menu, bestPrice, nowMs: now() });
  }

  function updateChannelCosts(body = {}) {
    for (const [id, c] of Object.entries(body)) {
      assert(CHANNELS[id], 400, `Unknown channel: ${id}`);
      const cur = { ...profit.costsFor(db.channels, id) };
      for (const [k, [min, max]] of Object.entries(profit.COST_FIELDS)) {
        if (c[k] !== undefined) cur[k] = round(number(c[k], k, { min, max }), 2);
      }
      (db.channels[id] ||= {}).costs = cur;
    }
    save();
    return profitReport();
  }

  // ---------- supplier e-invoices (UAE e-invoicing readiness) ----------
  const invoices = () => (db.invoices ||= []);
  const taxDetails = () => (db.profile.tax ||= { trn: '', legalName: '', city: '', asp: '' });

  function updateTax(body = {}) {
    const tax = taxDetails();
    if (body.trn !== undefined) {
      const trn = einv.cleanTRN(body.trn);
      assert(trn === '' || einv.validTRN(trn), 400, 'A UAE TRN has 15 digits');
      tax.trn = trn;
    }
    for (const [k, label, max] of [['legalName', 'Legal name', 120], ['city', 'City', 60], ['asp', 'Accredited Service Provider', 80]]) {
      if (body[k] !== undefined) tax[k] = text(body[k], label, { required: false, max });
    }
    save();
    return einvoiceReadiness();
  }

  function buyerParty() {
    const tax = taxDetails();
    return { name: db.meta.chainName, legalName: tax.legalName || db.meta.chainName, trn: tax.trn, city: tax.city };
  }

  function supplierParty(s) {
    return { name: s.name, legalName: s.legalName || s.name, trn: s.trn || '', city: s.city || '' };
  }

  function invoiceFromParsed(parsed, source) {
    const po = parsed.poNumber ? db.purchaseOrders.find((p) => p.id === parsed.poNumber || p.confirmation === parsed.poNumber) : null;
    const sup = db.suppliers.find((s) => (parsed.supplier.trn && s.trn === parsed.supplier.trn) || s.id === po?.supplierId);
    const lines = parsed.lines.map((l) => {
      const ing = l.ingredientId && db.ingredients.find((i) => i.id === l.ingredientId);
      const byName = !ing && db.ingredients.find((i) => i.name.toLowerCase() === String(l.description).toLowerCase());
      return { ...l, ingredientId: (ing || byName)?.id || null, qty: round(l.qty, 3), unitPrice: round(l.unitPrice, 4), vatRate: l.vatRate ?? einv.VAT_RATE };
    });
    const inv = {
      id: uid('inv'), source, receivedAt: iso(), status: 'received',
      invoiceNumber: parsed.invoiceNumber, issueDate: parsed.issueDate, dueDate: parsed.dueDate || '', currency: parsed.currency || db.meta.currency,
      supplierId: sup?.id || null, supplier: { ...parsed.supplier, name: parsed.supplier.name || sup?.name || '' },
      buyer: parsed.buyer?.trn ? parsed.buyer : buyerParty(), poId: po?.id || null, branchId: po?.branchId || null,
      lines, declaredTotal: parsed.declaredTotal ?? null,
    };
    assert(!invoices().some((x) => x.invoiceNumber === inv.invoiceNumber && x.supplier.trn === inv.supplier.trn && inv.invoiceNumber), 409, `Invoice ${inv.invoiceNumber} from this supplier is already recorded`);
    return checkInvoice(inv);
  }

  function checkInvoice(inv) {
    inv.totals = einv.totals(inv.lines);
    inv.errors = einv.validate(inv);
    inv.match = einv.match(inv, db.purchaseOrders.find((p) => p.id === inv.poId));
    if (!['approved', 'paid'].includes(inv.status)) inv.status = inv.errors.length ? 'invalid' : inv.match.status === 'matched' ? 'matched' : 'discrepancy';
    return inv;
  }

  /** Record an invoice typed in by hand (or pre-filled from a purchase order). */
  function createInvoice({ poId, supplierId, invoiceNumber, issueDate, dueDate, lines } = {}) {
    const po = poId ? purchaseOrder(poId) : null;
    const sup = supplier(po?.supplierId || supplierId);
    const inLines = lines || po?.lines.map((l) => ({ ingredientId: l.ingredientId, qty: l.qty, unitPrice: l.unitPrice })) || [];
    const parsed = {
      invoiceNumber: text(invoiceNumber, 'Invoice number', { max: 40 }), issueDate: issueDate || iso().slice(0, 10), dueDate,
      currency: db.meta.currency, poNumber: po?.id, supplier: supplierParty(sup), buyer: buyerParty(),
      lines: inLines.map((l) => {
        const ing = db.ingredients.find((i) => i.id === l.ingredientId);
        return { description: l.description || ing?.name || l.ingredientId, ingredientId: l.ingredientId || null, qty: number(l.qty, 'Quantity', { gt: true }), unitPrice: number(l.unitPrice, 'Unit price'), vatRate: l.vatRate ?? einv.VAT_RATE, unitCode: einv.UNIT_CODES[ing?.unit] || 'C62' };
      }),
    };
    const inv = invoiceFromParsed(parsed, 'manual');
    inv.supplierId = sup.id;
    invoices().push(inv);
    save();
    return inv;
  }

  /** Import a PINT AE / UBL e-invoice XML (as delivered by an Accredited Service Provider). */
  function importInvoiceXml(xml, source = 'xml') {
    assert(typeof xml === 'string' && xml.length < 2_000_000, 400, 'Paste or upload the invoice XML');
    const inv = invoiceFromParsed(einv.fromUBL(xml), source);
    inv.xml = xml;
    invoices().push(inv);
    save();
    return inv;
  }

  /** Prototype stand-in for an ASP delivery: the supplier "sends" a PINT AE invoice for a delivered PO. */
  function simulateSupplierInvoice(poId, { withPriceChange = false } = {}) {
    const po = purchaseOrder(poId);
    const sup = supplier(po.supplierId);
    const xml = einv.toUBL({
      invoiceNumber: `${sup.id.slice(0, 3).toUpperCase()}-${String(Math.floor(rand() * 90000) + 10000)}`, issueDate: iso().slice(0, 10),
      currency: db.meta.currency, poNumber: po.id, supplier: supplierParty(sup), buyer: buyerParty(),
      lines: po.lines.map((l, i) => {
        const ing = db.ingredients.find((x) => x.id === l.ingredientId);
        return { description: ing?.name || l.ingredientId, ingredientId: l.ingredientId, qty: l.qty, unitPrice: withPriceChange && i === 0 ? round(l.unitPrice * 1.08, 2) : l.unitPrice, unitCode: einv.UNIT_CODES[ing?.unit] || 'C62' };
      }),
    });
    return importInvoiceXml(xml, 'asp-simulated');
  }

  function invoice(id) {
    const i = invoices().find((x) => x.id === id);
    assert(i, 404, `Unknown invoice: ${id}`);
    return i;
  }

  function setInvoiceStatus(id, status) {
    const inv = invoice(id);
    assert(['approved', 'paid'].includes(status), 400, 'Unknown status');
    if (status === 'approved') assert(!einv.validate(inv).length, 409, 'Fix the invoice problems before approving it');
    if (status === 'paid') assert(inv.status === 'approved', 409, 'Approve the invoice before marking it paid');
    inv.status = status;
    inv[`${status}At`] = iso();
    save();
    return inv;
  }

  function invoiceXml(id) {
    const inv = invoice(id);
    return { xml: inv.xml || einv.toUBL(inv) };
  }

  function listInvoices() {
    return invoices().slice().reverse().map((i) => checkInvoice(i));
  }

  function einvoiceReadiness() {
    const tax = taxDetails();
    const used = new Set(db.purchaseOrders.map((p) => p.supplierId));
    const sups = db.suppliers.filter((s) => s.trusted || used.has(s.id));
    const checks = [
      { id: 'trn', ok: einv.validTRN(tax.trn), text: 'Your restaurant’s 15-digit TRN' },
      { id: 'legal', ok: Boolean(tax.legalName), text: 'Your legal name as registered with the Federal Tax Authority' },
      { id: 'suppliers', ok: sups.length > 0 && sups.every((s) => einv.validTRN(s.trn)), text: 'A TRN for every supplier you buy from', detail: sups.filter((s) => !einv.validTRN(s.trn)).map((s) => s.name) },
      { id: 'asp', ok: Boolean(tax.asp), text: 'An Accredited Service Provider (ASP) chosen' },
      { id: 'structured', ok: true, text: 'Supplier invoices stored as structured data, matched to purchase orders' },
    ];
    return { tax, checks, ready: checks.every((c) => c.ok), timeline: einv.TIMELINE, customizationId: einv.CUSTOMIZATION_ID, invoices: invoices().length };
  }

  // ---------- quick setup imports ----------
  function importMenu({ rows, replace = false } = {}) {
    assert(Array.isArray(rows) && rows.length > 0, 400, 'The file has no rows');
    assert(rows.length <= 1000, 400, 'Up to 1,000 dishes per import');
    const { dishes, skipped } = menuImport.rowsToDishes(rows, db.ingredients);
    assert(dishes.length > 0, 400, 'No dishes found – the file needs at least a name and a price column');
    if (replace) db.menu = [];
    const results = dishes.map((d) => {
      const existing = db.menu.find((m) => m.name.toLowerCase() === d.name.toLowerCase());
      const body = { ...d, recipe: d.recipe.length ? d.recipe : existing?.recipe || [], channels: existing?.channels, popular: existing?.popular };
      const saved = saveMenuItem(existing?.id || null, body);
      return { id: saved.id, name: saved.name, updated: Boolean(existing), recipe: saved.recipe.length, unknownIngredients: d.unknownIngredients };
    });
    return { imported: results.length, created: results.filter((r) => !r.updated).length, updated: results.filter((r) => r.updated).length, withoutRecipe: results.filter((r) => !r.recipe).length, skipped, results };
  }

  function importIngredients({ rows, branchId } = {}) {
    assert(Array.isArray(rows) && rows.length > 0, 400, 'The file has no rows');
    const { items, skipped } = menuImport.rowsToIngredients(rows);
    assert(items.length > 0, 400, 'No ingredients found – the file needs at least a name column');
    const b = branchId ? branch(branchId) : null;
    const results = items.map((it) => {
      const existing = db.ingredients.find((i) => i.name.toLowerCase() === it.name.toLowerCase());
      const saved = saveIngredient(existing?.id || null, { ...it, barcode: it.barcode || existing?.barcode || '' });
      if (b && it.qty != null) stockOf(b.id)[saved.id] = round(it.qty, 3);
      return { id: saved.id, name: saved.name, updated: Boolean(existing) };
    });
    save();
    return { imported: results.length, created: results.filter((r) => !r.updated).length, updated: results.filter((r) => r.updated).length, skipped };
  }

  async function readMenuPhoto({ image } = {}) {
    assert(menuPhotoReader, 501, 'Reading menu photos needs the Muratab server with a Claude API key (ANTHROPIC_API_KEY). Upload a spreadsheet or CSV instead.');
    const rows = await menuPhotoReader(image);
    return { rows, preview: menuImport.rowsToDishes(rows, db.ingredients) };
  }

  // ---------- order hub & restaurant profile ----------
  const ctx = {
    get db() { return db; },
    save, iso, branch, stockOf, requireStock, moveStock, transport, rand, text, number,
    inventory: (id) => inventory(id),
    transfers: () => ledger.transfers(),
    createBranch, updateBranch, deleteBranch, saveIngredient, deleteIngredient,
  };
  const hub = createOrderHub(ctx);
  const profile = createProfileService(ctx);

  /** Shared-secret check for platform webhooks (only enforced when a secret is configured). */
  function checkWebhook(channel, headers = {}) {
    const secret = webhookSecrets[channel];
    if (!secret) return;
    const got = String(headers.authorization || headers['x-muratab-secret'] || '').replace(/^Bearer\s+/i, '');
    assert(got === secret, 401, 'Webhook secret is missing or wrong');
  }

  load();
  profile.get(); // fills in profile, channel and kitchenware defaults for older saved data
  feed.warmup();
  if (livePrices) feed.start();

  return {
    get db() { return db; },
    get ledger() { return ledger; },
    reset, overview,
    profile, hub, checkWebhook, deleteBranch,
    profileSummary: () => profile.summary(now()),
    channels: () => ({ list: Object.values(CHANNELS), config: db.channels }),
    ramadanStatus, updateRamadan, ramadanPlan, cities: () => ramadan.CITIES,
    submitCount, profitReport, updateChannelCosts,
    updateTax, createInvoice, importInvoiceXml, simulateSupplierInvoice, setInvoiceStatus, invoiceXml, listInvoices, einvoiceReadiness,
    importMenu, importIngredients, readMenuPhoto, parseCSV: menuImport.parseCSV,
    support: () => ({ whatsapp: support.whatsapp || '', hours: support.hours || '', photoImport: Boolean(menuPhotoReader) }),
    branches: () => db.branches,
    ingredients: () => db.ingredients,
    menu: () => db.menu,
    suppliers: () => db.suppliers,
    inventory, adjustStock, updateSettings,
    placeOrder, listOrders, menuAvailability,
    updateSupplier, createPurchaseOrder, autoReplenish, sendPurchaseOrder, receivePurchaseOrder, cancelPurchaseOrder, listPurchaseOrders,
    requestTransfer, dispatchTransfer, receiveTransfer, rejectTransfer, cancelTransfer, listTransfers, suggestions,
    ledgerBlocks, verifyLedger: () => ledger.verify(),
    saveIngredient, deleteIngredient, saveMenuItem, deleteMenuItem, saveSupplier, deleteSupplier,
    createBranch, updateBranch, updateMeta, exportData, importData,
    prices: {
      snapshot: () => feed.snapshot(),
      tick: () => feed.tick(),
      start: () => (feed.start(), feed.snapshot().status),
      stop: () => (feed.stop(), feed.snapshot().status),
    },
    close: () => feed.stop(),
    HQ,
  };
}

module.exports = { createApp };
