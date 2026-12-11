'use strict';
/* Insights: Ramadan mode and true profit per channel. */

const WINDOW_LABELS = { day: 'Daytime', preIftar: 'Before iftar', iftar: 'Iftar rush', evening: 'Evening', suhoor: 'Suhoor' };

/** Expected portions per hour as small bars, with iftar and suhoor marked. */
function hourlyChart(hourly, iftar, suhoor) {
  const max = Math.max(1, ...hourly);
  const ih = Number(iftar.slice(0, 2));
  const sh = Number(suhoor.slice(0, 2));
  const w = 24 * 22;
  return `<svg class="hours" viewBox="0 0 ${w} 140" role="img" aria-label="${t('Expected portions by hour')}">
    ${hourly.map((v, h) => {
      const bh = Math.max(2, (v / max) * 100);
      const cls = h >= ih && h < ih + 3 ? 'peak' : h < sh ? 'suhoor' : '';
      return `<rect class="${cls}" x="${h * 22 + 3}" y="${110 - bh}" width="16" height="${bh}" rx="3"><title>${hhmmLabel(h)} · ${num(v, 0)}</title></rect>`;
    }).join('')}
    ${[0, 6, 12, 18].map((h) => `<text x="${h ? h * 22 + 11 : 2}" y="130" text-anchor="${h ? 'middle' : 'start'}">${digits(String(h).padStart(2, '0'))}:00</text>`).join('')}
    <line x1="${ih * 22}" x2="${ih * 22}" y1="0" y2="112" class="mark"/><text x="${ih * 22 + 4}" y="12" class="mark-label">${t('Iftar')} ${digits(iftar)}</text>
  </svg>`;
}
const hhmmLabel = (h) => digits(`${String(h).padStart(2, '0')}:00`);

views.ramadan = async () => {
  const [{ status: st, plan }, cities] = await Promise.all([api('GET', `/api/branches/${state.branchId}/ramadan`), api('GET', '/api/cities')]);
  state.ramadan = st;
  const s = st.settings;
  const head = st.active
    ? (st.inDates ? t('Ramadan Kareem – day {d} of Ramadan, {n} days to go', { d: st.dayNumber, n: st.daysLeft }) : t('Ramadan planning is switched on (outside the Ramadan dates)'))
    : st.daysUntil ? t('Ramadan starts in {n} days ({date})', { n: st.daysUntil, date: digits(st.start) }) : t('Ramadan mode is off');
  return `
  <div class="page-head"><div><h1>${t('Ramadan mode')}</h1><p>${esc(head)}</p></div>
    <div class="seg">${[['auto', 'Automatic'], ['on', 'On now'], ['off', 'Off']].map(([m, l]) => `<button type="button" data-rmode="${m}" class="${s.mode === m ? 'on' : ''}">${t(l)}</button>`).join('')}</div></div>

  <section class="ramadan-hero card ${st.active ? 'on' : ''}">
    <div class="r-times">
      <div><span>${t('Suhoor ends')}</span><b>${digits(st.today.suhoorEnds)}</b></div>
      <div><span>${t('Iftar')}</span><b>${digits(st.today.iftar)}</b></div>
      <div><span>${t('Prep ready by')}</span><b>${digits(plan.prepBy)}</b></div>
      <div><span>${t('Demand vs a normal day')}</span><b>×${digits(String(plan.uplift))}</b><small>${t(plan.source === 'learned' ? 'learned from {n} days of Ramadan orders' : 'your estimate', { n: plan.ramadanDaysOfData })}</small></div>
    </div>
    <p class="muted small">${t('Times for {city} on {date}, calculated from the sun. Use the official prayer timetable for exact times.', { city: esc(t(st.city.name)), date: digits(st.today.date) })}
      ${st.fromCalendar ? t('Ramadan {y} dates come from the Umm al-Qura calendar and may move by a day with the moon sighting.', { y: digits(String(st.hijriYear)) }) : ''}</p>
    <div class="actions"><button type="button" class="btn sm" id="rSettings">${t('Ramadan settings')}</button></div>
  </section>

  ${st.active ? '' : `<div class="callout">${t('These are the numbers Muratab will plan with during Ramadan. Choose “On now” to switch the whole platform to Ramadan forecasting today.')}</div>`}

  <section class="grid cols-2">
    <div class="card"><div class="card-head"><h2>${t('A Ramadan day')}</h2><span class="muted">${t('expected portions by hour')}</span></div>
      <div class="card-body">${hourlyChart(plan.hourly, st.today.iftar, st.today.suhoorEnds)}
        <div class="win-list">${plan.windows.map((w) => `<div><span class="win-dot win-${w.id}"></span><strong>${t(WINDOW_LABELS[w.id])}</strong><span class="muted">${digits(w.from)}–${digits(w.to)}</span><b class="num">${num(w.portions, 0)}</b></div>`).join('')}</div>
      </div></div>
    <div class="card"><div class="card-head"><h2>${t('Prepare before sunset')}</h2><span class="muted">${t('by {time}', { time: digits(plan.prepBy) })}</span></div>
      <div class="list">${plan.dishes.slice(0, 8).map((d) => `<div class="list-item"><strong>${esc(d.name)}</strong><span><b class="num">${num(d.beforeSunset, 0)}</b> <span class="muted">${t('portions')}</span></span></div>`).join('') || `<div class="empty">${t('No orders yet to plan from.')}</div>`}</div></div>
  </section>

  <div class="card"><div class="card-head"><h2>${t('Ingredients for the iftar rush')} · ${esc(branchName(state.branchId))}</h2>
    ${plan.ingredients.some((i) => i.short) ? `<button type="button" class="btn sm primary" data-go-view="dashboard">${t('Order or transfer what’s short')}</button>` : ''}</div>
    <div class="table-wrap"><table><thead><tr><th>${t('Ingredient')}</th><th class="num">${t('Needed before sunset')}</th><th class="num">${t('On hand')}</th><th class="num">${t('Short')}</th></tr></thead>
    <tbody>${plan.ingredients.slice(0, 12).map((i) => `<tr><td>${esc(ingName(i.ingredientId))}</td><td class="num">${num(i.need, 2)} ${esc(ingUnit(i.ingredientId))}</td><td class="num">${num(i.have, 2)}</td>
      <td class="num">${i.short ? `<span class="chip s-critical">${num(i.short, 2)}</span>` : `<span class="chip s-ok">${t('Enough')}</span>`}</td></tr>`).join('')}</tbody></table></div></div>

  <p class="muted small">${t('While Ramadan mode is on, every stock forecast, reorder suggestion and purchase order check uses the Ramadan demand. Orders that would outlast their shelf life, or Ramadan itself, are flagged on the Suppliers page.')}</p>`;
};

views.ramadan.bind = (root) => {
  root.querySelectorAll('[data-rmode]').forEach((b) => b.addEventListener('click', () => act(() => api('PATCH', '/api/ramadan', { mode: b.dataset.rmode }), t('Saved'))));
  root.querySelectorAll('[data-go-view]').forEach((b) => b.addEventListener('click', () => { state.view = b.dataset.goView; render(); }));
  $('#rSettings', root).addEventListener('click', async () => {
    const cities = await api('GET', '/api/cities');
    const s = state.ramadan.settings;
    modal(`<h2>${t('Ramadan settings')}</h2>
      <div class="row"><label>${t('City for prayer times')}<select name="city">${Object.entries(cities).map(([id, c]) => `<option value="${id}" ${s.city === id ? 'selected' : ''}>${esc(t(c.name))}</option>`).join('')}</select></label>
      <label>${t('Demand vs a normal day')}<input name="uplift" type="number" min="0.5" max="3" step="0.05" value="${s.uplift}"></label></div>
      <div class="edit-head">${t('Share of the day’s orders')}</div>
      <div class="form-grid">${Object.entries(WINDOW_LABELS).map(([k, l]) => `<label>${t(l)} (%)<input name="sh_${k}" type="number" min="0" max="100" step="1" value="${Math.round(s.shares[k] * 100)}"></label>`).join('')}</div>
      <div class="row"><label>${t('First day (optional)')}<input name="startOverride" type="date" value="${esc(s.startOverride)}"></label><label>${t('Last day (optional)')}<input name="endOverride" type="date" value="${esc(s.endOverride)}"></label></div>
      <p class="muted" style="margin:0">${t('Leave the dates empty to follow the calendar. Once Ramadan has started, Muratab learns the real demand from your orders after three days.')}</p>
      ${modalFoot('Save')}`,
    async (d) => {
      const shares = Object.fromEntries(Object.keys(WINDOW_LABELS).map((k) => [k, Number(d[`sh_${k}`]) / 100]));
      await api('PATCH', '/api/ramadan', { city: d.city, uplift: Number(d.uplift), shares, startOverride: d.startOverride, endOverride: d.endOverride });
      toast(t('Saved'));
    }, { wide: true });
  });
};

// ---------- true profit per channel ----------
views.profit = async () => {
  const r = await api('GET', '/api/profit');
  state.profit = r;
  const chans = r.channels.filter((c) => c.enabled || c.orders);
  const verdict = (c) => c.netPerOrder == null ? chip('idle', 'No orders yet') : c.netPerOrder > 0 ? chip('ok', 'Makes money') : chip('critical', 'Loses money');
  const cell = (x) => `<td class="num ${x.losing ? 'loss' : ''}" title="${esc(t('Sells for {s} · commission {c} · packaging {p}', { s: price(x.sell), c: price(x.commission), p: price(x.packaging) }))}">
    <b>${price(x.net)}</b><span class="sub ${x.losing ? 'up' : 'muted'}">${num(x.marginPct, 1)}%</span></td>`;
  return `
  <div class="page-head"><div><h1>${t('True profit per channel')}</h1><p>${t('What each dish and order really earns after food cost and the app’s cut (before rent and staff).')}</p></div>
    <button type="button" class="btn" id="costsBtn">${t('Channel costs')}</button></div>
  ${r.exampleRates ? `<div class="callout">${t('These use example commission rates. Enter the rates from your own contracts under “Channel costs” for real numbers.')}</div>` : ''}
  <section class="tiles">${chans.map((c) => `<div class="tile static">
    <span class="tile-label">${esc(channelName(c.id))} ${verdict(c)}</span>
    <span class="tile-value">${c.netPerOrder == null ? '—' : price(c.netPerOrder)}</span>
    <span class="tile-note">${c.netPerOrder == null ? '' : t('profit per order · {m}% margin · {n} orders in {d} days', { m: num(c.marginPct, 1), n: num(c.orders, 0), d: r.days })}</span>
    ${c.commission ? `<span class="tile-note">${t('Paid to the app: {v}', { v: money(c.commission + c.fees) })}</span>` : ''}
  </div>`).join('')}</section>

  <div class="card"><div class="card-head"><h2>${t('Profit per dish')}</h2><span class="muted">${t('red = loses money on that channel')}</span></div>
    <div class="table-wrap"><table class="profit-table"><thead><tr><th>${t('Dish')}</th><th class="num">${t('Price')}</th><th class="num">${t('Food cost')}</th>${chans.map((c) => `<th class="num">${esc(channelName(c.id))}</th>`).join('')}</tr></thead>
    <tbody>${r.dishes.map((d) => `<tr><td><strong>${esc(d.name)}</strong>${d.noRecipe ? `<span class="sub up">${t('No recipe – food cost unknown')}</span>` : ''}</td>
      <td class="num">${price(d.price)}</td><td class="num">${price(d.foodCost)}</td>${chans.map((c) => cell(d.byChannel[c.id])).join('')}</tr>`).join('')}</tbody></table></div></div>

  ${(() => {
    const ideas = r.dishes.flatMap((d) => chans.filter((c) => c.costs.commissionPct > 0).map((c) => ({ d, c, x: d.byChannel[c.id] }))).filter(({ x }) => x.matchDineInPrice && x.matchDineInPrice > x.sell * 1.05).sort((a, b) => (b.x.matchDineInPrice - b.x.sell) - (a.x.matchDineInPrice - a.x.sell)).slice(0, 4);
    return ideas.length ? `<div class="card"><div class="card-head"><h2>${t('Price ideas')}</h2></div><div class="list">${ideas.map(({ d, c, x }) => `<div class="list-item"><span>${t('{dish} on {app}: charge {p} to earn the same as dine-in (now {now})', { dish: `<strong>${esc(d.name)}</strong>`, app: esc(channelName(c.id)), p: `<b>${price(x.matchDineInPrice)}</b>`, now: price(x.sell) })}</span></div>`).join('')}</div></div>` : '';
  })()}`;
};

views.profit.bind = (root) => {
  $('#costsBtn', root).addEventListener('click', () => {
    const chans = state.profit.channels;
    const f = (c, k, label, step = 0.1) => `<label>${t(label)}<input name="${c.id}_${k}" type="number" step="${step}" value="${c.costs[k]}"></label>`;
    modal(`<h2>${t('Channel costs')}</h2><p class="muted" style="margin:0">${t('Use the rates in your contract with each app. Card fees apply to dine-in and takeaway too.')}</p>
      ${chans.map((c) => `<div class="edit-rows"><div class="edit-head">${esc(channelName(c.id))}</div><div class="form-grid">
        ${f(c, 'commissionPct', 'Commission %')}${f(c, 'paymentPct', 'Card / payment fee %')}${f(c, 'orderFee', 'Fixed fee per order', 0.5)}${f(c, 'packagingPerItem', 'Packaging per item', 0.25)}${f(c, 'priceMarkupPct', 'Menu price difference %', 1)}
      </div></div>`).join('')}
      ${modalFoot('Save')}`,
    async (d) => {
      const body = {};
      for (const c of chans) body[c.id] = Object.fromEntries(['commissionPct', 'paymentPct', 'orderFee', 'packagingPerItem', 'priceMarkupPct'].map((k) => [k, Number(d[`${c.id}_${k}`])]));
      await api('PATCH', '/api/profit/costs', body);
      toast(t('Saved'));
    }, { wide: true });
  });
};
