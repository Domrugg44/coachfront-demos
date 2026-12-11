// Coachfront client-site script: navigation, booking widget, lead form, schedule tabs.
// Talks to the Coachfront API. If the API cannot be reached (for example when the
// page is opened straight from disk), booking runs in a clearly labelled demo mode
// that computes times locally and sends nothing.
import { availableSlots, localNow, addDaysStr, weekdayOf } from './availability.js';

const cfg = JSON.parse(document.getElementById('cf-site')?.textContent || '{}');
const API = `${(cfg.apiBase || '').replace(/\/$/, '')}/api/sites/${encodeURIComponent(cfg.slug)}`;
let offline = location.protocol === 'file:' || cfg.staticDemo === true;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function fmtTime(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
function fmtDate(date, opts = { weekday: 'long', month: 'long', day: 'numeric' }) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });
}

async function api(path, options = {}) {
  if (offline) throw Object.assign(new Error('offline'), { offline: true });
  let res;
  try {
    res = await fetch(`${API}${path}`, { headers: { 'Content-Type': 'application/json' }, ...options });
  } catch {
    offline = true;
    throw Object.assign(new Error('offline'), { offline: true });
  }
  const isJson = (res.headers.get('content-type') || '').includes('application/json');
  const data = await res.json().catch(() => ({}));
  // No Coachfront API behind this page (opened from disk or a static host): run as a demo.
  if (!isJson || (res.status === 404 && data.error === 'Site not found')) {
    offline = true;
    throw Object.assign(new Error('offline'), { offline: true });
  }
  if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: res.status, fields: data.fields });
  return data;
}

// ---------- navigation ----------
function initNav() {
  const toggle = $('.nav-toggle');
  const nav = $('#site-nav');
  if (!toggle || !nav) return;
  const set = (open) => {
    toggle.setAttribute('aria-expanded', String(open));
    nav.classList.toggle('is-open', open);
  };
  toggle.addEventListener('click', () => set(toggle.getAttribute('aria-expanded') !== 'true'));
  nav.addEventListener('click', (e) => e.target.closest('a') && set(false));
  document.addEventListener('keydown', (e) => e.key === 'Escape' && set(false));
}

// ---------- form helpers ----------
function showFieldErrors(form, fields = {}) {
  $$('[data-error-for]', form).forEach((p) => {
    const name = p.dataset.errorFor;
    const input = form.elements[name];
    const msg = fields[name] || '';
    p.textContent = msg;
    if (input) {
      if (msg) {
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', p.id || (p.id = `${input.id}-err`));
      } else {
        input.removeAttribute('aria-invalid');
      }
    }
  });
  const first = Object.keys(fields).map((n) => form.elements[n]).find(Boolean);
  if (first) first.focus();
}
function validateBasic(form) {
  const fields = {};
  const name = form.elements.name?.value.trim();
  const email = form.elements.email?.value.trim();
  if (form.elements.name && !name) fields.name = 'Please enter your name.';
  if (form.elements.email && !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email || '')) fields.email = 'Please enter a valid email address.';
  const phone = form.elements.phone?.value.trim();
  if (phone && phone.replace(/\D/g, '').length < 7) fields.phone = 'Please enter a valid phone number.';
  return fields;
}
function setStatus(el, text, kind) {
  if (!el) return;
  el.textContent = text;
  el.className = `form-status${kind ? ` ${kind}` : ''}`;
}

// ---------- lead form ----------
function initLeadForms() {
  $$('[data-lead-form]').forEach((form) => {
    const status = $('[data-form-status]', form);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errors = validateBasic(form);
      showFieldErrors(form, errors);
      if (Object.keys(errors).length) return setStatus(status, 'Please check the highlighted fields.', 'err');
      const btn = $('button[type="submit"]', form);
      btn.disabled = true;
      setStatus(status, 'Sending...');
      const body = Object.fromEntries(new FormData(form));
      body.consent = form.elements.consent?.checked === true;
      body.page = location.pathname;
      try {
        await api('/leads', { method: 'POST', body: JSON.stringify(body) });
        form.reset();
        setStatus(status, `Thanks! Your message was sent. ${cfg.business?.name || 'We'} will be in touch soon - check your inbox for a confirmation.`, 'ok');
      } catch (err) {
        if (err.offline) setStatus(status, cfg.demo || cfg.concept ? 'This is a demo site, so nothing was sent. On a live Coachfront site this message goes straight to the owner and the visitor gets an instant reply.' : 'Demo mode: this form is not connected right now, so nothing was sent.', cfg.demo || cfg.concept ? 'ok' : 'err');
        else {
          showFieldErrors(form, err.fields || {});
          setStatus(status, err.message || 'Something went wrong. Please try again.', 'err');
        }
      } finally {
        btn.disabled = false;
      }
    });
  });
}

// ---------- schedule tabs (gym) ----------
function initTabs() {
  $$('[data-tabs]').forEach((root) => {
    const tabs = $$('[role="tab"]', root);
    const select = (tab, focus) => {
      tabs.forEach((t) => {
        const on = t === tab;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        $(`#${t.getAttribute('aria-controls')}`).hidden = !on;
      });
      if (focus) tab.focus();
    };
    // Open on today's weekday if it has classes.
    const today = cfg.booking?.timezone ? weekdayOf(localNow(cfg.booking.timezone).date) : null;
    const todayTab = tabs.find((t) => t.id === `tab-${today}`);
    if (todayTab) select(todayTab, false);
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => select(tab, false));
      tab.addEventListener('keydown', (e) => {
        const dir = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (dir) select(tabs[(i + dir + tabs.length) % tabs.length], true);
        if (e.key === 'Home') select(tabs[0], true);
        if (e.key === 'End') select(tabs[tabs.length - 1], true);
      });
    });
  });
}

// ---------- booking ----------
async function getSlots(service, date) {
  try {
    return await api(`/availability?service=${encodeURIComponent(service.id)}&date=${date}`);
  } catch (err) {
    if (!err.offline) throw err;
    return availableSlots(cfg, service, date, []);
  }
}

function openDays(service, count) {
  const tz = cfg.booking.timezone;
  const start = localNow(tz).date;
  const days = [];
  for (let i = 0; i <= cfg.booking.daysAhead && days.length < count; i++) {
    const d = addDaysStr(start, i);
    const wd = weekdayOf(d);
    const open = service.mode === 'class' ? (cfg.schedule || []).some((c) => c.day === wd) : (cfg.booking.hours[wd] || []).length > 0;
    if (open) days.push(d);
  }
  return days;
}

function icsFor(booking) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const [h, m] = booking.time.split(':').map(Number);
  const startMin = h * 60 + m;
  const endMin = startMin + (booking.duration || 60);
  const t = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}${String(min % 60).padStart(2, '0')}00`;
  const d = booking.date.replace(/-/g, '');
  const esc = (s) => String(s).replace(/[\\,;]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Coachfront//Booking//EN', 'BEGIN:VEVENT',
    `UID:${booking.id || stamp}@coachfront`, `DTSTAMP:${stamp}`,
    `DTSTART;TZID=${booking.timezone}:${d}T${t(startMin)}`, `DTEND;TZID=${booking.timezone}:${d}T${t(endMin)}`,
    `SUMMARY:${esc(`${booking.service} - ${cfg.business?.name || ''}`)}`,
    cfg.contact?.address ? `LOCATION:${esc(cfg.contact.address)}` : '',
    'END:VEVENT', 'END:VCALENDAR',
  ].filter(Boolean).join('\r\n');
}

function initBooking() {
  const root = $('[data-booking]');
  if (!root || !cfg.booking?.enabled) return;
  const services = cfg.services || [];
  const state = { service: null, date: null, time: null };
  const panels = Object.fromEntries($$('[data-step]', root).map((p) => [p.dataset.step, p]));
  const progress = $$('[data-progress]', root);

  function go(step) {
    Object.entries(panels).forEach(([k, p]) => (p.hidden = k !== step));
    progress.forEach((li) => (li.dataset.progress === step ? li.setAttribute('aria-current', 'step') : li.removeAttribute('aria-current')));
    const heading = $('.panel-title, h3, legend', panels[step]);
    if (step === 'done') panels.done.focus();
    else if (heading && step !== 'service') {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }

  // Service options
  const optWrap = $('[data-service-options]', root);
  optWrap.innerHTML = '';
  services.forEach((s, i) => {
    const div = document.createElement('div');
    div.className = 'service-option';
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'bk-service', id: `bk-s-${i}`, value: s.id });
    const label = document.createElement('label');
    label.htmlFor = input.id;
    const strong = document.createElement('strong');
    strong.textContent = s.name;
    const meta = document.createElement('span');
    meta.textContent = [s.mode === 'class' ? 'Group class' : `${s.duration} min`, s.price].filter(Boolean).join(' · ');
    label.append(strong, meta);
    div.append(input, label);
    optWrap.append(div);
    input.addEventListener('change', () => chooseService(s));
  });

  function chooseService(s) {
    state.service = s;
    state.date = null;
    state.time = null;
    const radio = $(`input[value="${CSS.escape(s.id)}"]`, optWrap);
    if (radio) radio.checked = true;
    $('[data-selected-service]', root).textContent = s.name;
    renderDates();
    go('time');
  }

  const dateWrap = $('[data-dates]', root);
  const slotWrap = $('[data-slots]', root);
  const slotStatus = $('[data-slot-status]', root);

  function renderDates() {
    dateWrap.innerHTML = '';
    slotWrap.innerHTML = '';
    const days = openDays(state.service, 14);
    if (!days.length) {
      slotStatus.textContent = 'No open days in the next few weeks. Please use the contact form instead.';
      return;
    }
    days.forEach((d) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'date-btn';
      b.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-label', fmtDate(d));
      b.innerHTML = `<span class="dow"></span><span class="dnum"></span><span class="mon"></span>`;
      b.children[0].textContent = fmtDate(d, { weekday: 'short' });
      b.children[1].textContent = fmtDate(d, { day: 'numeric' });
      b.children[2].textContent = fmtDate(d, { month: 'short' });
      b.addEventListener('click', () => chooseDate(d, b));
      dateWrap.append(b);
    });
    // Start on the first day that actually has openings (today is often full or too soon).
    (async () => {
      for (let i = 0; i < Math.min(days.length, 7); i++) {
        const found = await chooseDate(days[i], dateWrap.children[i], true);
        if (found !== 0 || state.date !== days[i]) return; // slots found, an error, or the visitor picked a day
      }
    })();
  }

  async function chooseDate(d, btn, auto = false) {
    state.date = d;
    $$('.date-btn', dateWrap).forEach((x) => x.setAttribute('aria-pressed', String(x === btn)));
    slotWrap.innerHTML = '';
    slotStatus.textContent = 'Loading times...';
    try {
      const { slots } = await getSlots(state.service, d);
      if (state.date !== d) return -1;
      if (!slots.length) {
        slotStatus.textContent = `No open times on ${fmtDate(d)}. Try another day.`;
        return 0;
      }
      if (auto && btn && dateWrap.scrollWidth > dateWrap.clientWidth) dateWrap.scrollLeft = Math.max(0, btn.offsetLeft - dateWrap.offsetLeft - 8);
      slotStatus.textContent = `${slots.length} time${slots.length === 1 ? '' : 's'} available on ${fmtDate(d)}.${offline ? ' (Demo mode)' : ''}`;
      slots.forEach((s) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'slot-btn';
        b.textContent = fmtTime(s.time);
        if (s.label) {
          const small = document.createElement('small');
          small.textContent = s.label + (s.remaining ? ` · ${s.remaining} spot${s.remaining === 1 ? '' : 's'}` : '');
          b.append(small);
        }
        b.addEventListener('click', () => chooseTime(s.time));
        slotWrap.append(b);
      });
      return slots.length;
    } catch (err) {
      slotStatus.textContent = err.message || 'Could not load times. Please try again.';
      return -1;
    }
  }

  function chooseTime(t) {
    state.time = t;
    $('[data-selected-summary]', root).textContent = `${state.service.name} · ${fmtDate(state.date, { weekday: 'short', month: 'short', day: 'numeric' })} at ${fmtTime(t)}`;
    go('details');
  }

  $$('[data-back]', root).forEach((b) => b.addEventListener('click', () => go(b.dataset.back)));
  $('[data-restart]', root)?.addEventListener('click', () => {
    panels.details.reset();
    $$('input[name="bk-service"]', optWrap).forEach((r) => (r.checked = false));
    go('service');
  });

  const form = panels.details;
  const formStatus = $('[data-form-status]', form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errors = validateBasic(form);
    showFieldErrors(form, errors);
    if (Object.keys(errors).length) return setStatus(formStatus, 'Please check the highlighted fields.', 'err');
    const btn = $('button[type="submit"]', form);
    btn.disabled = true;
    setStatus(formStatus, 'Booking...');
    const payload = { ...Object.fromEntries(new FormData(form)), serviceId: state.service.id, date: state.date, time: state.time };
    let booking;
    let demo = false;
    try {
      const out = await api('/bookings', { method: 'POST', body: JSON.stringify(payload) });
      booking = out.booking;
    } catch (err) {
      if (err.offline) {
        demo = true;
        booking = { id: `demo-${Date.now()}`, service: state.service.name, date: state.date, time: state.time, status: 'demo', timezone: cfg.booking.timezone, duration: state.service.duration };
      } else {
        btn.disabled = false;
        if (err.status === 409) {
          setStatus(formStatus, err.message, 'err');
          go('time');
          const pressed = $('.date-btn[aria-pressed="true"]', dateWrap);
          chooseDate(state.date, pressed);
          slotStatus.textContent = err.message;
          return;
        }
        showFieldErrors(form, err.fields || {});
        setStatus(formStatus, err.message || 'Something went wrong. Please try again.', 'err');
        return;
      }
    }
    btn.disabled = false;
    setStatus(formStatus, '');
    const confirmed = booking.status === 'confirmed';
    $('[data-done-title]', root).textContent = demo ? 'Demo booking complete' : confirmed ? "You're booked!" : 'Request received!';
    $('[data-done-text]', root).textContent = `${booking.service} on ${fmtDate(booking.date)} at ${fmtTime(booking.time)}.${demo ? ' This is a demo, so nothing was booked or sent. On a live site the client gets a confirmation email and the owner gets notified.' : confirmed ? ' A confirmation email is on its way.' : ' You will get an email confirmation shortly.'}`;
    const note = $('[data-demo-note]', root);
    note.hidden = !demo;
    note.textContent = demo ? 'Demo mode: booking system not connected here, so this booking was not sent anywhere.' : '';
    const ics = $('[data-ics]', root);
    ics.href = URL.createObjectURL(new Blob([icsFor(booking)], { type: 'text/calendar' }));
    go('done');
  });

  // "Book this" buttons elsewhere on the page
  $$('[data-book-service]').forEach((a) =>
    a.addEventListener('click', () => {
      const s = services.find((x) => x.id === a.dataset.bookService);
      if (s) chooseService(s);
    })
  );

  // "Next opening" chip in the hero
  const chip = $('[data-next-available]');
  if (chip && services[0]) {
    (async () => {
      for (const d of openDays(services[0], 6)) {
        try {
          const { slots } = await getSlots(services[0], d);
          if (slots.length) {
            $('[data-next-text]', chip).textContent = `${fmtDate(d, { weekday: 'short' })} ${fmtTime(slots[0].time)}`;
            chip.hidden = false;
            return;
          }
        } catch {
          return;
        }
      }
    })();
  }
}

initNav();
initLeadForms();
initTabs();
initBooking();
