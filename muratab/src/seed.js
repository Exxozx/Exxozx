'use strict';
/** Demo data for a fictional three-branch restaurant chain. */
const { DAY_MS, round } = require('./util');
const { consumptionFor, dailyUsage, bestSupplier, thresholdDays } = require('./inventory');

const INGREDIENTS = [
  { id: 'burger-bun', name: 'Burger Bun', unit: 'pcs', category: 'Bakery', shelfLifeDays: 4 },
  { id: 'beef-patty', name: 'Beef Patty', unit: 'pcs', category: 'Meat', shelfLifeDays: 5 },
  { id: 'chicken-breast', name: 'Chicken Breast', unit: 'kg', category: 'Meat', shelfLifeDays: 4 },
  { id: 'salmon', name: 'Salmon Fillet', unit: 'kg', category: 'Seafood', shelfLifeDays: 3 },
  { id: 'cheddar', name: 'Cheddar Cheese', unit: 'kg', category: 'Dairy', shelfLifeDays: 21 },
  { id: 'mozzarella', name: 'Mozzarella', unit: 'kg', category: 'Dairy', shelfLifeDays: 14 },
  { id: 'cream', name: 'Cooking Cream', unit: 'L', category: 'Dairy', shelfLifeDays: 7 },
  { id: 'lettuce', name: 'Lettuce', unit: 'kg', category: 'Produce', shelfLifeDays: 5 },
  { id: 'tomato', name: 'Tomato', unit: 'kg', category: 'Produce', shelfLifeDays: 6 },
  { id: 'onion', name: 'Onion', unit: 'kg', category: 'Produce', shelfLifeDays: 30 },
  { id: 'potato', name: 'Potato', unit: 'kg', category: 'Produce', shelfLifeDays: 30 },
  { id: 'frying-oil', name: 'Frying Oil', unit: 'L', category: 'Dry Goods', shelfLifeDays: 180 },
  { id: 'rice', name: 'Basmati Rice', unit: 'kg', category: 'Dry Goods', shelfLifeDays: 365 },
  { id: 'flour', name: 'Pizza Flour', unit: 'kg', category: 'Dry Goods', shelfLifeDays: 180 },
  { id: 'pasta', name: 'Penne Pasta', unit: 'kg', category: 'Dry Goods', shelfLifeDays: 365 },
  { id: 'tomato-sauce', name: 'Tomato Sauce', unit: 'L', category: 'Dry Goods', shelfLifeDays: 30 },
];

const MENU = [
  { id: 'classic-burger', name: 'Classic Burger', category: 'Burgers', popular: true, price: 42, recipe: [
    { ingredientId: 'burger-bun', qty: 1 }, { ingredientId: 'beef-patty', qty: 1 }, { ingredientId: 'cheddar', qty: 0.03 },
    { ingredientId: 'lettuce', qty: 0.02 }, { ingredientId: 'tomato', qty: 0.03 }, { ingredientId: 'onion', qty: 0.015 } ] },
  { id: 'chicken-burger', name: 'Crispy Chicken Burger', category: 'Burgers', popular: false, price: 38, recipe: [
    { ingredientId: 'burger-bun', qty: 1 }, { ingredientId: 'chicken-breast', qty: 0.15 },
    { ingredientId: 'lettuce', qty: 0.02 }, { ingredientId: 'tomato', qty: 0.03 }, { ingredientId: 'frying-oil', qty: 0.01 } ] },
  { id: 'fries', name: 'Fries', category: 'Sides', popular: false, price: 15, recipe: [
    { ingredientId: 'potato', qty: 0.25 }, { ingredientId: 'frying-oil', qty: 0.02 } ] },
  { id: 'margherita', name: 'Margherita Pizza', category: 'Pizza & Pasta', popular: true, price: 48, recipe: [
    { ingredientId: 'flour', qty: 0.25 }, { ingredientId: 'mozzarella', qty: 0.15 }, { ingredientId: 'tomato-sauce', qty: 0.1 } ] },
  { id: 'penne-alfredo', name: 'Penne Alfredo', category: 'Pizza & Pasta', popular: false, price: 52, recipe: [
    { ingredientId: 'pasta', qty: 0.12 }, { ingredientId: 'cream', qty: 0.1 },
    { ingredientId: 'mozzarella', qty: 0.02 }, { ingredientId: 'onion', qty: 0.01 } ] },
  { id: 'chicken-bowl', name: 'Chicken Rice Bowl', category: 'Bowls & Grills', popular: false, price: 45, recipe: [
    { ingredientId: 'rice', qty: 0.15 }, { ingredientId: 'chicken-breast', qty: 0.18 },
    { ingredientId: 'onion', qty: 0.02 }, { ingredientId: 'tomato', qty: 0.04 } ] },
  { id: 'grilled-salmon', name: 'Grilled Salmon', category: 'Bowls & Grills', popular: true, price: 89, recipe: [
    { ingredientId: 'salmon', qty: 0.2 }, { ingredientId: 'rice', qty: 0.12 }, { ingredientId: 'lettuce', qty: 0.03 } ] },
  { id: 'garden-salad', name: 'Garden Salad', category: 'Salads', popular: false, price: 32, recipe: [
    { ingredientId: 'lettuce', qty: 0.1 }, { ingredientId: 'tomato', qty: 0.08 }, { ingredientId: 'onion', qty: 0.03 } ] },
];

const cat = (ingredientId, unitPrice, leadTimeDays, minOrderQty = 0) => ({ ingredientId, unitPrice, leadTimeDays, minOrderQty });

// Demo TRNs (15 digits, made up for the sample data) and EAN-13 style barcodes for counting.
const SUPPLIER_TAX = {
  'gulf-fresh': ['100512345600003', 'Gulf Fresh Produce Trading LLC'], 'prime-meats': ['100623456700003', 'Prime Meats Co. LLC'],
  'ocean-catch': ['100734567800003', 'Ocean Catch Seafood LLC'], 'al-noor-dairy': ['100845678900003', 'Al Noor Dairy Products LLC'],
  'dry-goods': ['100956789000003', 'Emirates Dry Goods Wholesale LLC'], quickcheap: ['', ''],
};
const SUPPLIERS = [
  { id: 'gulf-fresh', name: 'Gulf Fresh Produce', trusted: true, rating: 4.8, onTimeRate: 0.97,
    contact: 'orders@gulffresh.example', catalog: [cat('lettuce', 9, 1, 2), cat('tomato', 6, 1, 5), cat('onion', 3.5, 1, 5), cat('potato', 3, 1, 10)] },
  { id: 'prime-meats', name: 'Prime Meats Co.', trusted: true, rating: 4.7, onTimeRate: 0.95,
    contact: 'supply@primemeats.example', catalog: [cat('beef-patty', 5.5, 1, 50), cat('chicken-breast', 24, 1, 5), cat('salmon', 78, 1, 2)] },
  { id: 'ocean-catch', name: 'Ocean Catch Seafood', trusted: true, rating: 4.4, onTimeRate: 0.88,
    contact: 'hello@oceancatch.example', catalog: [cat('salmon', 72, 2, 3)] },
  { id: 'al-noor-dairy', name: 'Al Noor Dairy', trusted: true, rating: 4.6, onTimeRate: 0.93,
    contact: 'trade@alnoordairy.example', catalog: [cat('cheddar', 38, 2, 2), cat('mozzarella', 34, 2, 5), cat('cream', 14, 2, 5)] },
  { id: 'dry-goods', name: 'Emirates Dry Goods Wholesale', trusted: true, rating: 4.5, onTimeRate: 0.9,
    contact: 'b2b@edgw.example', catalog: [cat('rice', 7, 3, 25), cat('flour', 4, 3, 25), cat('pasta', 8, 3, 10),
      cat('frying-oil', 9, 3, 20), cat('tomato-sauce', 11, 3, 10), cat('burger-bun', 1.2, 1, 100)] },
  { id: 'quickcheap', name: 'QuickCheap Traders', trusted: false, rating: 2.9, onTimeRate: 0.68,
    contact: 'sales@quickcheap.example', catalog: [cat('tomato', 4, 1, 5), cat('chicken-breast', 17, 2, 5), cat('beef-patty', 3.9, 2, 50)] },
];

const BRANCHES = [
  { id: 'downtown', name: 'Downtown', location: 'Downtown Dubai', phone: '+971 4 555 0101', hours: '10:00 – 24:00', demand: 1.25, tables: { Indoor: [2, 2, 4, 4, 4, 4, 6, 6, 8], Terrace: [2, 4, 4, 4] } },
  { id: 'marina', name: 'Marina', location: 'Dubai Marina', phone: '+971 4 555 0202', hours: '11:00 – 01:00', demand: 1.0, tables: { Indoor: [2, 2, 4, 4, 4, 6], Terrace: [2, 2, 4, 4, 6] } },
  { id: 'airport', name: 'Airport T3', location: 'DXB Terminal 3', phone: '+971 4 555 0303', hours: 'Open 24 hours', demand: 0.8, tables: { Concourse: [2, 2, 2, 2, 4, 4, 4, 4] } },
];

// [name, category, counts per branch (downtown, marina, airport), minimum per branch]
const EQUIPMENT = [
  ['Deep fryer', 'Appliances', [3, 2, 2], 2],
  ['Flat-top grill', 'Appliances', [2, 1, 1], 1],
  ['Pizza oven', 'Appliances', [1, 1, 0], null],
  ['Walk-in chiller', 'Appliances', [1, 1, 1], 1],
  ['Chef knives', 'Utensils', [12, 8, 6], 6],
  ['Frying pans', 'Cookware', [16, 10, 8], 8],
  ['Stock pots', 'Cookware', [6, 4, 3], 3],
  ['Dinner plates', 'Tableware', [220, 160, 90], 100],
  ['Glasses', 'Tableware', [260, 180, 110], 120],
  ['Cutlery sets', 'Tableware', [240, 170, 100], 100],
  ['Gas cylinders', 'Utilities', [6, 4, 0], 4],
  ['Water filter cartridges', 'Utilities', [4, 1, 3], 2],
  ['Fire extinguishers', 'Utilities', [4, 4, 3], 3],
  ['Floor cleaning kits', 'Cleaning', [3, 2, 2], 2],
];

// Delivery-app store IDs per branch (as issued by each platform).
const CHANNEL_SETUP = {
  dine_in: { enabled: true },
  takeaway: { enabled: true },
  talabat: { enabled: true, autoAccept: false, prepMinutes: 20, storeIds: { downtown: 'TLB-DXB-40211', marina: 'TLB-DXB-40212', airport: 'TLB-DXB-40213' } },
  deliveroo: { enabled: true, autoAccept: true, prepMinutes: 20, storeIds: { downtown: 'DRO-58821', marina: 'DRO-58822' } },
  careem: { enabled: false, autoAccept: false, prepMinutes: 20, storeIds: {} },
  website: { enabled: false, autoAccept: true, prepMinutes: 15, storeIds: {} },
};
const CHANNEL_MIX = [['dine_in', 0.5], ['takeaway', 0.12], ['talabat', 0.26], ['deliveroo', 0.12]];

const BASE_DAILY_DEMAND = {
  'classic-burger': 60, 'chicken-burger': 40, fries: 90, margherita: 35,
  'penne-alfredo': 25, 'chicken-bowl': 30, 'grilled-salmon': 15, 'garden-salad': 20,
};

/** Days of cover to seed, so the demo shows shortages and surpluses. */
const COVER_OVERRIDES = {
  downtown: { 'beef-patty': 0.6, tomato: 0.8, 'chicken-breast': 1.6, salmon: 0.4, mozzarella: 1.5 },
  marina: { potato: 1.2, cream: 0.5, 'chicken-breast': 9, rice: 2.5, tomato: 2.4 },
  airport: { 'beef-patty': 10, tomato: 14, rice: 40, cheddar: 40, lettuce: 1.2 },
};

const SERVICE_SLOTS = [12, 15, 19, 22]; // hours of day the POS batches are recorded

function mulberry32(seed) {
  return function rand() {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildSeedData(now) {
  const rand = mulberry32(20261106);
  const branches = BRANCHES.map(({ demand, tables, ...b }) => {
    let n = 0;
    return {
      ...b,
      settings: { safetyDays: 2, targetDays: 5, maxDays: 14 },
      tables: Object.entries(tables).flatMap(([area, seats]) => seats.map((s) => (n++, { id: `${b.id}-t${n}`, label: `${area === 'Terrace' ? 'P' : 'T'}${n}`, seats: s, area }))),
    };
  });
  const pickChannel = () => {
    let r = rand();
    for (const [c, w] of CHANNEL_MIX) if ((r -= w) <= 0) return c;
    return 'dine_in';
  };

  const orders = [];
  let seq = 1;
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  for (let day = 14; day >= 1; day--) {
    for (const b of BRANCHES) {
      for (const hour of SERVICE_SLOTS) {
        const at = startOfToday.getTime() - day * DAY_MS + hour * 3600 * 1000;
        const items = Object.entries(BASE_DAILY_DEMAND)
          .map(([menuItemId, base]) => ({
            menuItemId,
            qty: Math.max(0, Math.round((base * b.demand * (0.75 + rand() * 0.5)) / SERVICE_SLOTS.length)),
          }))
          .filter((i) => i.qty > 0);
        const total = items.reduce((s, i) => s + i.qty * MENU.find((m) => m.id === i.menuItemId).price, 0);
        const channel = pickChannel();
        orders.push({
          id: `ord-${String(seq).padStart(5, '0')}`,
          number: 1000 + seq++,
          branchId: b.id,
          channel,
          status: 'completed',
          at: new Date(at).toISOString(),
          items: items.map((i) => ({ ...i, name: MENU.find((m) => m.id === i.menuItemId).name, unitPrice: MENU.find((m) => m.id === i.menuItemId).price })),
          total,
          consumption: consumptionFor(MENU, items),
          source: 'pos-history',
          // each history entry is one service period's POS batch; this is how many real orders it stands for
          covers: Math.max(1, Math.round(items.reduce((s, i) => s + i.qty, 0) / 2.6)),
        });
      }
    }
  }

  // Regular customers with individual orders, so order history can be searched by person.
  const REGULARS = [
    ['Mariam Al Suwaidi', '+971 50 123 4567'], ['Khalid Nasser', '+971 55 987 6543'], ['Priya Nair', '+971 52 444 1020'],
    ['Ahmed Saleh', '+971 56 300 7788'], ['Lina Barakat', '+971 54 210 9090'],
  ];
  const regularChannels = ['takeaway', 'talabat', 'deliveroo', 'takeaway', 'talabat'];
  for (let k = 0; k < 24; k++) {
    const [name, phone] = REGULARS[k % REGULARS.length];
    const b = BRANCHES[k % 2];
    const channel = regularChannels[(k + Math.floor(k / 5)) % regularChannels.length];
    const at = startOfToday.getTime() - (1 + (k % 12)) * DAY_MS + (13 + (k % 9)) * 3600 * 1000;
    const picks = [MENU[k % MENU.length], MENU[(k * 3 + 1) % MENU.length]];
    const items = picks.map((m, j) => ({ menuItemId: m.id, qty: 1 + ((k + j) % 2), name: m.name, unitPrice: m.price }));
    const ext = channel === 'talabat' || channel === 'deliveroo';
    orders.push({
      id: `ord-c${String(k + 1).padStart(3, '0')}`, number: 1000 + seq++, branchId: b.id, channel, status: 'completed',
      at: new Date(at).toISOString(), items, total: items.reduce((x, i) => x + i.qty * i.unitPrice, 0),
      consumption: consumptionFor(MENU, items.map((i) => ({ menuItemId: i.menuItemId, qty: i.qty }))),
      customer: { name, phone }, notes: k % 4 === 0 ? 'Extra sauce on the side' : '',
      external: ext ? { platform: channel, orderId: `${channel.slice(0, 2)}-${k}`, code: channel === 'talabat' ? `T${400100 + k}` : String(5100 + k), storeId: '', fulfilment: 'delivery' } : null,
      history: [{ status: 'received', at: new Date(at).toISOString() }, { status: 'completed', at: new Date(at + 35 * 60000).toISOString() }],
      source: ext ? channel : 'pos',
    });
  }
  orders.sort((x, y) => Date.parse(x.at) - Date.parse(y.at));
  orders.forEach((o, i) => { o.number = 1001 + i; }); // order numbers follow the date order

  const stock = {};
  for (const b of branches) {
    const usage = dailyUsage(orders, b.id, now);
    stock[b.id] = {};
    for (const ing of INGREDIENTS) {
      const best = bestSupplier(SUPPLIERS, ing.id);
      const d = thresholdDays({ leadTimeDays: best.item.leadTimeDays, shelfLifeDays: ing.shelfLifeDays, settings: b.settings });
      const cover = COVER_OVERRIDES[b.id][ing.id] ?? (d.reorderDays + d.targetDays) / 2 + rand() * 0.8;
      const qty = (usage[ing.id] || 0) * cover;
      stock[b.id][ing.id] = ing.unit === 'pcs' ? Math.round(qty) : round(qty, 1);
    }
  }

  return structuredClone({
    meta: { chainName: 'Saffron & Salt Group', currency: 'AED', seededAt: new Date(now).toISOString(), orderSeq: seq + 1000 },
    profile: {
      setupComplete: false,
      setupStep: 0,
      cuisine: 'Casual dining · burgers, pizza & grills',
      managerName: '',
      managerTitle: 'General Manager',
      phone: '+971 4 555 0100',
      email: 'hello@saffronandsalt.example',
      preferences: { theme: 'system', accent: 'teal', language: 'en' },
      tax: { trn: '100234567800003', legalName: 'Saffron & Salt Restaurants LLC', city: 'Dubai', asp: '' },
    },
    equipment: EQUIPMENT.map(([name, category, counts, minimum], i) => ({
      id: `eq-${i + 1}`, name, category, minimum,
      counts: Object.fromEntries(BRANCHES.map((b, k) => [b.id, counts[k]])),
    })),
    channels: CHANNEL_SETUP,
    integrationLog: [],
    branches,
    ingredients: INGREDIENTS.map((i, k) => ({ ...i, barcode: `62910000${String(1000 + k * 37).padStart(5, '0')}` })),
    menu: MENU,
    suppliers: SUPPLIERS.map((x) => ({ ...x, trn: SUPPLIER_TAX[x.id]?.[0] || '', legalName: SUPPLIER_TAX[x.id]?.[1] || '' })),
    stock,
    orders,
    invoices: [],
    countLog: [],
    adjustments: [],
    purchaseOrders: [],
    chain: [],
  });
}

module.exports = { buildSeedData, INGREDIENTS, MENU, SUPPLIERS, BRANCHES };
