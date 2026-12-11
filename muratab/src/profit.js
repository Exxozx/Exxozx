'use strict';
/**
 * True profit per channel: what a dish really earns once the delivery app has taken its cut.
 *
 *   net = selling price − food cost (live, best trusted supplier) − commission − payment fee
 *         − packaging − (fixed order fee ÷ items per order)
 *
 * Commission rates differ per restaurant contract. The defaults below are EXAMPLES only;
 * the owner enters their own rates in Profit → Channel costs.
 */
const { round } = require('./util');

const DEFAULT_COSTS = {
  dine_in: { commissionPct: 0, paymentPct: 2.5, orderFee: 0, packagingPerItem: 0, priceMarkupPct: 0 },
  takeaway: { commissionPct: 0, paymentPct: 2.5, orderFee: 0, packagingPerItem: 1, priceMarkupPct: 0 },
  talabat: { commissionPct: 25, paymentPct: 0, orderFee: 2, packagingPerItem: 1.5, priceMarkupPct: 0 },
  deliveroo: { commissionPct: 25, paymentPct: 0, orderFee: 0, packagingPerItem: 1.5, priceMarkupPct: 0 },
  careem: { commissionPct: 22, paymentPct: 0, orderFee: 0, packagingPerItem: 1.5, priceMarkupPct: 0 },
  website: { commissionPct: 0, paymentPct: 3, orderFee: 0, packagingPerItem: 1.5, priceMarkupPct: 0 },
};
const COST_FIELDS = { commissionPct: [0, 60], paymentPct: [0, 15], orderFee: [0, 100], packagingPerItem: [0, 50], priceMarkupPct: [-50, 100] };

function costsFor(channels, id) {
  return { ...DEFAULT_COSTS[id], ...(channels?.[id]?.costs || {}) };
}

function lineNet({ price, foodCost, costs, itemsPerOrder }) {
  const sell = price * (1 + costs.priceMarkupPct / 100);
  const commission = (sell * costs.commissionPct) / 100;
  const payment = (sell * costs.paymentPct) / 100;
  const fixed = costs.orderFee / Math.max(1, itemsPerOrder);
  const net = sell - foodCost - commission - payment - costs.packagingPerItem - fixed;
  return { sell: round(sell, 2), commission: round(commission, 2), payment: round(payment, 2), packaging: costs.packagingPerItem, fixed: round(fixed, 2), net: round(net, 2), marginPct: sell ? round((net / sell) * 100, 1) : 0 };
}

/**
 * @param menuCosts  [{ menuItemId, foodCost }] from the live price snapshot
 * @param bestPrice  ingredientId -> live best trusted unit price
 */
function report({ menu, channels, channelList, orders, menuCosts, bestPrice, nowMs, days = 14 }) {
  const since = nowMs - days * 24 * 3600 * 1000;
  const foodCost = new Map(menuCosts.map((m) => [m.menuItemId, m.foodCost]));
  const stats = {};
  for (const o of orders) {
    const t = Date.parse(o.at);
    if (t < since || t > nowMs || ['rejected', 'cancelled'].includes(o.status)) continue;
    const ch = o.channel || 'dine_in';
    const s = (stats[ch] ||= { orders: 0, items: 0, revenue: 0, food: 0, lines: [] });
    s.orders += o.covers || 1; // batched POS history counts as the orders it stands for
    for (const i of o.items) {
      s.items += i.qty;
      s.revenue += i.qty * (i.unitPrice ?? 0);
    }
    s.food += Object.entries(o.consumption || {}).reduce((a, [id, q]) => a + q * (bestPrice[id] || 0), 0);
  }

  const chans = channelList.map((c) => {
    const costs = costsFor(channels, c.id);
    const s = stats[c.id] || { orders: 0, items: 0, revenue: 0, food: 0 };
    const commission = (s.revenue * costs.commissionPct) / 100;
    const payment = (s.revenue * costs.paymentPct) / 100;
    const packaging = s.items * costs.packagingPerItem;
    const fees = s.orders * costs.orderFee;
    const net = s.revenue - s.food - commission - payment - packaging - fees;
    return {
      id: c.id, name: c.name, kind: c.kind, enabled: Boolean(channels?.[c.id]?.enabled), costs,
      itemsPerOrder: s.orders ? round(s.items / s.orders, 2) : 2.5,
      orders: s.orders, revenue: round(s.revenue, 2), food: round(s.food, 2), commission: round(commission, 2),
      payment: round(payment, 2), packaging: round(packaging, 2), fees: round(fees, 2), net: round(net, 2),
      marginPct: s.revenue ? round((net / s.revenue) * 100, 1) : null,
      netPerOrder: s.orders ? round(net / s.orders, 2) : null,
    };
  });

  const dineIn = chans.find((c) => c.id === 'dine_in');
  const dishes = menu.map((m) => {
    const food = foodCost.get(m.id) ?? 0;
    const byChannel = {};
    for (const c of chans) {
      const r = lineNet({ price: m.price, foodCost: food, costs: c.costs, itemsPerOrder: c.itemsPerOrder });
      // the app price that would earn the same per dish as dine-in
      const target = dineIn ? lineNet({ price: m.price, foodCost: food, costs: dineIn.costs, itemsPerOrder: dineIn.itemsPerOrder }).net : 0;
      const keep = 1 - (c.costs.commissionPct + c.costs.paymentPct) / 100;
      const matchPrice = keep > 0 ? round((target + food + c.costs.packagingPerItem + c.costs.orderFee / Math.max(1, c.itemsPerOrder)) / keep, 2) : null;
      byChannel[c.id] = { ...r, losing: r.net < 0, matchDineInPrice: matchPrice };
    }
    return { menuItemId: m.id, name: m.name, category: m.category, price: m.price, foodCost: round(food, 2), noRecipe: !m.recipe?.length, byChannel };
  });

  return { days, channels: chans, dishes, exampleRates: !channelList.some((c) => channels?.[c.id]?.costs) };
}

module.exports = { DEFAULT_COSTS, COST_FIELDS, costsFor, lineNet, report };
