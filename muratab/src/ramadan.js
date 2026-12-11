'use strict';
/**
 * Ramadan mode: when Ramadan is on, demand moves from lunch to the iftar and suhoor peaks.
 *
 * - Dates come from the Umm al-Qura Hijri calendar built into JavaScript (Intl). Official
 *   dates depend on the moon sighting and can move by a day, so owners can override them.
 * - Iftar (sunset / Maghrib) and suhoor (Fajr) times are calculated from the sun's position
 *   for the restaurant's city. They are close estimates; the official prayer timetable
 *   (e.g. IACAD in Dubai, Awqaf) is the reference.
 * - Demand: a daily uplift and a share per time window. Until real Ramadan orders exist these
 *   are owner-set estimates; after 3 days of Ramadan orders the uplift is learned from them.
 */
const { DAY_MS, round } = require('./util');

const CITIES = {
  dubai: { name: 'Dubai', lat: 25.2048, lng: 55.2708, tz: 4 },
  abu_dhabi: { name: 'Abu Dhabi', lat: 24.4539, lng: 54.3773, tz: 4 },
  sharjah: { name: 'Sharjah', lat: 25.3463, lng: 55.4209, tz: 4 },
  al_ain: { name: 'Al Ain', lat: 24.2075, lng: 55.7447, tz: 4 },
  ras_al_khaimah: { name: 'Ras Al Khaimah', lat: 25.8007, lng: 55.9762, tz: 4 },
  fujairah: { name: 'Fujairah', lat: 25.1288, lng: 56.3265, tz: 4 },
  riyadh: { name: 'Riyadh', lat: 24.7136, lng: 46.6753, tz: 3 },
  doha: { name: 'Doha', lat: 25.2854, lng: 51.531, tz: 3 },
  kuwait: { name: 'Kuwait City', lat: 29.3759, lng: 47.9774, tz: 3 },
  manama: { name: 'Manama', lat: 26.2285, lng: 50.586, tz: 3 },
  muscat: { name: 'Muscat', lat: 23.588, lng: 58.3829, tz: 4 },
};

const DEFAULTS = () => ({
  mode: 'auto', // auto: on during Ramadan dates · on: always (planning / preview) · off
  city: 'dubai',
  uplift: 1.25, // total portions per day vs a normal day
  shares: { day: 0.06, preIftar: 0.14, iftar: 0.5, evening: 0.12, suhoor: 0.18 },
  startOverride: '',
  endOverride: '',
});

const hijri = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { timeZone: 'Asia/Dubai', month: 'numeric', day: 'numeric', year: 'numeric' });
function hijriParts(ms) {
  return Object.fromEntries(hijri.formatToParts(new Date(ms)).filter((p) => p.type !== 'literal').map((p) => [p.type, Number.parseInt(p.value, 10)]));
}
const ymd = (ms, tz = 4) => new Date(ms + tz * 3600000).toISOString().slice(0, 10);
const dayStart = (dateStr, tz = 4) => Date.parse(`${dateStr}T00:00:00Z`) - tz * 3600000;

/** The current Ramadan, or the next one, as local dates. */
function ramadanDates(nowMs, tz = 4) {
  let d = dayStart(ymd(nowMs, tz), tz) + 12 * 3600000;
  if (hijriParts(d).month === 9) {
    while (hijriParts(d - DAY_MS).month === 9) d -= DAY_MS;
  } else {
    for (let i = 0; i < 400 && hijriParts(d).month !== 9; i++) d += DAY_MS;
  }
  const start = d;
  let end = start;
  while (hijriParts(end + DAY_MS).month === 9) end += DAY_MS;
  return { start: ymd(start, tz), end: ymd(end, tz), hijriYear: hijriParts(start).year };
}

/** Sun times for a local date (NOAA approximation). Returns minutes after local midnight. */
function sunTimes(dateStr, { lat, lng, tz }) {
  const date = new Date(`${dateStr}T12:00:00Z`);
  const n = Math.floor((date - Date.UTC(date.getUTCFullYear(), 0, 0)) / DAY_MS);
  const g = (2 * Math.PI / 365) * (n - 1);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const rad = (x) => (x * Math.PI) / 180;
  const ha = (zenith) => (Math.acos(Math.cos(rad(zenith)) / (Math.cos(rad(lat)) * Math.cos(decl)) - Math.tan(rad(lat)) * Math.tan(decl)) * 180) / Math.PI;
  const at = (zenith, rising) => 720 - 4 * (lng + (rising ? 1 : -1) * ha(zenith)) - eq + tz * 60;
  return {
    fajr: Math.round(at(108.2, true)), // UAE convention: sun 18.2° below the horizon
    sunrise: Math.round(at(90.833, true)),
    maghrib: Math.round(at(90.833, false) + 2), // sunset plus a short precaution
  };
}
const hhmm = (min) => `${String(Math.floor(((min % 1440) + 1440) % 1440 / 60)).padStart(2, '0')}:${String(((min % 60) + 60) % 60).padStart(2, '0')}`;

/** Ramadan status for the profile's settings at a moment in time. */
function status(settings, nowMs) {
  const s = { ...DEFAULTS(), ...(settings || {}) };
  const city = CITIES[s.city] || CITIES.dubai;
  const auto = ramadanDates(nowMs, city.tz);
  const start = s.startOverride || auto.start;
  const end = s.endOverride || auto.end;
  const today = ymd(nowMs, city.tz);
  const inDates = today >= start && today <= end;
  const active = s.mode === 'on' || (s.mode === 'auto' && inDates);
  const daysUntil = Math.round((dayStart(start, city.tz) - dayStart(today, city.tz)) / DAY_MS);
  const daysLeft = inDates ? Math.round((dayStart(end, city.tz) - dayStart(today, city.tz)) / DAY_MS) + 1 : null;
  const sun = sunTimes(today, city);
  return {
    settings: s, city: { id: s.city, ...city }, active, inDates, start, end, hijriYear: auto.hijriYear,
    fromCalendar: !s.startOverride && !s.endOverride,
    dayNumber: inDates ? Math.round((dayStart(today, city.tz) - dayStart(start, city.tz)) / DAY_MS) + 1 : null,
    daysUntil: daysUntil > 0 ? daysUntil : null, daysLeft,
    today: { date: today, suhoorEnds: hhmm(sun.fajr), sunrise: hhmm(sun.sunrise), iftar: hhmm(sun.maghrib), fajrMin: sun.fajr, iftarMin: sun.maghrib },
  };
}

/** Time windows of a Ramadan day, in minutes after midnight. */
function windows(st) {
  const { fajrMin: fajr, iftarMin: iftar } = st.today;
  return [
    { id: 'day', from: fajr, to: iftar - 90 },
    { id: 'preIftar', from: iftar - 90, to: iftar },
    { id: 'iftar', from: iftar, to: iftar + 150 },
    { id: 'evening', from: iftar + 150, to: 24 * 60 },
    { id: 'suhoor', from: 0, to: fajr },
  ];
}

/**
 * Today's Ramadan plan for one branch: expected portions per dish per window, the
 * "prepare before sunset" list, and the ingredients it needs against stock on hand.
 */
function plan({ st, menu, orders, branchId, stock, nowMs }) {
  const s = st.settings;
  const since = nowMs - 14 * DAY_MS;
  const ramadanStart = dayStart(st.start, st.city.tz);
  const base = {};
  const during = {};
  const days = { base: new Set(), during: new Set() };
  for (const o of orders) {
    if (o.branchId !== branchId || ['rejected', 'cancelled'].includes(o.status)) continue;
    const t = Date.parse(o.at);
    if (t < since || t > nowMs) continue;
    const bucket = st.inDates && t >= ramadanStart ? 'during' : 'base';
    days[bucket].add(ymd(t, st.city.tz));
    for (const i of o.items) (bucket === 'base' ? base : during)[i.menuItemId] = ((bucket === 'base' ? base : during)[i.menuItemId] || 0) + i.qty;
  }
  const baseDays = Math.max(1, days.base.size);
  const duringDays = days.during.size;
  const baseTotal = Object.values(base).reduce((a, b) => a + b, 0) / baseDays;
  let uplift = s.uplift;
  let source = 'estimate';
  if (duringDays >= 3 && baseTotal > 0) {
    uplift = round(Object.values(during).reduce((a, b) => a + b, 0) / duringDays / baseTotal, 2);
    source = 'learned';
  }
  const shareSum = Object.values(s.shares).reduce((a, b) => a + b, 0) || 1;
  const share = Object.fromEntries(Object.entries(s.shares).map(([k, v]) => [k, v / shareSum]));
  const wins = windows(st);

  const dishes = menu.map((m) => {
    const perDay = ((base[m.id] || 0) / baseDays) * uplift;
    const byWindow = Object.fromEntries(wins.map((w) => [w.id, Math.round(perDay * share[w.id])]));
    return { menuItemId: m.id, name: m.name, perDay: Math.round(perDay), byWindow, beforeSunset: byWindow.preIftar + byWindow.iftar };
  }).filter((d) => d.perDay > 0).sort((a, b) => b.beforeSunset - a.beforeSunset);

  // ingredients needed for everything served from 90 min before iftar until the end of the iftar rush
  const need = {};
  for (const d of dishes) {
    const m = menu.find((x) => x.id === d.menuItemId);
    for (const r of m.recipe) need[r.ingredientId] = (need[r.ingredientId] || 0) + r.qty * d.beforeSunset;
  }
  const ingredients = Object.entries(need).map(([ingredientId, qty]) => {
    const have = stock[ingredientId] || 0;
    return { ingredientId, need: round(qty, 2), have: round(have, 2), short: round(Math.max(0, qty - have), 2) };
  }).sort((a, b) => b.short - a.short || b.need - a.need);

  // expected portions per hour, for the day's curve
  const hourly = Array.from({ length: 24 }, () => 0);
  const total = dishes.reduce((a, d) => a + d.perDay, 0);
  for (const w of wins) {
    const len = Math.max(1, w.to - w.from);
    for (let m = w.from; m < w.to; m++) hourly[Math.floor(((m % 1440) + 1440) % 1440 / 60)] += (total * share[w.id]) / len;
  }

  return {
    uplift, source, ramadanDaysOfData: duringDays, prepBy: hhmm(st.today.iftarMin - 60),
    windows: wins.map((w) => ({ id: w.id, from: hhmm(w.from), to: hhmm(w.to), share: round(share[w.id], 3), portions: dishes.reduce((a, d) => a + d.byWindow[w.id], 0) })),
    dishes, ingredients, hourly: hourly.map((v) => Math.round(v)),
  };
}

/**
 * Over-ordering check for a purchase line: will it last longer than it keeps, or longer
 * than Ramadan's extra demand lasts? `usage` is the expected daily usage (Ramadan-adjusted).
 */
function overOrderWarnings({ qty, onHand, incoming, usage, shelfLifeDays, st }) {
  const warnings = [];
  if (!(usage > 0)) return qty > 0 ? [{ code: 'NO_USAGE', days: null }] : warnings;
  const cover = (onHand + incoming + qty) / usage;
  if (cover > shelfLifeDays * 1.05) warnings.push({ code: 'SPOILS', days: round(cover, 1), shelfLifeDays });
  if (st?.active && st.daysLeft != null && shelfLifeDays <= 30 && cover > st.daysLeft + 5) {
    warnings.push({ code: 'PAST_RAMADAN', days: round(cover, 1), daysLeft: st.daysLeft });
  }
  return warnings;
}

module.exports = { CITIES, DEFAULTS, ramadanDates, sunTimes, status, plan, overOrderWarnings, hhmm };
