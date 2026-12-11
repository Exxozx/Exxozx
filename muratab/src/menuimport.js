'use strict';
/**
 * Quick setup: turn a spreadsheet (or rows read from a menu photo) into dishes and ingredients.
 * Columns are matched by name in English or Arabic, so most existing menus work as they are.
 *
 *   Menu:        name, category, price, description, ingredients ("Rice 0.2; Chicken 0.25")
 *   Ingredients: name, unit, category, shelf life (days), quantity on hand, barcode
 */

/** RFC 4180-ish CSV parser (quotes, commas, newlines in quotes, ; or tab separators). */
function parseCSV(text) {
  const src = String(text || '').replace(/^﻿/, '');
  const first = src.split(/\r?\n/, 1)[0] || '';
  const sep = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const clean = rows.filter((r) => r.some((c) => c.trim() !== ''));
  if (!clean.length) return [];
  const head = clean[0].map((h) => h.trim());
  return clean.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

const ALIASES = {
  name: ['name', 'dish', 'item', 'menu item', 'product', 'ingredient', 'الاسم', 'الطبق', 'الصنف', 'المكون', 'المكوّن'],
  category: ['category', 'section', 'type', 'group', 'الفئة', 'القسم', 'التصنيف'],
  price: ['price', 'cost', 'amount', 'aed', 'السعر'],
  description: ['description', 'details', 'desc', 'الوصف'],
  ingredients: ['ingredients', 'recipe', 'المكونات', 'الوصفة'],
  unit: ['unit', 'uom', 'الوحدة'],
  shelfLifeDays: ['shelf life', 'shelf life (days)', 'shelf', 'days', 'الصلاحية'],
  qty: ['quantity', 'qty', 'stock', 'on hand', 'count', 'الكمية', 'المخزون'],
  barcode: ['barcode', 'ean', 'upc', 'sku', 'الباركود'],
};
const norm = (s) => String(s || '').toLowerCase().replace(/[_\-:]/g, ' ').replace(/\s+/g, ' ').trim();

function pick(row, field) {
  const keys = Object.keys(row);
  for (const alias of ALIASES[field]) {
    const k = keys.find((x) => norm(x) === alias);
    if (k && row[k] !== '') return row[k];
  }
  for (const alias of ALIASES[field]) {
    const k = keys.find((x) => norm(x).includes(alias));
    if (k && row[k] !== '') return row[k];
  }
  return '';
}
const toNumber = (v) => {
  if (String(v ?? '').trim() === '') return NaN; // an empty cell is "missing", not zero
  const n = Number(String(v ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^\d.,-]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};

/** "Rice 0.2; Chicken 0.25 kg" -> [{ name, qty }] matched against known ingredients. */
function parseRecipe(text, ingredients) {
  const byName = new Map(ingredients.map((i) => [norm(i.name), i]));
  const out = [];
  const unknown = [];
  for (const part of String(text || '').split(/[;|\n]+/).map((p) => p.trim()).filter(Boolean)) {
    const m = part.match(/^(.*?)[\s:x×]*([\d.]+)\s*(kg|g|l|ml|pcs|pc)?$/i);
    const name = norm(m ? m[1] : part);
    let qty = m ? Number(m[2]) : NaN;
    const ing = byName.get(name) || [...byName.entries()].find(([k]) => k.includes(name) || name.includes(k))?.[1];
    if (!ing || !(qty > 0)) { unknown.push(part); continue; }
    const unit = m?.[3]?.toLowerCase();
    if (unit === 'g' && ing.unit === 'kg') qty /= 1000;
    if (unit === 'ml' && ing.unit === 'L') qty /= 1000;
    out.push({ ingredientId: ing.id, qty });
  }
  return { recipe: out, unknown };
}

function rowsToDishes(rows, ingredients) {
  const dishes = [];
  const skipped = [];
  rows.forEach((row, i) => {
    const name = pick(row, 'name');
    const price = toNumber(pick(row, 'price'));
    if (!name || !(price >= 0)) { skipped.push({ row: i + 2, reason: !name ? 'no name' : 'no price' }); return; }
    const { recipe, unknown } = parseRecipe(pick(row, 'ingredients'), ingredients);
    dishes.push({ name: name.slice(0, 80), category: (pick(row, 'category') || 'Menu').slice(0, 40), price, description: pick(row, 'description').slice(0, 200), recipe, unknownIngredients: unknown });
  });
  return { dishes, skipped };
}

function rowsToIngredients(rows) {
  const items = [];
  const skipped = [];
  rows.forEach((row, i) => {
    const name = pick(row, 'name');
    if (!name) { skipped.push({ row: i + 2, reason: 'no name' }); return; }
    const shelf = toNumber(pick(row, 'shelfLifeDays'));
    const qty = toNumber(pick(row, 'qty'));
    items.push({ name: name.slice(0, 80), unit: (pick(row, 'unit') || 'kg').slice(0, 12), category: (pick(row, 'category') || 'General').slice(0, 40),
      shelfLifeDays: shelf > 0 ? shelf : 7, qty: qty >= 0 ? qty : null, barcode: pick(row, 'barcode').slice(0, 64) });
  });
  return { items, skipped };
}

module.exports = { parseCSV, rowsToDishes, rowsToIngredients, parseRecipe, toNumber };
