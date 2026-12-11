// Booking availability. Everything is computed in the business's own local
// time zone using plain "YYYY-MM-DD" and "HH:MM" strings, so no date library
// is needed and daylight-saving changes cannot shift a slot.

export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export const toMinutes = (hhmm) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
};
export const fromMinutes = (mins) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isDate = (s) => DATE_RE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
export const isTime = (s) => TIME_RE.test(s);

// Current local date/time in a given IANA time zone.
export function localNow(timeZone, now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

export function weekdayOf(dateStr) {
  return WEEKDAYS[new Date(`${dateStr}T12:00:00Z`).getUTCDay()];
}

export function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

export function addDaysStr(dateStr, n) {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function bookingSettings(site) {
  const b = site.booking || {};
  return {
    timezone: b.timezone || 'America/New_York',
    slotMinutes: b.slotMinutes || 30,
    leadHours: b.leadHours ?? 12,
    daysAhead: b.daysAhead || 21,
    hours: b.hours || {},
  };
}

/**
 * Returns the bookable start times for one service on one date.
 * @param {object} site      public site config (site.json)
 * @param {object} service   one entry of site.services
 * @param {string} date      YYYY-MM-DD (business local)
 * @param {Array}  existing  bookings on that date for this site (status != cancelled)
 * @param {Date}   now
 * @returns {{date:string, slots:Array<{time:string, remaining?:number}>, reason?:string}}
 */
export function availableSlots(site, service, date, existing = [], now = new Date()) {
  const s = bookingSettings(site);
  if (!isDate(date)) return { date, slots: [], reason: 'invalid_date' };
  const ln = localNow(s.timezone, now);
  const offset = daysBetween(ln.date, date);
  if (offset < 0) return { date, slots: [], reason: 'past' };
  if (offset > s.daysAhead) return { date, slots: [], reason: 'too_far' };
  // Earliest bookable moment, in minutes relative to the start of `date`.
  const earliest = ln.minutes + s.leadHours * 60 - offset * 1440;
  const active = existing.filter((b) => b.status !== 'cancelled');

  if (service.mode === 'class') {
    const capacity = service.capacity || 1;
    const dayClasses = (site.schedule || []).filter((c) => c.day === weekdayOf(date) && (!service.classFilter || service.classFilter.includes(c.name)));
    const slots = [];
    for (const c of dayClasses) {
      if (toMinutes(c.time) < earliest) continue;
      const taken = active.filter((b) => b.service_id === service.id && b.time === c.time).length;
      const remaining = capacity - taken;
      if (remaining > 0) slots.push({ time: c.time, label: c.name, remaining });
    }
    slots.sort((a, b) => toMinutes(a.time) - toMinutes(b.time));
    return { date, slots };
  }

  const duration = service.duration || 60;
  const windows = s.hours[weekdayOf(date)] || [];
  const busy = active
    .filter((b) => b.mode !== 'class')
    .map((b) => [toMinutes(b.time), toMinutes(b.time) + (b.duration || 60)]);
  const slots = [];
  for (const [open, close] of windows) {
    for (let t = toMinutes(open); t + duration <= toMinutes(close); t += s.slotMinutes) {
      if (t < earliest) continue;
      const end = t + duration;
      if (busy.some(([bs, be]) => t < be && end > bs)) continue;
      slots.push({ time: fromMinutes(t) });
    }
  }
  return { date, slots };
}
