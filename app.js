// Cue main window: calls (notes), the live call, presets and settings.

// Empty pieces (null/false/'') are skipped instead of being printed as text.
{
  const rc = Element.prototype.replaceChildren;
  const ap = Element.prototype.append;
  const clean = (kids) => kids.flat(Infinity).filter((k) => k != null && k !== false && k !== '');
  Element.prototype.replaceChildren = function (...kids) { return rc.apply(this, clean(kids)); };
  Element.prototype.append = function (...kids) { return ap.apply(this, clean(kids)); };
}

const rawCall = (ch, arg) => window.cue.invoke(ch, arg);
// See as (viewas.js): the admin previewing Cue as someone else. Every page reads through
// call(), so the preview's read-only rules and filters sit in this one place.
let viewAs = null;
const call = (ch, arg) => (viewAs ? viewAsCall(ch, arg) : rawCall(ch, arg));
// The browser version (cue.synapsemfg.com): everything except recording calls.
const WEB = !!window.cue.web;
document.documentElement.classList.toggle('web', WEB); // app.css: only the web version gets the phone layout
const $view = document.getElementById('view');
const $list = document.getElementById('call-list');
const $nav = document.getElementById('nav');
const $start = document.getElementById('start-wrap');

let route = { view: 'home' };
let liveState = null;
let calls = [];
let info = {};
// A call's notes as one text, to copy or save: without the coach, an old call's review stays out of it.
const wholeNotes = (c) => { const all = NoteText.withCombined(c); return coached() ? noteMarkdown(all) : sendText(all); };
const coached = () => info.coaching !== false; // the live coach, grades, Learn and What wins (src/shared/features.js): off unless Cue was started with them
const onMac = () => info.platform === 'darwin' || (WEB && /Mac/i.test(navigator.platform)); // which keys to name
let presetsCache = null;
let templatesCache = null;
let authState = { configured: false, user: null };

let teamLive = []; // calls live on the team right now (team.js keeps it fresh)
// Our side of a call: Synapse addresses plus everyone on the team list (any domain).
let TEAM_EMAILS = new Set();
// Cue for clients: a note taker that only shows the client's own calls.
// Who the pages are drawn for: you, or the person you're viewing Cue as.
const viewer = () => viewAs || authState.user;
const isClientUser = () => viewer()?.role === 'client';
const isOurs = (e) => /@synapsemfg\.com$/i.test(e || '') || TEAM_EMAILS.has(String(e || '').toLowerCase());
const loadTeamEmails = () => call('team:emails').then((l) => { if (Array.isArray(l) && l.length) TEAM_EMAILS = new Set(l); }).catch(() => {});
// The Master Inbox's icons: the lucide set, 24px grid, 1.5 stroke. move: how it moves under the pointer (app.css, icons).
const lineIcon = (d, move = '') => `<svg class="ln ${move}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON = {
  learn: lineIcon('M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z M22 10v6 M6 12.5V16a6 3 0 0 0 12 0v-3.5'),
  menu: lineIcon('M4 5h16 M4 12h16 M4 19h16'),
  check: lineIcon('M20 6 9 17l-5-5'),
  home: lineIcon('M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8 M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'),
  calls: lineIcon('M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z M14 2v5a1 1 0 0 0 1 1h5 M10 9H8 M16 13H8 M16 17H8'),
  presets: lineIcon('M13 5h8 M13 12h8 M13 19h8 M3 17l2 2 4-4 M3 7l2 2 4-4'),
  settings: lineIcon('M10 5H3 M12 19H3 M14 3v4 M16 17v4 M21 12h-9 M21 19h-5 M21 5h-7 M8 10v4 M8 12H3'),
  chev: lineIcon('M9 18l6-6-6-6'),
  link: lineIcon('M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71 M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'),
  dots: lineIcon('M11 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0 M18 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0 M4 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0'),
  lock: lineIcon('M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-14a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z M7 11V7a5 5 0 0 1 10 0v4'),
  team: lineIcon('M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M16 3.128a4 4 0 0 1 0 7.744 M22 21v-2a4 4 0 0 0-3-3.87 M5 7a4 4 0 1 0 8 0 4 4 0 1 0-8 0'),
  notesTab: lineIcon('M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z M14 2v5a1 1 0 0 0 1 1h5 M10 9H8 M16 13H8 M16 17H8'),
  companyTab: lineIcon('M10 12h4 M10 8h4 M14 21v-3a2 2 0 0 0-4 0v3 M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2 M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16'),
  personTab: lineIcon('M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2 M8 7a4 4 0 1 0 8 0 4 4 0 1 0-8 0'),
  file: lineIcon('M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z M14 2v5a1 1 0 0 0 1 1h5'),
  phone: lineIcon('M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384'),
  filesTab: lineIcon('M12 2 2 7l10 5 10-5-10-5z M2 17l10 5 10-5 M2 12l10 5 10-5'),
  folder: lineIcon('M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z'),
  live: lineIcon('M4.9 19.1a10 10 0 0 1 0-14.2 M7.8 16.2a6 6 0 0 1 0-8.4 M16.2 7.8a6 6 0 0 1 0 8.4 M19.1 4.9a10 10 0 0 1 0 14.2 M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0z'),
  chat: lineIcon('M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719'),
  archive: lineIcon('M3 3h18a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-18a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8 M10 12h4'),
  unarchive: lineIcon('M3 3h18a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-18a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z M4 8v11a2 2 0 0 0 2 2h2 M20 8v11a2 2 0 0 1-2 2h-2 M9 15l3-3 3 3 M12 12v9'),
  trash: lineIcon('M10 11v6 M14 11v6 M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6 M3 6h18 M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'),
  trophy: lineIcon('M6 9H4.5a2.5 2.5 0 0 1 0-5H6 M18 9h1.5a2.5 2.5 0 0 0 0-5H18 M4 22h16 M10 14.7V17c0 .6-.5 1-1 1.2C7.9 18.8 7 20.2 7 22 M14 14.7V17c0 .6.5 1 1 1.2 1.1.6 2 2 2 3.8 M18 2H6v7a6 6 0 0 0 12 0V2z'),
  shield: lineIcon('M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z'),
  plus: lineIcon('M5 12h14 M12 5v14', 'turn'),
  pen: lineIcon('M12 20h9 M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z'),
  picture: lineIcon('M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M3 16l5-5 5 5 3-3 5 5 M15.5 9h.01'),
  globe: lineIcon('M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M2 12h20 M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z'),
  laptop: lineIcon('M4 5h16a1 1 0 0 1 1 1v10H3V6a1 1 0 0 1 1-1z M1 19h22'),
  back: lineIcon('M19 20 9 12l10-8v16z M5 19V5'),
  next: lineIcon('M5 4l10 8-10 8V4z M19 5v14'),
  play: lineIcon('M6 3l14 9-14 9V3z'),
  alert: lineIcon('M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 8v4 M12 16h.01'),
  pause: lineIcon('M6 4h4v16H6z M14 4h4v16h-4z'),
  x: lineIcon('M18 6 6 18 M6 6l12 12', 'turn'),
  search: lineIcon('M21 21l-4.34-4.34 M3 11a8 8 0 1 0 16 0 8 8 0 1 0-16 0'),
  refresh: lineIcon('M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8 M21 3v5h-5 M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16 M8 16H3v5'),
  ring: lineIcon('M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0'),
  ringCheck: lineIcon('M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0 M9 12l2 2 4-4'),
  clock: lineIcon('M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0 M12 6v6l4 2'),
  eye: lineIcon('M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0 M9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0'),
  logout: lineIcon('M16 17l5-5-5-5 M21 12H9 M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4'),
  sun: lineIcon('M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0 M12 2v2 M12 20v2 M4.93 4.93l1.41 1.41 M17.66 17.66l1.41 1.41 M2 12h2 M20 12h2 M6.34 17.66l-1.41 1.41 M19.07 4.93l-1.41 1.41'),
  moon: lineIcon('M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401'),
  up: lineIcon('M5 12l7-7 7 7 M12 19V5'),
  down: lineIcon('M12 5v14 M19 12l-7 7-7-7'),
  left: lineIcon('M15 18l-6-6 6-6'),
  demo: lineIcon('M9 9.003a1 1 0 0 1 1.517-.859l4.997 2.997a1 1 0 0 1 0 1.718l-4.997 2.997A1 1 0 0 1 9 14.996z M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0'),
  // Cue's mark in one colour, for inside the app. The coloured tile is for the dock and the sign-in page.
  cue: '<svg viewBox="236 228 568 568" fill="none" stroke="currentColor" stroke-width="96" stroke-linecap="round"><path d="M681.4 359.4A228 228 0 1 0 681.4 664.6"/><circle cx="740" cy="512" r="64" fill="currentColor" stroke="none"/></svg>',
};
const ico = (name) => h('span', { class: 'ico', html: ICON[name] });
const iconBtn = (icon, label, onclick) => h('button', { class: 'icon-btn', type: 'button', title: label, 'aria-label': label, html: ICON[icon], onclick });

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k === 'html') el.innerHTML = v; // static SVG and sanitized markdown only
    else if (k === 'value') el.value = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}

// d.flush() runs a pending call now (before the page changes).
// Anything typed while viewing Cue as someone else (See as) is dropped, even if the
// timer fires after the preview ends: the preview never saves.
// Copy text; true when it reached the clipboard (so buttons never say "Copied" when it failed).
function copyText(text) { return navigator.clipboard.writeText(String(text)).then(() => true, () => false); }

function debounce(fn, ms) {
  let t;
  let args = null;
  let queuedInPreview = false;
  const run = () => { const x = args; args = null; if (queuedInPreview) return; fn(...x); };
  const d = (...a) => { clearTimeout(t); args = a; queuedInPreview = !!viewAs; t = setTimeout(run, ms); };
  d.flush = () => { if (!args) return; clearTimeout(t); run(); };
  return d;
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// renderMd and cleanHtml live in md.js (loaded first): markdown from notes, briefs
// and Claude is rebuilt from a short allowlist of tags before it reaches the page.

function fmtDur(ms) {
  const m = Math.max(1, Math.round((ms || 0) / 60000));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}
function fmtClock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)); const m = Math.floor(s / 60);
  const two = (n) => String(n).padStart(2, '0');
  return `${m < 60 ? m : `${Math.floor(m / 60)}:${two(m % 60)}`}:${two(s % 60)}`; // 1:05:09 from an hour on, as the recording widget and the call card
}
function dayLabel(ts) {
  const d = new Date(ts); const today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}
function timeOf(ts) { return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
// When something happened: "just now", "2:15 PM" today, "Thu 2:15 PM" within six days, else "Dec 13".
// time false: a narrow column, so the weekday goes without its time.
function agoText(ts, never = 'never', time = true) {
  const t = typeof ts === 'number' ? ts : Date.parse(ts);
  if (!t) return never;
  if (Date.now() - t < 60_000) return 'just now';
  const d = new Date(t);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86_400_000);
  if (!days) return timeOf(t);
  if (days < 7) return `${d.toLocaleDateString([], { weekday: 'short' })}${time ? ` ${timeOf(t)}` : ''}`;
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
}
// A person: a circle with two initials, beside their name. big: 32, where two lines of words stand beside it.
const avatar = (name, big) => h('span', { class: `avatar ${big ? 'big' : ''}`, 'aria-hidden': 'true' },
  String(name || '?').trim().split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?');

// ---------------------------------------------------------------------------
// Sidebar
// ---------------------------------------------------------------------------

let menuOpen = false;
let startKey = '';
async function renderStart() {
  if (WEB) {
    if (startKey === 'web') return; startKey = 'web';
    $start.replaceChildren(h('a', { class: 'start-btn web-get', href: 'https://cue.synapsemfg.com/download', target: '_blank', rel: 'noopener' }, 'Get the desktop app to record calls'));
    return;
  }
  const isLive = liveState && liveState.mode === 'live';
  const key = JSON.stringify([isLive, menuOpen, isLive && [liveState.snapshot.done, liveState.snapshot.total]]);
  if (key === startKey) return;
  startKey = key;
  if (isLive) {
    $start.replaceChildren(h('button', { class: 'start-btn live', onclick: () => go({ view: 'live' }) }, h('span', { class: 'mark' }), coached() && liveState.snapshot.total ? `On a call · ${liveState.snapshot.done}/${liveState.snapshot.total}` : 'On a call'));
    return;
  }
  const presets = presetsCache || (presetsCache = await call('presets:get'));
  const templates = templatesCache || (templatesCache = await call('notes:templates'));
  const btn = h('button', { class: 'start-btn', onclick: (e) => { e.stopPropagation(); menuOpen = !menuOpen; renderStart(); } },
    ico('plus'), 'Start a call',
    h('span', { class: 'kbd', title: 'Start or stop a call from anywhere' }, /Mac/i.test(navigator.platform) ? '⌥⌘C' : 'Ctrl Alt C'));
  const kids = [btn];
  if (menuOpen) {
    const item = (icon) => (p) => h('button', { onclick: () => { menuOpen = false; startKey = ''; renderStart(); startCall({ presetId: p.id }); } },
      ico(icon), presetLabel(p.name));
    const coach = coached() ? presets.filter((p) => p.kind !== 'notes') : [];
    if (!coached()) kids.push(h('div', { class: 'menu' }, h('div', { class: 'menu-label' }, 'Start a call with'), [...presets, ...templates].map(item('calls'))));
    else kids.push(h('div', { class: 'menu' },
      coach.length ? [h('div', { class: 'menu-label' }, 'Coach me'), ...coach.map(item('presets')), h('hr')] : null,
      h('div', { class: 'menu-label' }, 'Just take notes'), [...presets.filter((p) => p.kind === 'notes'), ...templates].map(item('calls')),
      // A call Cue didn't record (a recording or another tool's transcript), graded like a live one.
      !isClientUser() && !viewAs && coach.length ? [h('hr'), h('div', { class: 'menu-label' }, 'Already had the call'),
        h('button', { onclick: (e) => { e.stopPropagation(); menuOpen = false; startKey = ''; renderStart(); go({ view: 'add' }); } }, ico('plus'), 'Add a call to grade…')] : null));
  }
  $start.replaceChildren(...kids);
}
document.addEventListener('click', () => { if (menuOpen) { menuOpen = false; renderStart(); } });
// "Notes: general meeting" is "General meeting" where it stands under its own heading.
const presetLabel = (name) => name.replace(/^Notes: (.)/, (m, first) => first.toUpperCase());
// In See as nothing starts: it says so and the page stays.
async function startCall(what) {
  const r = await call('call:start', what);
  if (r?.ok === false) return flashError(r.error);
  go({ view: 'live' });
}
function presetsChanged() { presetsCache = null; startKey = ''; renderStart(); }

// The folder of the open call, when it is one in this menu (renderCall says which).
const openFolder = () => route.view === 'call' && foldersCache.some((f) => f.id === route.folder) && route.folder;
function renderNav() {
  // Companies, People and Files are tabs of Home, so Home stays lit on them, and on a call that is in no folder.
  const HOME_TABS = ['home', 'companies', 'company', 'people', 'person', 'files'];
  const atHome = HOME_TABS.includes(route.view) || (!!authState.user && route.view === 'call' && route.folder !== undefined && !openFolder());
  const lit = (view) => route.view === view || (view === 'home' && atHome);
  const item = (view, label, icon, n, title) => h('button', { class: `nav-item ${lit(view) ? 'on' : ''}`, title, onclick: () => go({ view }) },
    ico(icon), label, n ? h('span', { class: 'n' }, n) : null);
  // Live is always there; it glows (with a count) while anyone on the team is on a call.
  const n = teamLive.length;
  const live = authState.user ? h('button', {
    class: `nav-item live-nav ${route.view === 'watch' ? 'on' : ''} ${n ? 'glow' : ''}`,
    title: n ? `${n} call${n === 1 ? '' : 's'} live now` : 'Nobody is on a call',
    onclick: () => go({ view: 'watch' }),
  }, ico('live'), 'Live', n ? h('span', { class: 'live-count' }, n) : null) : null;
  const client = isClientUser();
  $nav.replaceChildren(item('home', 'Home', 'home'), client ? null : [live, authState.user ? item('ask', 'Ask Cue', 'chat') : null, coached() ? [item('learn', 'Learn', 'learn'), authState.user ? item('wins', 'What wins', 'trophy') : null] : null]);
  // Like the Master Inbox: where you work at the top, setup at the foot, then you (renderAccount in team.js).
  document.getElementById('foot-nav').replaceChildren(
    viewer()?.role === 'admin' ? item('admin', 'Admin', 'shield', computersWaiting, computersWaiting ? `Computers waiting for a yes: ${computersWaiting}` : null) : null,
    authState.user ? null : item('presets', coached() ? 'Presets' : 'Templates', 'presets'),
    authState.configured ? null : item('settings', 'Settings', 'settings'));
  document.querySelector('.side-me')?.classList.toggle('on', ['settings', 'presets'].includes(route.view));
  if (WEB) renderPhoneBars(lit, client);
}

// On a phone (the web version): the bar at the foot, and what the bar on top offers.
function renderPhoneBars(lit, client) {
  const item = (view, label, icon, live) => h('button', { class: lit(view) ? 'on' : '', 'aria-current': lit(view) ? 'page' : null, onclick: () => go({ view }) },
    h('span', { class: 'bb-ico' }, ico(icon), live ? h('i') : null), label);
  document.getElementById('bottom-bar').replaceChildren(item('home', 'Home', 'home'),
    client ? null : [authState.user ? [item('watch', 'Live', 'live', teamLive.length), item('ask', 'Ask Cue', 'chat')] : null, coached() ? item('learn', 'Learn', 'learn') : authState.user ? item('people', 'People', 'personTab') : null],
    h('button', { 'aria-controls': 'side', onclick: () => showSideMenu(true) }, h('span', { class: 'bb-ico' }, ico('menu')), 'More'));
  document.getElementById('bar-search').hidden = !authState.user;
  document.getElementById('bar-ask').hidden = !authState.user || client;
}

async function renderList() {
  // Signed in, the Notes tab and Spaces replace the sidebar call list (like Granola).
  const signedIn = !!authState.user;
  document.getElementById('calls-label').hidden = signedIn;
  document.getElementById('side-search').hidden = !signedIn; // it searches the calls on Home
  $list.hidden = signedIn;
  if (signedIn) return;
  calls = (await call('calls:list')) || [];
  const liveId = liveState?.mode === 'live' ? liveState.callId : null;
  if (!calls.length) {
    $list.replaceChildren(h('div', { class: 'empty-side' }, 'Your calls show up here, with notes and how much of the checklist you covered.'));
    return;
  }
  const out = [];
  let lastDay = null;
  for (const c of calls) {
    const day = dayLabel(c.startedAt);
    if (day !== lastDay) { out.push(h('div', { class: 'group' }, day)); lastDay = day; }
    const isLive = c.id === liveId;
    const on = (route.view === 'call' && route.id === c.id) || (route.view === 'live' && isLive);
    const teammateLive = !isLive && watchable(c);
    const target = isLive ? { view: 'live' } : teammateLive ? { view: 'monitor', id: c.id } : { view: 'call', id: c.id };
    const bits = []; // all of it on hover, the time beside the title
    if (c.mine === false && c.owner) bits.push(c.owner);
    bits.push(timeOf(c.startedAt));
    if (c.status !== 'live' && c.durationMs > 0) bits.push(fmtDur(c.durationMs));
    if (c.total) bits.push(`${c.done}/${c.total}`);
    if (c.status === 'writing') bits.push('writing…');
    const rowEl = h('button', { class: `call-row ${on || (route.view === 'monitor' && route.id === c.id) ? 'on' : ''}`, title: [c.title || 'Untitled call', ...bits].join(' · '), onclick: () => go(target) },
      h('div', { class: 't' }, isLive || teammateLive ? h('span', { class: 'live-dot' }) : null, c.visibility === 'private' ? h('span', { class: 'lock inline', html: ICON.lock }) : null, c.title || 'Untitled call'),
      h('div', { class: 'm' }, isLive || teammateLive ? 'Live now' : c.status === 'writing' ? 'writing…' : timeOf(c.startedAt)),
    );
    if (authState.user && !isLive && typeof makeDraggable === 'function') makeDraggable(rowEl, 'call', c.id);
    out.push(rowEl);
  }
  $list.replaceChildren(...out);
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

// Pages load their data, then paint. A page still loading when the user moves on must
// not paint over (or reach into) the page they moved to: each render takes a ticket
// and gives up once a newer render has started.
let pageSeq = 0;
const pageTicket = () => { const n = pageSeq; return () => n === pageSeq; };

// The scroll goes back to the top when the new page is there, not while the old one still shows.
let pageEnter = false; // true while a new page is on its way
new MutationObserver(() => {
  const head = $view.querySelector('h1.page, .title-input');
  document.getElementById('mobile-title').textContent = route.view === 'ask' ? 'Ask Cue' : head ? head.value || head.textContent || head.placeholder : route.view === 'learn' ? 'Learn' : 'Cue'; // Ask changes its heading by itself
  if (!pageEnter || !$view.firstElementChild) return;
  pageEnter = false;
  document.getElementById('main').scrollTop = 0;
}).observe($view, { childList: true });

// On a phone (the web version) the side menu slides in over the page (app.css, phone).
const $menuBtn = document.getElementById('menu-btn');
function showSideMenu(open) {
  if (document.body.classList.contains('nav-open') === open) return;
  document.body.classList.toggle('nav-open', open);
  $menuBtn.setAttribute('aria-expanded', String(open));
  if (open) document.querySelector('#nav button')?.focus(); else $menuBtn.focus();
}
$menuBtn.innerHTML = ICON.menu;
for (const el of document.querySelectorAll('.cue-mark')) el.innerHTML = ICON.cue;
$menuBtn.addEventListener('click', () => showSideMenu(true));
document.getElementById('side-scrim').addEventListener('click', () => showSideMenu(false));
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || document.querySelector(':popover-open')) return; // an open menu closes first, by itself
  if (menuOpen) { menuOpen = false; renderStart().then(() => $start.querySelector('button')?.focus()); } else showSideMenu(false);
});

let cameFrom = null; // the page an open call was opened from, for its Back button, with its search words and how far down it was
const $main = document.getElementById('main');
function goBack() {
  const from = cameFrom || { view: 'home' };
  go(from);
  if (from.q) homeSearch((box) => { box.value = from.q; box.dispatchEvent(new Event('input', { bubbles: true })); });
  if (!from.top) return;
  // The page fills in steps: down again once it is long enough, unless something else is done first.
  const seq = pageSeq; let tries = 0;
  const t = setInterval(() => {
    if (pageSeq !== seq || (!pageEnter && $main.scrollTop) || ++tries > 60) return clearInterval(t);
    if (!pageEnter && $main.scrollHeight - $main.clientHeight >= from.top) { $main.scrollTop = from.top; clearInterval(t); }
  }, 50);
}
function go(r) {
  closeQuestion?.(); // it was about the page being left
  clearSelection(); // so were the calls picked on it
  if (r.view === 'call' && !['call', 'grade'].includes(route.view)) cameFrom = ['live', 'monitor', 'add'].includes(route.view) ? null : { ...route, q: route.view === 'home' && $view.querySelector('.tab-tools .search')?.value.trim(), top: $main.scrollTop };
  showSideMenu(false);
  if (route.view === 'monitor' && (r.view !== 'monitor' || r.id !== route.id)) stopMonitor();
  activeNotepad?.flush?.(); // edits typed in the last moment before leaving still save
  activeNotepad = null;
  route = r;
  renderNav();
  renderList();
  renderView();
  if (authState.user) renderFolders();
}

// Signed in, but this computer isn't approved (yet): nothing else opens.
const deviceBlocked = () => !!(authState.user && (!authState.device || authState.device.status !== 'approved'));
function renderWaiting() {
  const d = authState.device;
  const revoked = d?.status === 'revoked';
  // A computer that waits asks again by itself every few seconds; one that was removed, or got no answer, has the button.
  const check = d && !revoked ? null : h('button', { class: 'btn primary', onclick: async () => { check.disabled = true; check.textContent = 'Checking…'; await call('computer:check').catch(() => {}); authState = await call('auth:state').catch(() => authState); renderNav(); renderFolders(); renderView(); } }, 'Check again');
  $view.replaceChildren(h('div', { class: 'signin' },
    h('img', { class: 'signin-logo', src: 'assets/logo.svg', alt: '' }),
    h('h1', {}, revoked ? 'This computer was removed' : d ? 'Waiting for approval' : 'Checking this computer…'),
    h('p', {}, revoked
      ? 'An admin removed this computer from Cue. Ask Dylan to approve it again in Admin → Devices.'
      : d?.held ? `A computer was removed from Cue earlier, so this one has to be approved. Dylan can approve “${d.name}” in Cue → Admin → Devices. This page opens by itself once you are approved.`
      : d ? `“${d.name}” is not approved yet. Sign out and choose Continue with Google to use Cue on it right away, or ask Dylan to approve it in Cue → Admin → Devices.`
        : 'One moment while Cue checks this computer is allowed.'),
    check,
    check ? h('div', { class: 'signin-links' }, h('button', { class: 'link-like', onclick: signOut }, 'Sign out')) : h('button', { class: 'btn', onclick: signOut }, 'Sign out')));
}

async function signOut() {
  const r = await call('auth:signOut');
  if (r?.ok === false) return flashError(r.error); // See as
  authState = await call('auth:state');
  renderAccount(); renderTeamLive(); renderFolders();
  go({ view: 'home' });
}

// A page's name with what belongs to the whole page at its right: buttons, its search field.
const pageHead = (name, ...right) => h('div', { class: 'page-head' }, h('h1', { class: 'page' }, name), h('div', { class: 'actions' }, right));

// A page's name you can type in: a long one wraps, and Enter leaves it.
function titleBox(name, value, save) {
  return h('textarea', { class: 'title-input', rows: '1', value, placeholder: name, 'aria-label': name, readonly: !!viewAs, onblur: () => save.flush(),
    onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.target.blur(); } },
    oninput: (e) => { if (e.target.value.includes('\n')) e.target.value = e.target.value.replace(/\s*\n\s*/g, ' '); save(e.target.value); } });
}

// On its way: grey bars, or rows with a line under each, and the words for screen readers.
const bars = (words, n, rows) => [h('span', { class: 'askp-sr', role: 'status' }, words), h('div', { class: `skel ${rows ? 'skel-rows' : ''}`, 'aria-hidden': 'true' }, Array.from({ length: n }, () => h('i')))];
// A whole page on its way. head: what is known already (its name, its tabs), drawn at once.
const pageLoading = (words, head, rows) => h('div', { class: 'placeholder page-wait' }, head, bars(words, 6, rows));
// On arriving only, and only when it takes a moment (0.4 s, as for a call): the page on screen stays until then.
function showLoading(...what) {
  const seq = pageSeq;
  if (pageEnter) setTimeout(() => { if (pageEnter && pageSeq === seq) $view.replaceChildren(pageLoading(...what)); }, 400);
}
// Nothing here, with one button at most; and a page or part that didn't load.
const empty = (icon, title, words, button) => h('div', { class: 'empty' }, h('span', { html: icon }), h('h2', {}, title), words ? h('p', {}, words) : null, button);
const NOT_LOADED = 'Cue’s cloud can’t be reached right now. Check the connection, then try again.';
function errorState(title, words, retry) {
  const el = empty(ICON.alert, title, words, h('button', { class: 'btn', onclick: (e) => { e.currentTarget.disabled = true; retry(); } }, 'Try again'));
  el.setAttribute('role', 'alert');
  return el;
}

// Cue's own question, in place of the computer's grey boxes. A promise: true or false, or with
// input (the words to start from) the typed words, null when cancelled. Always await it.
let closeQuestion = null; // set while one is open: answers it as cancelled
window.askFirst = ({ title, words, confirm, danger, input }) => new Promise((resolve) => {
  const typed = input != null;
  if (closeQuestion) { resolve(typed ? null : false); return; } // one at a time, and the first keeps its answer
  const from = document.activeElement;
  const menu = from?.closest('.more-wrap, .folder-wrap'); // its menu closes behind the question, so the focus goes back to its button
  // (A folder's three dots only show once something in the row has the focus: its icon first, then the dots.)
  const back = () => (from?.isConnected ? [from] : menu?.querySelectorAll('.icon-btn, .icon-btn-f, .dots') || []).forEach((b) => b.focus({ preventScroll: true }));
  const field = typed ? h('input', { class: 'input', type: 'text', value: input, 'aria-labelledby': 'modal-title' }) : null;
  const done = (yes) => {
    closeQuestion = null;
    window.removeEventListener('keydown', onKey, true);
    bg.remove();
    back();
    resolve(typed ? (yes ? field.value : null) : yes);
  };
  const act = h('button', { class: `btn primary ${danger ? 'danger' : ''}`, onclick: () => done(true) }, confirm);
  const bg = h('div', { class: 'modal-bg' },
    h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'modal-title', ...(words ? { 'aria-describedby': 'modal-words' } : {}) },
      h('h2', { id: 'modal-title' }, title), words ? h('p', { id: 'modal-words' }, words) : null, field,
      h('div', { class: 'actions' }, h('button', { class: 'btn ghost', onclick: () => done(false) }, 'Cancel'), act)));
  // The second half of a double click, or a key still held down, belongs to the button that asked.
  bg.addEventListener('click', (e) => { if (e.detail > 1) e.stopPropagation(); }, true);
  bg.addEventListener('click', (e) => e.stopPropagation()); // a menu left open behind it stays as it was
  bg.addEventListener('mousedown', (e) => { if (e.target !== bg) return; e.preventDefault(); if (e.detail < 2) done(false); });
  const onKey = (e) => {
    e.stopPropagation(); // the page under it hears no keys
    if (e.repeat && ['Enter', ' ', 'Escape'].includes(e.key) && !(field && e.key === ' ')) e.preventDefault();
    else if (e.key === 'Escape') { e.preventDefault(); done(false); }
    else if (e.key === 'Enter' && e.target === field && !e.isComposing) { e.preventDefault(); done(true); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      const stops = [...bg.querySelectorAll('input, button')];
      stops[(stops.indexOf(document.activeElement) + (e.shiftKey ? stops.length - 1 : 1)) % stops.length].focus();
    }
  };
  window.addEventListener('keydown', onKey, true);
  closeQuestion = () => done(false);
  document.body.append(bg);
  (field || act).focus();
  field?.select();
});

async function renderView() {
  if (!coached() && ['wins', 'add', 'grade', 'learn'].includes(route.view)) route = { view: 'home' }; // the coach's own pages
  const v = route.view;
  pageSeq += 1;
  // The saved sign-in is still loading: don't flash the sign-in page.
  if (authState.restoring && v !== 'signin') { $view.replaceChildren(pageLoading('Opening Cue…')); return; }
  if (deviceBlocked() && v !== 'signin') return renderWaiting();
  const moving = $view.dataset.view !== v || $view.dataset.id !== String(route.id || '');
  if (moving) pageEnter = true;
  $view.dataset.view = v;
  $view.dataset.id = String(route.id || '');
  if (v === 'live') { const fresh = pageTicket(); liveState = await call('call:state'); if (!fresh()) return; renderList(); return renderLive(true); }
  if (v === 'call') {
    // A call can take a moment to load: if it isn't drawn within 0.4 s, say it's opening, so the
    // click never looks like it did nothing. (A normal open draws in about 0.2 s, so it never flashes.)
    if (moving) { const fresh = pageTicket(); setTimeout(() => { if (fresh() && !$view.querySelector('.call-page')) $view.replaceChildren(pageLoading('Opening the call…')); }, 400); }
    return renderCall(route.id);
  }
  if (v === 'monitor') return renderMonitor(route.id);
  if (v === 'watch') return renderWatch();
  if (v === 'archive') return renderArchive();
  if (v === 'wins') return renderWins();
  if (v === 'trash') return renderTrash();
  if (v === 'admin') return renderAdmin();
  if (v === 'folder') return renderFolder(route.id);
  if (v === 'space') return renderSpace(route.id);
  if (v === 'companies') return renderCompanies();
  if (v === 'company') return renderCompany(route.id);
  if (v === 'people') return renderPeople();
  if (v === 'person') return renderPerson(route.id);
  if (v === 'files') return renderFiles();
  if (v === 'signin') return renderSignIn();
  if (v === 'presets') return renderPresets();
  if (v === 'add') return renderAdd();
  if (v === 'grade') return renderGrade(route.id);
  if (v === 'settings') return renderSettings();
  if (v === 'ask') return renderAsk();
  if (v === 'learn') return renderLearn(route.id);
  return renderHome();
}

// ---------------------------------------------------------------------------
// Home
// ---------------------------------------------------------------------------

async function renderHome() {
  const fresh = pageTicket();
  if (authState.configured && !authState.user && !sessionStorage.getItem('cue-offline')) return renderSignIn();
  if (authState.user) return renderNotesTab();
  const s = await call('settings:get');
  if (!fresh()) return;
  const needsKeys = !s.anthropicKey || !s.elevenlabsKey;
  const kids = [];
  if (needsKeys) {
    kids.push(h('div', { class: 'banner warn' }, h('span', { class: 'grow' }, 'Add your ElevenLabs and Anthropic keys so Cue can hear the call and tick things off.'),
      h('button', { class: 'btn', onclick: () => go({ view: 'settings' }) }, 'Open settings')));
  }
  if (calls.length) {
    const latest = calls[0];
    kids.push(h('h1', { class: 'page' }, 'Calls'), h('p', { class: 'sub' }, `${calls.length} call${calls.length === 1 ? '' : 's'} so far. Pick one on the left to see its notes.`));
    const finished = coached() ? calls.filter((c) => c.status === 'done' && c.total) : [];
    if (finished.length) {
      const avg = Math.round(100 * finished.reduce((a, c) => a + c.done / c.total, 0) / finished.length);
      kids.push(h('div', { class: 'coverage' }, h('span', { class: 'num' }, `${avg}%`), h('span', { class: 'txt' }, `average checklist coverage across ${finished.length} finished call${finished.length === 1 ? '' : 's'}`)));
    }
    kids.push(h('div', { class: 'section' }, h('button', { class: 'btn', onclick: () => go({ view: 'call', id: latest.id }) }, 'Open latest call')));
  } else {
    kids.push(h('div', { class: 'empty' },
      h('h1', {}, 'Cue runs quietly during your calls'),
      h('p', {}, !coached() ? 'When a Meet, Zoom, Teams or Slack call starts, a small card asks to take notes. Type your own as you go; Cue writes them up when the call ends.' : info.detectSupported
        ? 'When a Meet, Teams or Cal Video call starts, a small card appears in the corner with your checklist. It ticks items off as you say them and shows your answer when a prospect raises an objection.'
        : 'Start a call from the button on the left. A small card appears in the corner with your checklist, ticks items off as you say them, and shows your answer when a prospect raises an objection.'),
      h('div', { class: 'row', style: 'justify-content:center' },
        h('button', { class: 'btn', onclick: () => go({ view: 'presets' }) }, coached() ? 'Edit presets' : 'Edit templates'),
        h('button', { class: 'btn primary', onclick: () => startCall({}) }, 'Start a call'))));
  }
  $view.replaceChildren(...kids);
}

// ---------------------------------------------------------------------------
// Live call
// ---------------------------------------------------------------------------

let liveNotesEl = null;
let liveBuilt = false;
let prepIn = null; // the call whose note from before the meeting is in the box: edited or taken out there, it is not put in again
const pushNotes = debounce((t) => call('call:notes', t), 300);

function renderLive(full) {
  if (!liveState || liveState.mode !== 'live') {
    liveBuilt = false;
    if (liveState?.mode === 'writing') {
      $view.replaceChildren(h('div', { class: 'placeholder' }, h('span', { class: 'spin' }), 'Writing your call notes…'));
      return;
    }
    if (route.view === 'live') return go(liveState?.callId ? { view: 'call', id: liveState.callId } : { view: 'home' });
    return;
  }
  const s = liveState.snapshot;
  // Another view may have replaced the live page since it was built.
  if (!document.getElementById('live-lines')) liveBuilt = false;
  if (full || !liveBuilt) {
    liveNotesEl = h('textarea', { class: 'notes', placeholder: 'Type notes as you go. Cue blends them into the summary after the call.', value: liveState.myNotes || '', oninput: (e) => pushNotes(e.target.value) });
    $view.replaceChildren(
      pageHead('Call in progress',
        h('button', { class: 'btn', id: 'live-pause', onclick: () => call('call:pause', !liveState?.paused) }, liveState.paused ? 'Resume' : 'Pause'),
        h('button', { class: 'btn primary', onclick: () => { pushNotes.flush(); call('call:stop'); } }, 'End call and write notes')),
      h('div', { class: 'meta live-facts' }, h('span', { class: 'chip live' }, 'Live'), liveState.app ? h('span', {}, liveState.app) : null, h('span', {}, s.presetName), h('span', { id: 'live-clock' }, fmtClock(Date.now() - s.startedAt))),
      h('div', { id: 'live-warn' }),
      h('div', { id: 'live-coverage', class: 'wins-sum', hidden: !coached() }),
      h('details', { class: 'section live-brief', id: 'live-brief', open: true, hidden: true }),
      h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', {}, 'Your notes')), liveNotesEl),
      h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', {}, 'Live notes'), h('span', { class: 'saved', id: 'live-people' })),
        h('div', { class: 'md live-notes', id: 'live-ai-notes' }, h('div', { class: 'placeholder' }, 'Cue writes these as the call goes, every couple of minutes.'))),
      h('div', { class: 'section', style: s.items.length && coached() ? '' : 'display:none' }, h('div', { class: 'section-head' }, h('h2', {}, 'Checklist')), h('ul', { class: 'checks', id: 'live-checks' })),   // note-taking calls have no checklist
      h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', {}, 'Live transcript')), h('div', { class: 'lines', id: 'live-lines' })),
      // Ask about the call while it's on, like Granola (the same chat carries on after the call).
      authState.user && !isClientUser() && !viewAs && liveState.callId ? h('div', { class: 'ask-dock' }, askPanel({ callId: liveState.callId })) : null,
    );
    liveBuilt = true;
    call('call:liveNotes').then((n) => { if (n) { if (n.text) document.getElementById('live-ai-notes')?.replaceChildren(h('div', { html: renderMd(n.text) })); if (n.people?.length) { const p = document.getElementById('live-people'); if (p) p.textContent = `With ${n.people.join(', ')}`; } } });
    // Catch up on everything said before this view opened.
    call('call:transcript').then((all) => {
      const lines = document.getElementById('live-lines');
      if (!lines) return;
      for (const seg of all || []) {
        const key = `${seg.at}-${seg.speaker}`;
        if (!lines.querySelector(`[data-k="${key}"]`)) lines.append(lineRow(seg, key));
      }
      const sorted = [...lines.querySelectorAll('[data-k]')].sort((a, b) => parseInt(a.dataset.k, 10) - parseInt(b.dataset.k, 10));
      lines.replaceChildren(...sorted);
    });
  }
  // Written on this meeting before the call: it joins what is typed here once the meeting is sure.
  if (liveState.prepNote && liveNotesEl && prepIn !== liveState.callId && !liveNotesEl.value.includes(liveState.prepNote)) {
    const typed = liveNotesEl.value; const at = liveNotesEl.selectionStart; const before = `${liveState.prepNote}\n\n`;
    liveNotesEl.value = before + typed;
    if (document.activeElement === liveNotesEl) liveNotesEl.setSelectionRange(at + before.length, at + before.length);
    pushNotes(liveNotesEl.value);
  }
  if (liveState.prepNote && liveNotesEl) prepIn = liveState.callId;
  const warn = document.getElementById('live-warn');
  const w = liveState.warning || liveState.setupWarning;
  warn.replaceChildren(
    liveState.paused ? h('div', { class: 'banner paused' }, h('span', { class: 'grow' }, 'Paused. Cue isn’t listening, so nothing said now goes in the transcript or the notes.'), h('button', { class: 'btn', onclick: () => call('call:pause', false) }, 'Resume')) : '',
    w ? h('div', { class: 'banner warn' }, w) : '');
  const pauseBtn = document.getElementById('live-pause');
  if (pauseBtn) pauseBtn.textContent = liveState.paused ? 'Resume' : 'Pause';
  // Who they are, for as long as the call goes on (on the card too while there was a coach).
  const briefEl = document.getElementById('live-brief');
  const brief = coached() ? null : liveState.callBrief;
  const briefKey = brief ? `${brief.id || brief.company}|${!!brief.unconfirmed}|${brief.text || ''}` : '';
  if (briefEl && (briefEl.dataset.key || '') !== briefKey) {
    briefEl.dataset.key = briefKey; briefEl.hidden = !brief;
    const panel = brief && briefPanel(brief); panel?.classList.add('open');
    briefEl.replaceChildren(...(brief ? [h('summary', { class: 'section-head' }, h('h2', {}, `About ${brief.company || 'them'}`), brief.unconfirmed ? h('span', { class: 'chip warn', title: 'The meeting your calendar shows now. It is not on this call until it is confirmed.' }, 'Not confirmed') : null), panel] : []));
  }
  const checksKey = JSON.stringify(s.items.map((i) => [i.id, i.done, i.skipped, i.say]));
  const checksEl = document.getElementById('live-checks');
  if (checksEl.dataset.key !== checksKey) {
    checksEl.dataset.key = checksKey;
    document.getElementById('live-coverage').replaceChildren(...(s.total ? [coverage(s.done, s.total)] : []));
    checksEl.replaceChildren(...[...s.items.filter((i) => !i.skipped), ...s.items.filter((i) => i.skipped)].map((i) => checkRow(i, true)));
  }
  const lines = document.getElementById('live-lines');
  const atBottom = $view.parentElement.scrollHeight - $view.parentElement.scrollTop - $view.parentElement.clientHeight < 80;
  const segs = liveState.snapshot.lastSegments;
  // Build the full transcript incrementally from the snapshot tail.
  for (const seg of segs) {
    const key = `${seg.at}-${seg.speaker}`;
    if (!lines.querySelector(`[data-k="${key}"]`)) lines.append(lineRow(seg, key));
  }
  lines.querySelectorAll('.partial').forEach((n) => n.remove());
  for (const side of ['them', 'me']) {
    if (s.partials[side]) lines.append(lineRow({ speaker: side, text: s.partials[side] }, null, true));
  }
  if (atBottom) $view.parentElement.scrollTop = $view.parentElement.scrollHeight;
}

function coverage(done, total) {
  return h('div', { class: 'ws' },
    h('span', { class: 'ws-l' }, 'Beats covered'),
    h('b', {}, `${done}/${total}`),
    h('span', {}, done === total ? 'Every beat covered' : `${total - done} to go`),
    h('span', { class: 'segs' }, Array.from({ length: total }, (_, i) => h('i', { class: i < done ? 'on' : '' }))));
}

// A beat the prep added for this call only (the preset doesn't have it): a quiet word after it.
const onlyTag = (i) => (i.extra ? h('span', { class: 'only', title: 'Added for this prospect. It is not in the preset.' }, 'This call') : null);

// One beat: ticked, open (with what to say for this prospect, from the prep), or not for
// this call (with why, and who said so). Live rows tick on click and can be skipped.
function checkRow(i, isLive) {
  if (i.skipped) {
    return h('li', { class: 'skipped', title: 'Not for this call: doesn’t count for or against the rep' },
      h('span', { class: 'box skip-box' }),
      h('span', { class: 'grow' }, h('span', { class: 'label' }, i.label), onlyTag(i),
        h('span', { class: 'ev' }, `Not for this call${i.skipReason ? `: ${i.skipReason}` : ''}${i.skipBy && i.skipBy !== 'manual' ? ' (Cue)' : ''}`)),
      isLive ? h('button', { class: 'link-btn', onclick: (e) => { e.stopPropagation(); call('call:skip', { id: i.id, skip: false }); } }, 'Bring back') : null);
  }
  // After the call: done, asked (they didn't say), partly or missed. (revoked: how calls graded before that say why it was missed.)
  const missed = i.missed || i.revoked?.reason;
  return h('li', { class: `${i.done ? 'done' : i.partly ? 'partly' : ''} ${isLive ? 'live' : ''}`, onclick: isLive ? () => call('call:toggle', i.id) : null, title: isLive ? 'Click to tick by hand' : null },
    h('span', { class: 'box', html: i.done ? ICON.check : '' }),
    h('span', { class: 'grow' }, h('span', { class: 'label' }, i.label), onlyTag(i), i.done && i.result === 'asked' ? h('span', { class: 'ev why' }, 'Asked, they didn’t say') : null,
      i.done && i.evidence ? h('span', { class: 'ev' }, `“${i.evidence}”`) : null,
      !i.done && (i.partly || missed) ? h('span', { class: 'ev why' }, i.partly ? `Partly: ${i.partly}` : `Missed: ${missed}`) : null,
      !i.done && i.say ? h('span', { class: 'say' }, `For them: ${i.say}`) : null),
    isLive && !i.done ? h('button', { class: 'link-btn skip-link', title: 'Not for this call (doesn’t count against you)', onclick: (e) => { e.stopPropagation(); call('call:skip', { id: i.id, skip: true }); } }, 'Not for this call') : null);
}

function lineRow(seg, key, partial = false, names = { me: 'You', them: 'Them' }) {
  const who = seg.speaker === 'me' ? names.me : seg.speaker === 'them' ? names.them : (seg.speaker || '');
  return h('div', { class: `line ${seg.speaker === 'me' ? 'me' : 'them'} ${partial ? 'partial' : ''}`, 'data-k': key, title: typeof seg.at === 'number' ? fmtClock(seg.at) : null },
    h('span', { class: 'who', title: who }, who), h('span', {}, seg.text));
}

setInterval(() => {
  const el = document.getElementById('live-clock');
  if (el && liveState?.mode === 'live') el.textContent = fmtClock(Date.now() - liveState.snapshot.startedAt);
}, 1000);

// ---------------------------------------------------------------------------
// A finished call
// ---------------------------------------------------------------------------

// Notes while they are being written: the text so far for each call (from the app), and the
// view on screen that is showing one of them.
const flowTexts = new Map();
let flowView = null;      // { id, view }
window.cue.on('notes:writing', (p) => {
  if (!p || !p.id) return;
  flowTexts.set(p.id, String(p.text || ''));
  if (flowView && flowView.id === p.id && document.contains(flowView.view)) flowView.view.flow(p.text);
});
let undoRewrite = null;   // { id, aiNotes, notesMine, template } right after "Rewrite notes"
let activeNotepad = null; // the open call's notepad (to save pending edits before leaving)
let callPage = null;      // { id, np, beats } of the call page on screen: what was open on it stays open over a redraw
const rewritingNow = new Map(); // call id -> the writing view's label and mode, while its notes are written again from this window

async function renderCall(id) {
  const fresh = pageTicket();
  const c = await call('calls:get', id);
  if (!fresh()) return;
  if (!c) return go({ view: 'home' });
  const was = callPage?.id === id && document.contains(callPage.np) ? callPage : null;
  if (c.status === 'live' && liveState?.mode === 'live' && liveState.callId === id) return go({ view: 'live' });
  if (WEB && watchable(c)) return go({ view: 'monitor', id });
  if (route.folder !== (c.folderId || null)) { route.folder = c.folderId || null; renderNav(); drawFolders(); }

  const saveTitle = debounce((v) => call('calls:update', { id, patch: { title: v } }).then(renderList), 400);
  const coaching = coached() && c.mode !== 'notes' && (c.total || (c.checklist || []).length);
  const [shareBtn, shareBox] = shareButton(c) || [null, null];
  const names = c.mine === false && c.owner ? { me: c.owner.split(' ')[0], them: 'Them' } : { me: 'You', them: 'Them' };

  if (undoRewrite && undoRewrite.id !== id) undoRewrite = null;
  // Shown once, right after the grade: reopening the call later doesn't bring it back.
  const justGraded = gradeNote && gradeNote.id === id ? gradeNote.text : null;
  gradeNote = null;
  // Everything that isn't the notes lives in one quiet "…" menu.
  // Rewriting keeps what you had if the AI can't write new notes, and can be undone.
  const rewrite = async (presetId = null, templateName = '') => {
    np?.flush?.();
    const before = { aiNotes: c.aiNotes || '', notesMine: np?.edits?.() || c.notesMine || [] };
    if (before.aiNotes && before.notesMine.length && !await askFirst({ title: 'Write the notes again?', words: 'Your edits to the AI notes will be replaced (your own notes stay, and you can undo right after).', confirm: 'Write again' })) return;
    if (rewritingNow.has(id)) return;
    // The new notes come in line by line while they are written (a template writes plain notes).
    const how = [presetId ? 'notes' : c.mode, templateName ? `Writing notes with “${templateName}”` : 'Writing notes'];
    rewritingNow.set(id, how);
    menuOpenHere = false; drawMenu();
    flowTexts.delete(id);
    flowView = { id, view: notesFlowView(...how) };
    body.replaceChildren(flowView.view);
    await np?.flush?.(); // the last edit is saved before the call is read
    const r = await call('calls:rewrite', presetId ? { id, presetId } : id).finally(() => rewritingNow.delete(id));
    flowTexts.delete(id);
    if (r && r.ok === false) { if (route.view === 'call' && route.id === id) renderCall(id); flashError(r.error); return; }
    undoRewrite = before.aiNotes ? { id, ...before, template: r?.template || templateName } : null;
    if (route.view === 'call' && route.id === id) renderCall(id);
  };
  // A teammate recorded this meeting too (src/shared/combined.js): one set of notes for both, and everybody's own beside it.
  const both = c.combined || null;
  const rewriteBoth = async () => {
    await np?.flush?.();
    if (both.edited && !await askFirst({ title: 'Write the combined notes again?', words: 'They were changed by hand, and those changes will be replaced. Each recording’s own notes stay.', confirm: 'Write again' })) return;
    flash('Writing the combined notes…');
    const r = await call('calls:combinedRewrite', id).catch((e) => ({ ok: false, error: e.message }));
    if (!r?.ok) return flashError(r?.error || 'Couldn’t write them. Try again in a minute.');
    if (route.view === 'call' && route.id === id) renderCall(id);
  };
  const splitBoth = async () => {
    if (!await askFirst({ title: 'Is this a different meeting?', words: 'This recording goes back to being a call of its own, and Cue won’t combine it with the others again. Every recording keeps its own notes and transcript.', confirm: 'It’s a different meeting' })) return;
    await np?.flush?.();
    const r = await call('calls:split', id).catch((e) => ({ ok: false, error: e.message }));
    if (!r?.ok) return flashError(r?.error || 'Couldn’t change that call. Try again in a minute.');
    renderCall(id);
  };
  const attach = async () => { const r = await call('files:attach', c.id); if (!r.ok) flashError(r.error); loadFiles(); };
  let menuOpenHere = false;
  let menuPage = 'main';
  let templates = null;
  const menuWrap = h('span', { class: 'more-wrap' });
  // Send to Salesforce (crm.js): only on the admin's Mac, which crm:state says. There, teammates'
  // pending requests show under the title; a teammate gets "Ask Dylan to send" instead (crmAsk).
  let crmOk = false;
  let crmSent = null;
  let crmReqs = [];
  let crmAsk = null;
  const crmChipBox = h('span', { class: 'meta-crm-wrap' });
  const drawCrmChip = () => {
    crmChipBox.replaceChildren(...[crmChip(crmSent), crmOk && !viewAs ? crmRequestChip(crmReqs, () => crm.open()) : null].filter(Boolean));
  };
  const crmRefresh = () => call('crm:state', id).then((s) => { if (!fresh() || !s) return; crmReqs = s.requests || []; drawCrmChip(); }, () => {});
  const crm = crmPanel(c, { flush: () => np?.flush?.(), onSent: (r) => { crmSent = r; drawCrmChip(); drawMenu(); crmRefresh(); },
    requests: () => crmReqs, onDismissed: () => { crmReqs = []; drawCrmChip(); crmRefresh(); } });
  const askCrm = async () => {
    np?.flush?.();
    const r = await call('crm:ask', id).catch((e) => ({ ok: false, error: e.message }));
    if (!r || r.ok === false) { flashError((r && r.error) || 'Couldn’t ask. Try again in a minute.'); return; }
    if (crmAsk) crmAsk = { ...crmAsk, latest: r.request || { status: 'pending', at: Date.now(), mine: true } };
    drawMenu();
    flash(`Asked ${crmAsk?.admin || 'the admin'} to send it to Salesforce`);
  };
  const pickTemplate = async () => {
    menuPage = 'templates';
    if (!templates) {
      const [notesT, presets] = await Promise.all([call('notes:templates'), isClientUser() ? [] : call('presets:get')]);
      // Note templates; a coaching call can also be written up with another coaching preset.
      templates = [...(notesT || []), ...(presets || []).filter((p) => p.kind === 'notes' || c.mode !== 'notes' || !coached())].filter((p, i, all) => p && p.id && all.findIndex((x) => x.id === p.id) === i);
    }
    drawMenu();
  };
  // The calendar meeting this call is linked to: its title, people (so its company) and brief come
  // from it. Cue links one by the clock and checks it against what is said; this is the fix by hand.
  let meetingInfo = null;
  const canRelink = !WEB && !viewAs && authState.user && !isClientUser() && c.status !== 'live' && c.status !== 'writing' && (c.mine !== false || viewer()?.role === 'admin');
  const pickMeeting = async () => {
    menuPage = 'meeting'; meetingInfo = null; drawMenu();
    meetingInfo = await call('calls:events', id).catch(() => null);
    if (!meetingInfo || meetingInfo.ok === false) meetingInfo = { failed: (meetingInfo && meetingInfo.error) || 'Couldn’t read your calendar. Try again in a minute.' };
    if (menuOpenHere && menuPage === 'meeting') drawMenu();
  };
  const relink = async (arg) => {
    np?.flush?.();
    menuOpenHere = false; drawMenu();
    const r = await call('calls:link', { id, ...arg }).catch((e) => ({ ok: false, error: e.message }));
    if (!r || r.ok === false) { flashError((r && r.error) || 'Couldn’t change the meeting. Try again in a minute.'); return; }
    // Already in Salesforce under the old people: that activity does not move by itself.
    if (r.sent) flashError(`The notes from this call are already in Salesforce${r.sent.to ? ` (${r.sent.to})` : ''}. Cue changed the call, but not that activity: change it in Salesforce.`);
    renderCall(id);
  };
  const takeOff = async () => { if (await askFirst({ title: 'Take this call off its calendar meeting?', words: 'The meeting’s title and people are removed from the call.', confirm: 'Take it off' })) relink({ event: null }); };
  const meetingPop = () => {
    const cur = meetingInfo?.current;
    const when = (e) => `${new Date(e.start).toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${timeOf(e.start)}`;
    return h('div', { class: 'pop menu-pop right tpl-pop meet-pop', tabindex: '-1', onclick: (e) => e.stopPropagation() },
      h('div', { class: 'menu-head' }, 'Calendar meeting'),
      !meetingInfo ? h('div', { class: 'menu-note' }, 'Looking…') : meetingInfo.failed ? [
        h('div', { class: 'menu-note' }, meetingInfo.failed),
        h('button', { type: 'button', onclick: () => pickMeeting() }, 'Try again'),
      ] : [
        cur?.clash && !(meetingInfo.events || []).length ? null : h('div', { class: 'menu-note' }, cur?.clash ? 'Two meetings were booked for this time. Which one was this call?'
          : cur ? `Linked to “${cur.title || 'a meeting'}”${cur.who?.length ? ` with ${cur.who.join(', ')}` : ''}.` : 'Not linked to a calendar meeting. Its title and people come from the meeting.'),
        cur && cur.unconfirmed && !cur.clash ? h('button', { type: 'button', onclick: () => relink({ confirm: true }) }, 'Yes, this is the meeting') : null,
        ...(meetingInfo.events || []).filter((e) => !cur || cur.clash || e.title !== cur.title || e.start !== cur.start || (cur.who?.length && String(e.who) !== String(cur.who)))
          .map((e) => h('button', { type: 'button', title: `Link this call to it: its title and people replace this call’s`, onclick: () => relink({ event: { title: e.title, start: e.start, who: e.who } }) },
            `${e.title || 'Meeting'} · ${when(e)}${e.who?.length ? ` · ${e.who.join(', ')}` : ''}`)),
        !(meetingInfo.events || []).length ? h('div', { class: 'menu-note' }, 'No meetings on your calendar near this time.') : null,
        cur ? h('button', { type: 'button', onclick: () => takeOff() }, cur.clash ? 'Neither: it was a different call' : 'Not this meeting: take it off') : null,
      ]);
  };
  const paintMenu = () => menuWrap.replaceChildren(
    h('button', { class: 'icon-btn', title: 'More', 'aria-label': 'More', 'aria-expanded': String(menuOpenHere), onclick: (e) => {
      e.stopPropagation(); menuOpenHere = !menuOpenHere; menuPage = 'main'; drawMenu();
      // A click anywhere else closes it (every time it opens, not just the first).
      if (menuOpenHere) document.addEventListener('click', () => { if (menuOpenHere) { menuOpenHere = false; drawMenu(); } }, { once: true });
    }, html: ICON.dots }),
    menuOpenHere && menuPage === 'templates' ? h('div', { class: 'pop menu-pop right tpl-pop', onclick: (e) => e.stopPropagation() },
      h('div', { class: 'menu-head' }, 'Write the notes with'),
      (templates || []).map((t) => h('button', { type: 'button', class: t.id === c.presetId ? 'on' : '', onclick: () => { menuOpenHere = false; drawMenu(); rewrite(t.id, t.name); } }, t.name))) : null,
    menuOpenHere && menuPage === 'meeting' ? meetingPop() : null,
    menuOpenHere && menuPage === 'main' ? h('div', { class: 'pop menu-pop right' },
      menuItem(c.aiNotes ? (both ? 'Rewrite this recording’s notes' : 'Rewrite notes') : 'Write notes with AI', () => rewrite()),
      both?.mayChange && !WEB && !viewAs ? menuItem(both.notes ? 'Rewrite the combined notes' : 'Write the combined notes', () => { menuOpenHere = false; drawMenu(); rewriteBoth(); }) : null,
      both?.mayChange && !viewAs ? menuItem('Not the same meeting…', () => { menuOpenHere = false; drawMenu(); splitBoth(); }) : null,
      canRelink ? h('button', { type: 'button', onclick: (e) => { e.stopPropagation(); pickMeeting(); } }, c.calendarEvent ? 'Calendar meeting…' : 'Link to a calendar meeting…') : null,
      isClientUser() ? null : h('button', { type: 'button', onclick: (e) => { e.stopPropagation(); pickTemplate(); } }, 'Rewrite with another template…'),
      // A notes-only call graded against a coaching preset afterwards (src/renderer/grade.js).
      coached() && c.mode === 'notes' && c.status === 'done' && !WEB && !viewAs && !isClientUser() && (c.transcript || []).length && (c.mine !== false || viewer()?.role === 'admin')
        ? menuItem('Grade this call…', () => go({ view: 'grade', id })) : null,
      crmOk && !viewAs && !isClientUser() && (c.aiNotes || c.myNotes) && c.status !== 'live' && c.status !== 'writing'
        ? menuItem(crmSent ? 'Update in Salesforce…' : 'Send to Salesforce…', () => { menuOpenHere = false; drawMenu(); crm.open(); }) : null,
      !crmOk && crmAsk && !viewAs && !isClientUser() && (c.aiNotes || c.myNotes) && c.status !== 'live' && c.status !== 'writing' && c.visibility !== 'private'
        ? crmAskItem(crmAsk, () => { menuOpenHere = false; drawMenu(); askCrm(); }) : null,
      c.aiNotes || c.myNotes ? menuItem('Copy as Markdown', async () => { np?.flush?.(); const ok = await navigator.clipboard.writeText(wholeNotes(c)).then(() => true, () => false); if (ok) flash('Notes copied as Markdown'); else flashError('Copy failed'); }) : null,
      c.aiNotes || c.myNotes || (c.transcript || []).length ? menuItem('Download notes (.md)', () => { np?.flush?.(); downloadText(fileNameFor(c), `${wholeNotes(c)}${(c.transcript || []).length ? `\n## Transcript\n\n${transcriptText(c, names)}\n` : ''}`); }) : null,
      authState.user && !isClientUser() ? menuItem('Attach files', attach) : null) : null);
  // The meeting list takes the keyboard when it opens (its first answer), and Escape closes it.
  const drawMenu = () => {
    const here = menuWrap.contains(document.activeElement);
    paintMenu();
    if (menuOpenHere && menuPage === 'meeting') (menuWrap.querySelector('.meet-pop button') || menuWrap.querySelector('.meet-pop'))?.focus({ preventScroll: true });
    else if (here) menuWrap.querySelector('.icon-btn').focus({ preventScroll: true }); // so Escape still reaches the menu
  };
  menuWrap.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || !menuOpenHere) return; e.stopPropagation(); menuOpenHere = false; drawMenu(); menuWrap.querySelector('.icon-btn')?.focus(); });
  drawMenu();
  if (!WEB && !viewAs && authState.user && !isClientUser()) {
    call('crm:state', id).then((s) => {
      if (!fresh() || !s) return;
      crmOk = !!s.available; crmSent = s.sent || null; crmReqs = crmOk ? s.requests || [] : []; crmAsk = crmOk ? null : s.ask || null;
      drawMenu(); drawCrmChip();
      // Opened from Home's "To send to Salesforce": straight to the panel (nothing is sent until Send).
      if (route.crm && route.view === 'call' && route.id === id) { route.crm = false; if (crmOk) crm.open(); }
    }, () => {});
  }

  // The people on the other side: click one to open their page.
  const mailTo = (c.attendees || []).filter((a) => a.email && !isOurs(a.email)).map((a) => a.email).join(',');
  const otherPeople = (c.attendees || []).filter((a) => !isOurs(a.email) && (a.name || a.email));
  const personName = (a) => a.name || String(a.email).split('@')[0];
  const personBit = (a) => (authState.user && !isClientUser() && a.email
    ? h('button', { class: 'link-btn meta-person', title: a.email, onclick: () => go({ view: 'person', id: String(a.email).toLowerCase() }) }, ico('personTab'), personName(a))
    : h('span', { class: 'meta-person' }, ico('personTab'), personName(a)));
  let showBeats = !!was?.beats();
  const beatsBox = h('div');
  // The habit carried into this call from the last one, how it went, what to keep doing, and the next one.
  const fr = c.focus || c.analysis?._focus || null;
  const focusRow = (k, label, r, cls = '') => h('div', { class: 'beats-focus' }, h('b', {}, k), label, r ? h('span', { class: `beats-focus-r ${cls}` }, ` · ${r}`) : null);
  const nextKept = fr?.next && fr.next.streak > 0; // nothing was missed, so there is only a habit to keep
  const focusRows = fr ? [
    fr.label && fr.result !== 'none' ? focusRow('Focus this call: ', fr.label, { done: 'done', missed: fr.partly ? 'partly' : 'missed' }[fr.result] || 'not for this call', fr.result) : null,
    ...(fr.kept || (nextKept ? [fr.next] : [])).map((k) => focusRow('Keep doing: ', k.label, k.mastered ? `${k.streak} calls in a row, so it has stuck` : `${k.streak} of 3`)),
    fr.next && fr.next.label && !nextKept ? focusRow('Focus next call: ', fr.next.label) : fr.kept && !(c.checklist || []).some((i) => !i.skipped && !i.done) ? h('div', { class: 'beats-focus' }, 'Nothing was missed on this call.') : null,
  ] : [];
  // Graded after the call from the transcript (Add a call, or Grade this call): no live card ran.
  const gradedRow = c.gradedAt || c.graded ? h('div', { class: 'beats-focus' }, 'Graded after the call from the whole transcript.') : null;
  const drawBeats = () => beatsBox.replaceChildren(...(showBeats ? [h('div', { class: 'beats' }, gradedRow, ...focusRows,
    h('ul', { class: 'checks' }, [...(c.checklist || []).filter((i) => !i.skipped), ...(c.checklist || []).filter((i) => i.skipped)].map((i) => checkRow(i, false))),
    (c.objections || []).length ? h('div', { class: 'beats-obj' }, c.objections.map((o) => h('div', {}, h('b', {}, o.title), o.quote ? ` “${o.quote}”` : ''))) : null)] : []));
  const metaBits = [
    `${new Date(c.startedAt).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}, ${timeOf(c.startedAt)}`,
    c.durationMs > 0 ? fmtDur(c.durationMs) : null,
    { first: 'First call', follow_up: 'Follow-up call', closing: 'Closing call', reschedule: 'Rescheduled' }[c.callType || c.analysis?._type] || null,
    c.combined ? null : c.mine === false && c.owner ? c.owner.split(' ')[0] : null,
  ].filter(Boolean);
  // Talk time: you vs each person on the other side (when the call was split by speaker).
  const talk = c.talk || {};
  const talkTotal = (talk.you || 0) + (talk.speakers?.length ? talk.speakers.reduce((n, x) => n + x.ms, 0) : (talk.them || 0));
  const talkLine = coached() && talkTotal > 20_000 ? [['You', talk.you || 0], ...(talk.speakers?.length ? talk.speakers.map((x) => [/\d$/.test(x.name) || x.name.split(' ')[0].length < 3 ? x.name : x.name.split(' ')[0], x.ms]) : [['Them', talk.them || 0]])]
    .map(([n, ms]) => `${n} ${Math.round((ms / talkTotal) * 100)}%`).join(' · ') : null;

  // Files only show when there are some; drop a file anywhere on the page.
  const filesRow = h('div', { class: 'files-inline' });
  const loadFiles = async () => {
    if (!authState.user) return;
    const files = await call('files:list', c.id);
    if (!files) return; // not loaded: what is shown stays
    filesRow.replaceChildren(...files.map((f) => h('span', { class: 'file-chip' },
      h('button', { title: [f.name, f.uploader, agoText(f.createdAt, '')].filter(Boolean).join(' · '), onclick: async () => { const r = await call('files:open', f.id); if (!r.ok) flashError(r.error); } },
        ico('file'), h('b', {}, f.name), h('small', {}, fmtSize(f.size))),
      h('button', { class: 'icon-btn', title: 'Delete', 'aria-label': `Delete ${f.name}`, html: ICON.x, onclick: async () => {
        if (!await askFirst({ title: `Delete ${f.name}?`, confirm: 'Delete', danger: true })) return;
        const r = await call('files:delete', f.id); if (!r.ok) flashError(r.error);
        loadFiles();
      } }))));
  };
  loadFiles();

  const again = rewritingNow.get(id); // left and opened again while its notes are being written: still that, not the old notes to type in
  const np = c.status === 'writing' || again ? null : notepad(c, { names, at: was?.np.at?.(), transcript: h('div', { class: 'lines' }, (c.transcript || []).map((s) => lineRow(s, null, false, names))) });
  activeNotepad = np;
  // Still being written: the notes come in line by line. What was already shown before this
  // redraw is put back as it was, without fading in again.
  flowView = np ? null : { id, view: again ? notesFlowView(...again) : notesFlowView(c.mode) };
  if (np) flowTexts.delete(id); else if (flowTexts.get(id)) flowView.view.flow(flowTexts.get(id), { quiet: true });
  const body = h('div', { class: 'call-body' }, np || flowView.view);
  const undoBar = undoRewrite?.id === id ? h('div', { class: 'banner undo-bar' },
    h('span', { class: 'grow' }, `Notes rewritten${undoRewrite.template ? ` with “${undoRewrite.template}”` : ''}.`),
    h('button', { class: 'btn', onclick: async () => {
      const u = undoRewrite; undoRewrite = null;
      await call('calls:update', { id, patch: { aiNotes: u.aiNotes, notesMine: u.notesMine } });
      renderCall(id);
    } }, 'Undo'),
    h('button', { class: 'icon-btn', title: 'Dismiss', html: ICON.x, onclick: () => { undoRewrite = null; undoBar.remove(); } })) : null;
  // Cue started this call on a calendar meeting by the clock and never heard anyone on its invite named.
  const meetingBar = canRelink && c.calendarEvent?.unconfirmed ? h('div', { class: 'banner undo-bar' },
    h('span', { class: 'grow' }, c.calendarEvent.clash
      ? 'Two meetings were booked for the time of this call, and Cue doesn’t know which one it was. Until you say, it has no people on it, so no company is filed against it.'
      : `Cue wasn’t sure this call was “${c.calendarEvent.title || 'the calendar meeting'}”: nobody on its invite was named. Until you say, it has no people on it, so no company is filed against it.`),
    c.calendarEvent.clash ? h('button', { class: 'btn', onclick: (e) => {
      e.stopPropagation(); menuOpenHere = true; pickMeeting();
      document.addEventListener('click', () => { if (menuOpenHere) { menuOpenHere = false; drawMenu(); } }, { once: true });
    } }, 'Choose the meeting')
      : h('button', { class: 'btn', onclick: () => relink({ confirm: true }) }, 'Yes, it is'),
    h('button', { class: 'btn', onclick: () => takeOff() }, c.calendarEvent.clash ? 'Neither' : 'Not this meeting')) : null;
  // Nobody has to do anything about it: the notes are on their way.
  const bothBar = both && !isClientUser() && (!both.notes || (both.state === 'waiting' && both.edited)) ? h('div', { class: 'banner undo-bar' },
    h('span', { class: 'grow' }, both.notes ? 'There is more in the recordings of this meeting since the combined notes were changed by hand. Rewrite them from the … menu to add it.'
      : `${both.recordedBy} recorded this meeting. Cue is putting the recordings together into one set of notes; until then, these are the notes from ${c.mine === false ? 'this one' : 'yours'}.`)) : null;
  // The same for someone who can look but not change it (the web, a teammate's call): why no company is on it.
  const heldNote = !canRelink && c.calendarEvent?.unconfirmed && !isClientUser() && c.status !== 'live' && c.status !== 'writing'
    ? h('div', { class: 'banner undo-bar' }, h('span', { class: 'grow' }, c.calendarEvent.clash
      ? 'Two meetings were booked for the time of this call, and nobody has said which one it was, so no company is filed against it.'
      : `Cue isn’t sure this call was “${c.calendarEvent.title || 'the calendar meeting'}”, so no company is filed against it.`)) : null;
  // Just graded: how it went and what happened to the focus habit.
  const gradeBar = justGraded ? h('div', { class: 'banner grade-bar' },
    h('span', { class: 'grow' }, justGraded),
    h('button', { class: 'icon-btn', title: 'Dismiss', html: ICON.x, onclick: () => gradeBar.remove() })) : null;

  // The bar: back, what puts the call away, what it is filed under and who sees it, then the "…" menu.
  const askDelete = async () => {
    if (!await askFirst({ title: 'Delete this call and its notes?', words: 'This cannot be undone.', confirm: 'Delete', danger: true })) return;
    const r = await call('calls:delete', id);
    if (r?.ok === false) return flashError(r.error);
    if (route.view === 'call' && route.id === id) goBack();
  };
  const filing = isClientUser() ? [] : [folderPicker(c), coached() ? outcomePicker(c) : null, privacyToggle(c), shareBtn].filter(Boolean);
  const page = h('div', { class: 'call-page' },
    h('div', { class: 'call-top' },
      iconBtn('left', 'Back', goBack),
      authState.user && !isClientUser() && c.status !== 'live' && c.status !== 'writing' ? iconBtn(c.archivedAt ? 'unarchive' : 'archive', c.archivedAt ? 'Unarchive' : 'Archive', () => archiveCalls([id], !c.archivedAt)) : null,
      isClientUser() ? null : iconBtn('trash', 'Delete call', authState.user ? () => trashCalls([id]) : askDelete),
      filing.length ? h('span', { class: 'sep' }) : null,
      filing,
      h('span', { class: 'grow' }),
      // Ended too soon, or they called back: for half an hour, on the computer that recorded it.
      c.status === 'done' && c.mine !== false && !WEB && !viewAs && !again && liveState?.mode !== 'live' && Date.now() - (c.startedAt + (c.durationMs || 0)) < 30 * 60_000 && c.durationMs > 0
        ? h('button', { class: 'btn', onclick: async () => {
          if (!await askFirst({ title: 'Pick this call up again?', words: 'Cue records on into this call. When it ends, the notes are written again from all of it, and changes you made to the AI notes are replaced. What you typed in My notes stays.', confirm: 'Resume recording' })) return;
          await np?.flush?.();
          const r = await call('calls:resume', id);
          if (!r?.ok) flashError(r?.error || 'Couldn’t pick this call up again.'); else go({ view: 'live' });
        } }, 'Resume recording') : null,
      menuWrap),
    shareBox,
    crm.box,
    titleBox('Untitled call', c.title || '', saveTitle),
    h('div', { class: 'call-meta' },
      h('span', {}, metaBits.join(' · ')),
      both ? h('span', {}, `Recorded by ${both.recordedBy.replace(/^You\b/, 'you')}`) : null,
      both ? both.members.filter((m) => m.id !== c.id).map((m) => h('button', { class: 'link-btn meta-person', title: 'Its own notes, transcript and score', onclick: () => go({ view: 'call', id: m.id }) }, ico('calls'), m.mine ? 'My recording' : `${String(m.owner || 'Teammate').split(' ')[0]}’s recording`)) : null,
      otherPeople.slice(0, 3).map(personBit),
      otherPeople.length > 3 ? h('span', { title: otherPeople.slice(3).map(personName).join(', ') }, `+${otherPeople.length - 3}`) : null,
      crmChipBox,
      talkLine ? h('span', { class: 'meta-talk', title: 'Share of talking time' }, talkLine) : null,
      coaching ? h('button', { class: `link-btn beats-btn${showBeats ? ' on' : ''}`, 'aria-expanded': String(showBeats), title: 'Show which checklist beats were covered on this call',
        onclick: (e) => { showBeats = !showBeats; e.currentTarget.classList.toggle('on', showBeats); e.currentTarget.setAttribute('aria-expanded', String(showBeats)); drawBeats(); } },
        h('span', { class: `beats-ring${c.done ? '' : ' none'}`, html: ICON.check }),
        `Checklist ${c.done}/${c.total}`,
        c.dreamScore != null ? h('span', { class: 'beats-sub' }, `· Outcome ${c.dreamScore}%`) : null,
        h('span', { class: 'beats-chev', html: ICON.chev })) : null,
      c.status === 'interrupted' || c.status === 'live' ? h('span', { class: 'meta-warn' }, 'Interrupted') : null),
    beatsBox,
    undoBar,
    gradeBar,
    meetingBar, heldNote, bothBar,
    body,
    filesRow,
    authState.user && !isClientUser() && !viewAs && c.status !== 'live' && c.status !== 'writing' ? h('div', { class: 'ask-dock' }, askPanel({ callId: c.id, mailTo })) : null);
  page.addEventListener('dragover', (e) => { if (authState.user && e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); page.classList.add('drop'); } });
  page.addEventListener('dragleave', (e) => { if (e.target === page) page.classList.remove('drop'); });
  page.addEventListener('drop', async (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault(); page.classList.remove('drop');
    if (viewAs) return flashError(`You're viewing Cue as ${viewAs.name}, so nothing can be changed. Exit See as first.`);
    const r = await window.cue.dropFiles(c.id, [...e.dataTransfer.files]);
    if (!r.ok) flashError(r.error); loadFiles();
  });
  if (!fresh()) return;
  drawBeats();
  $view.dataset.status = c.status || '';
  $view.replaceChildren(page);
  callPage = np ? { id, np, beats: () => showBeats } : null;
}

// ---------------------------------------------------------------------------
// Presets
// ---------------------------------------------------------------------------

let presetEditing = null;

// Earlier copies of presets. The team database keeps a preset as it was each time one is deleted
// or changed; the admin can bring one back. Loaded in the background so the page never waits on
// it: null until it arrives, and for a teammate or a Cue that is not signed in.
let presetHistory = null;
let presetHistoryAt = 0;         // when it was last asked for; 0 asks again on the next draw
let presetHistoryWho = '';       // whose list it is, so the next person to sign in never sees it
let presetHistoryPaint = null;   // fills the open page's "Deleted" entry and "Earlier versions" list
let versionsFor = null;          // the preset whose "Earlier versions" list is open
const presetsUnsaved = new Map(); // presets whose last save failed, as typed: the page keeps showing them
const presetsWere = new Map();    // the same presets as they were when that edit began
// Kept on this computer until they are saved, so a quit or an update in between loses nothing.
const unsavedKey = () => `cue-presets-unsaved:${authState.user?.id || ''}`;
function keepPreset(p, was) {
  presetsUnsaved.set(p.id, p);
  if (!presetsWere.has(p.id)) presetsWere.set(p.id, was || null);
  try { localStorage.setItem(unsavedKey(), JSON.stringify([...presetsUnsaved].map(([id, x]) => [x, presetsWere.get(id)]))); } catch {}
}
function dropPresets() { presetsUnsaved.clear(); presetsWere.clear(); try { localStorage.removeItem(unsavedKey()); } catch {} }
function readPresets() {
  if (presetsUnsaved.size || viewAs) return;
  try { for (const [p, was] of JSON.parse(localStorage.getItem(unsavedKey()) || '[]')) { presetsUnsaved.set(p.id, p); presetsWere.set(p.id, was); } } catch {}
}
const withUnsaved = (list) => list.map((x) => presetsUnsaved.get(x.id) || x);
const beforeUnsaved = (list) => list.map((x) => presetsWere.get(x.id) || x);
// Tried again every minute, wherever you are in Cue.
async function savePresetsLeft() {
  readPresets();
  if (!presetsUnsaved.size || viewAs || authState.user?.role !== 'admin' || editingInView()) return;
  if (route.view === 'presets') return renderPresets();
  const list = await call('presets:get').catch(() => null);
  if (!list?.length) return;
  const r = await call('presets:save', { list: withUnsaved(list), from: beforeUnsaved(list) }).catch(() => ({ ok: false }));
  if (r?.ok !== false) { dropPresets(); presetsChanged(); flash('Your preset changes are saved now'); }
}
setInterval(savePresetsLeft, 60_000);
let presetSaveNow = null;        // lets the open page's delayed save land before the list is read again
async function loadPresetHistory(force) {
  if (!force && Date.now() - presetHistoryAt < 20000) return;
  presetHistoryAt = Date.now();
  const who = presetHistoryWho;
  const rows = await call('presets:history').catch(() => null);
  if (who !== presetHistoryWho) return;
  presetHistory = Array.isArray(rows) ? rows : null;
  if (presetHistoryPaint) presetHistoryPaint();
}
// "today at 2:14 PM", "Mon, Dec 7 at 11:02 PM"
const keptWhen = (ts) => { const d = dayLabel(ts); return `${/^(Today|Yesterday)$/.test(d) ? d.toLowerCase() : d} at ${timeOf(ts)}`; };

// Drafts from "Write one with AI" and "Improve with AI". They are shown for review; nothing is
// saved until the rep clicks Save (a new preset) or Accept (the changes to an open preset).
let presetDraft = null;      // { mode: 'new' | 'improve', kind, baseId, preset }
let genRequest = null;       // the last generate request, so a question re-runs it with the answers
let improveText = '';        // the "what to change" box, kept across the re-render
let genError = '';           // a Generate failure, kept so the re-render still shows it
const improvePics = [];      // pictures attached to the "what to change" box, kept the same way
const genPics = [];          // pictures attached to Write one with AI

// Pictures that go to Claude with a preset request (a screenshot of a message, notes, a slide).
// Each is made small here (longest side 1,568px, JPEG), so a phone photo costs no more than a
// screenshot. They are sent with the one request and never stored.
const PICS_MAX = 6;
async function shrinkPicture(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1568 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext('2d');
  g.fillStyle = '#fff';   // a see-through picture gets a white ground
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  if (bmp.close) bmp.close();
  const url = c.toDataURL('image/jpeg', 0.88);
  return { name: file.name || 'Picture', media_type: 'image/jpeg', data: url.slice(url.indexOf(',') + 1), url };
}
const picsToSend = (pics) => pics.map(({ media_type, data }) => ({ media_type, data }));
// The strip of attached pictures with its "Add pictures" button. pics is the kept list (changed in
// place). watch(el) makes a box take pictures pasted into it or dropped on it.
function pictureStrip(pics) {
  const strip = h('div', { class: 'pics' });
  const note = h('span', { class: 'pic-note' });
  const draw = () => {
    strip.replaceChildren(...pics.map((pic, i) => h('div', { class: 'pic', title: pic.name },
      h('img', { src: pic.url, alt: pic.name }),
      h('button', { type: 'button', class: 'pic-x', title: 'Remove this picture', 'aria-label': `Remove ${pic.name}`, onclick: () => { pics.splice(i, 1); note.textContent = ''; draw(); } }, h('span', { html: ICON.x, style: 'display:inline-grid;width:10px;height:10px' })))));
    strip.hidden = !pics.length;
  };
  const add = async (files) => {
    const images = [...(files || [])].filter((f) => f && /^image\//.test(f.type || ''));
    if (!images.length) return false;
    note.textContent = '';
    for (const f of images) {
      if (pics.length >= PICS_MAX) { note.textContent = `Up to ${PICS_MAX} pictures.`; break; }
      try { pics.push(await shrinkPicture(f)); } catch { note.textContent = 'Cue could not read that picture.'; }
      draw();
    }
    return true;
  };
  const pick = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: async (e) => { await add(e.target.files); e.target.value = ''; } });
  const button = h('button', { type: 'button', class: 'pic-add', title: 'Add pictures: a screenshot of a message, notes, a slide. You can also paste or drop them.', onclick: () => pick.click() },
    h('span', { html: ICON.picture, style: 'display:inline-grid;width:16px;height:16px' }), 'Add pictures');
  const watch = (el) => {
    el.addEventListener('paste', (e) => { const files = [...(e.clipboardData?.files || [])]; if (files.some((f) => /^image\//.test(f.type || ''))) { e.preventDefault(); add(files); } });
    el.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); el.classList.add('pic-drop'); } });
    el.addEventListener('dragleave', () => el.classList.remove('pic-drop'));
    el.addEventListener('drop', (e) => { el.classList.remove('pic-drop'); if (e.dataTransfer?.files?.length) { e.preventDefault(); add(e.dataTransfer.files); } });
    return el;
  };
  draw();
  return { strip, button, note, pick, watch, add };
}
// The "…" button and its menu: [words, what it does, true when it deletes]. A click anywhere or Escape closes it.
function dotsMenu(...items) {
  const btn = iconBtn('dots', 'More', (e) => {
    if (menu.isConnected) return; // the click goes on to the page, and closes it
    e.stopPropagation();
    wrap.append(menu); btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('click', close, { once: true });
  });
  const menu = h('div', { class: 'pop menu-pop right' }, items.filter(Boolean).flatMap(([words, fn, danger]) => [danger ? h('hr') : null, h('button', { type: 'button', class: danger ? 'danger' : '', onclick: fn }, words)]));
  const close = () => { menu.remove(); btn.setAttribute('aria-expanded', 'false'); };
  const wrap = h('span', { class: 'more-wrap', onkeydown: (e) => { if (e.key === 'Escape' && menu.isConnected) { e.stopPropagation(); close(); btn.focus(); } } }, btn);
  close();
  return wrap;
}

// The prospect's own words, and the call they were said on ("Falcon Machine closing · Dec 1").
const quoteFrom = (name) => String(name || '').replace(/\s*\((\d{4})-(\d{2})-(\d{2})\)$/, (m, y, mo, d) => ` · ${new Date(`${y}-${mo}-${d}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' })}`);
function draftQuote(q) {
  return q ? h('figure', { class: 'gen-quote' }, h('blockquote', {}, `“${q.quote}”`), h('figcaption', {}, quoteFrom(q.call))) : null;
}
function draftWarnings(list) {
  return (list || []).length ? h('div', { class: 'gen-warn' }, ...list.map((w) => h('div', {}, w))) : null;
}
// The calls the draft was written from, numbered the way its reasons refer to them ("call 2").
function callsRead(calls) {
  const n = (calls || []).length;
  if (!n) return h('p', { class: 'gen-none' }, 'No calls were read. This is written from the description and the playbook only');
  return h('div', { class: 'gen-calls' },
    h('div', { class: 'gen-k' }, `${n} call${n === 1 ? '' : 's'} read`),
    h('ol', { class: 'gen-call-list' }, calls.map((c) => h('li', {},
      h('span', { class: 'gen-call-t', title: c.title }, c.title),
      c.outcome === 'won' || c.outcome === 'lost' ? h('span', { class: `gen-out gen-${c.outcome}` }, c.outcome === 'won' ? 'Won' : 'Lost') : null))));
}
// Label and value rows under an item (Why, Counts when, Listens for, Say). Empty rows are left out.
function genDefs(pairs) {
  const rows = pairs.filter(([, v]) => (Array.isArray(v) ? v.length : v));
  return rows.length ? h('dl', { class: 'gen-defs' }, rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])) : null;
}
const genPhrases = (phrases) => (phrases || []).map((ph) => h('span', { class: 'gen-ph' }, ph));
const genSay = (lines) => (lines || []).map((r) => h('p', { class: 'gen-say' }, r));
const genHead = (kicker, title, sub) => h('div', { class: 'gen-head' }, h('div', { class: 'gen-k' }, kicker), h('h2', { class: 'gen-title' }, title), sub ? h('p', { class: 'gen-sub' }, sub) : null);
const genPart = (title, n) => h('div', { class: 'gen-part' }, h('h3', {}, title), h('span', { class: 'gen-count' }, String(n)));

// Questions when the description is too thin: answer boxes, then Generate runs again with the answers.
function questionsPanel(qs, run) {
  const boxes = qs.map(() => h('textarea', { rows: 2 }));
  return h('div', { class: 'panel gen-draft' },
    genHead('Before it is written', 'A few questions first', 'The description is too thin to write a good preset. Answer what you can; short answers are fine.'),
    ...qs.map((q, i) => field(q, boxes[i])),
    h('div', { class: 'gen-actions' }, h('button', { class: 'btn primary', onclick: () => run(qs.map((q, i) => `${q}\n${boxes[i].value.trim()}`).join('\n')) }, 'Generate')));
}

// The preview of a new preset: every beat with why and evidence, every objection with how often it came up.
function previewPanel(d, save, discard) {
  const g = d.preset;
  const actions = h('div', { class: 'gen-actions' }, h('button', { class: 'btn primary', onclick: save }, 'Save preset'), h('button', { class: 'btn', onclick: discard }, 'Discard'));
  if (d.kind === 'notes') return h('div', { class: 'panel gen-draft' }, genHead('Preview', g.name, g.description),
    h('ol', { class: 'gen-sections' }, (g.sections || []).map((x) => h('li', {}, x))), actions);
  const n = (g.calls || []).length;
  return h('div', { class: 'panel gen-draft' },
    genHead('Preview', g.name, g.description),
    callsRead(g.calls),
    draftWarnings(g.warnings),
    genPart('Checklist', g.checklist.length),
    g.checklist.map((b, i) => h('div', { class: 'gen-item' },
      h('span', { class: 'gen-n' }, String(i + 1)),
      h('div', { class: 'gen-main' }, h('b', { class: 'gen-t' }, b.label),
        genDefs([['Counts when', b.counts], ['Listens for', genPhrases(b.phrases)], ['Why', b.why]]), draftQuote(b.evidence)))),
    genPart('Objections', g.objections.length),
    g.objections.map((o) => h('div', { class: 'gen-item gen-obj' },
      h('div', { class: 'gen-main' },
        h('div', { class: 'gen-t-row' }, h('b', { class: 'gen-t' }, o.title), h('span', { class: 'gen-seen' }, n ? `Heard on ${o.seen} of ${n} call${n === 1 ? '' : 's'}` : 'Not checked against calls')),
        genDefs([['When', o.trigger], ['Say', genSay(o.response)], ['Careful', o.caveat], ['Why', o.why]]), draftQuote(o.quote)))),
    actions);
}

// The diff for "Improve with AI": each change with its reason. Nothing is written until Accept.
const DIFF_LABEL = { add: 'Added', remove: 'Removed', reword: 'Reworded', reorder: 'Moved' };
function diffPanel(d, accept, discard, was = {}) {
  const g = d.preset;
  if (d.kind === 'notes') return h('div', { class: 'panel gen-draft' }, genHead('Proposed sections', was.name || g.name, 'Nothing changes until you accept'),
    h('ol', { class: 'gen-sections' }, (g.sections || []).map((x) => h('li', {}, x))),
    h('div', { class: 'gen-actions' }, h('button', { class: 'btn primary', onclick: accept }, 'Accept'), h('button', { class: 'btn', onclick: discard }, 'Discard')));
  const changes = g.changes || [];
  // The new wording under each added or reworded item, and what it said before.
  const oldB = new Map((was.checklist || []).map((b) => [b.id, b]));
  const oldO = new Map((was.objections || []).map((o) => [o.id, o]));
  const detail = (c) => {
    const why = ['Why', c.why || 'No reason given'];
    if (c.type !== 'add' && c.type !== 'reword') return genDefs([why]);
    if (c.kind === 'beats') {
      const b = (g.checklist || []).find((x) => x.id === c.id); const o = oldB.get(c.id);
      if (!b) return genDefs([why]);
      return [genDefs([['Was', o && o.label !== b.label ? h('s', { class: 'gen-was' }, o.label) : null], why, ['Counts when', b.counts], ['Listens for', genPhrases(b.phrases)]]), draftQuote(b.evidence)];
    }
    const o = (g.objections || []).find((x) => x.id === c.id); const w = oldO.get(c.id);
    if (!o) return genDefs([why]);
    return [genDefs([['Was', w && w.title !== o.title ? h('s', { class: 'gen-was' }, w.title) : null], why, ['Say', genSay(o.response)]]), draftQuote(o.quote)];
  };
  // Every change has a tick box: an unticked one is left as it was when the rest are accepted.
  const skip = d.skip || (d.skip = new Set());
  const acceptBtn = h('button', { class: 'btn primary', onclick: accept }, 'Accept changes');
  const rows = changes.map((c) => {
    const box = h('input', { type: 'checkbox', class: 'diff-pick', title: 'Untick to leave this one as it is', 'aria-label': `Accept: ${c.label}` });
    box.addEventListener('change', () => { if (box.checked) skip.delete(changeKey(c)); else skip.add(changeKey(c)); sync(); });
    const row = h('div', { class: `diff-row diff-${c.type}` }, box,
      h('span', { class: 'diff-tag' }, DIFF_LABEL[c.type] || c.type),
      h('div', { class: 'gen-main' }, h('b', { class: 'gen-t' }, c.label), detail(c)));
    return { c, box, row };
  });
  const sync = () => {
    const on = changes.filter((c) => !skip.has(changeKey(c))).length;
    acceptBtn.disabled = !on;
    acceptBtn.textContent = on === changes.length ? 'Accept changes' : `Accept ${on} of ${changes.length} changes`;
    rows.forEach(({ c, box, row }) => { const off = skip.has(changeKey(c)); box.checked = !off; row.classList.toggle('diff-off', off); });
  };
  sync();
  const count = `${changes.length} proposed change${changes.length === 1 ? '' : 's'}`;
  return h('div', { class: 'panel gen-draft' },
    genHead('Improve with AI', changes.length ? count : 'Nothing needs to change', changes.length ? 'Nothing changes until you accept. Untick a change to leave that one as it is.' : 'The calls and the playbook give no reason to change this preset.'),
    callsRead(g.calls),
    draftWarnings(g.warnings),
    rows.map((r) => r.row),
    h('div', { class: 'gen-actions' }, changes.length ? acceptBtn : null, h('button', { class: 'btn', onclick: discard }, changes.length ? 'Discard' : 'Close')));
}

// One key per change in the list. Moved beats share a key: their order is taken or left as a whole.
const changeKey = (c) => (c.type === 'reorder' ? `${c.kind}:reorder` : `${c.kind}:${c.type}:${c.id}`);

// The items to save when some changes are unticked. An unticked change stays as it was: a reworded
// item keeps its old wording, an added one is left out, a removed one goes back after the item it
// used to follow, and moved beats keep their old order.
function pickedItems(olds, news, kind, skip) {
  const oldBy = new Map(olds.map((x) => [x.id, x]));
  const list = news.filter((n) => oldBy.has(n.id) || !skip.has(`${kind}:add:${n.id}`))
    .map((n) => (oldBy.has(n.id) && skip.has(`${kind}:reword:${n.id}`) ? oldBy.get(n.id) : n));
  olds.forEach((o, i) => {
    if (list.some((x) => x.id === o.id) || !skip.has(`${kind}:remove:${o.id}`)) return;
    let at = 0;
    for (let j = i - 1; j >= 0 && !at; j--) { const k = list.findIndex((x) => x.id === olds[j].id); if (k >= 0) at = k + 1; }
    list.splice(at, 0, o);
  });
  if (skip.has(`${kind}:reorder`)) {
    const byId = new Map(list.map((x) => [x.id, x]));
    const slots = list.map((x, i) => (oldBy.has(x.id) ? i : -1)).filter((i) => i >= 0);
    olds.filter((o) => byId.has(o.id)).forEach((o, n) => { list[slots[n]] = byId.get(o.id); });
  }
  return list;
}

// Teammates can read the presets; only the admin edits them.
async function renderPresets() {
  const locked = !!viewer() && viewer().role === 'member';
  if (locked && (presetEditing === '__ai' || presetEditing === '__deleted')) presetEditing = null;
  const who = locked ? 'member' : `${(viewer() && viewer().id) || ''}`;
  if (who !== presetHistoryWho) { presetsUnsaved.clear(); presetsWere.clear(); presetHistoryWho = who; presetHistory = null; presetHistoryAt = 0; }
  const fresh = pageTicket();
  await renderPresetsInner();
  if (!locked || !fresh()) return;
  $view.querySelectorAll('.preset-adds, .preset-head .more-wrap, .editor-block .row-btns').forEach((el) => el.remove());
  $view.querySelectorAll('input, select, textarea, button:not(.preset-tab):not(.allow), [contenteditable="true"]').forEach((el) => { if (el.isContentEditable) el.contentEditable = 'false'; else el.disabled = true; });
  $view.querySelector('.sub')?.after(h('div', { class: 'banner' }, 'Only Dylan can change presets. You can read them here.'));
}

// On a phone the preset opens under the list: go to it.
async function openPreset(id) {
  presetEditing = id;
  await renderPresets();
  if (innerWidth <= 760) $view.querySelector('.presets-layout > :last-child')?.scrollIntoView();
}

async function renderPresetsInner() {
  const fresh = pageTicket();
  if (presetSaveNow) await presetSaveNow();
  readPresets();
  const presets = withUnsaved(presetsCache = await call('presets:get'));
  let from = structuredClone(beforeUnsaved(presetsCache)); // what this page started from: a save sends it along, so only what changed here is written
  const settings = await call('settings:get');
  if (!fresh()) return;
  if (presetEditing !== '__ai' && presetEditing !== '__deleted' && (!presetEditing || !presets.some((p) => p.id === presetEditing))) presetEditing = presets[0]?.id;
  if (presetDraft && (presetDraft.mode === 'new' ? presetEditing !== '__ai' : presetDraft.baseId !== presetEditing)) presetDraft = null;
  if (presetEditing !== '__ai') genError = '';
  const p = presets.find((x) => x.id === presetEditing);
  const savedLabel = h('span', { class: 'saved', role: 'status' }, presetsUnsaved.size ? 'Not saved' : '');

  // Null when it did not save: it says so, and the page stays as it is. Else the team's list as it is now.
  let again = presetsUnsaved.size > 0; // the first save of this page is one that failed before: it was said then
  const saveList = async (list) => {
    const sent = structuredClone(list.find((x) => x.id === p?.id)); // the open preset, as the page has it
    const r = await call('presets:save', { list, from }).catch(() => ({ ok: false }));
    if (r?.ok === false) { if (!again) flashError(r.error); return null; }
    dropPresets(); presetsChanged();
    const now = Array.isArray(r) ? r : list;
    // The page keeps its own copy of the open preset: the next save is told from that, or what a teammate added to it
    // meanwhile would look taken out here.
    from = structuredClone(now).map((x) => (sent && x.id === sent.id ? sent : x));
    return now;
  };
  let saving = Promise.resolve();
  let flushed = false; // saved because the page is being drawn again: once is enough
  const persist = debounce(() => {
    saving = saving.then(async () => { // one at a time: each starts from what the one before it gave back
      const list = await saveList(presets);
      again = false;
      if (!list) { if (p) keepPreset(p, from.find((x) => x.id === p.id)); savedLabel.textContent = 'Not saved'; return; }
      savedLabel.textContent = 'Saved';
      setTimeout(() => { if (savedLabel.textContent === 'Saved') savedLabel.textContent = ''; }, 1500);
      // A teammate may have changed a preset meanwhile: the next save must hold that too, and the list shows it.
      const shown = () => JSON.stringify(presets.map((x) => [x.id, x.name, sizeOf(x)]));
      const was = shown();
      presets.splice(0, presets.length, ...list.map((x) => (x.id === p?.id ? p : x)));
      if (shown() !== was && !flushed && fresh() && !editingInView()) renderPresets();
    });
  }, 450);
  // Adding, removing and replacing a preset: the page moves on only once it is saved, and a second press waits.
  let changing = false;
  const change = async (edit, then) => {
    if (changing) return;
    changing = true;
    await presetSaveNow();
    if (await saveList(edit([...presets]))) { then(); return renderPresets(); }
    changing = false;
  };
  presetSaveNow = () => { flushed = true; persist.flush(); return Promise.race([saving, new Promise((r) => setTimeout(r, 4000))]); };   // never holds the page for a save that is stuck offline
  const touch = () => { savedLabel.textContent = 'Saving…'; persist(); };
  if (again) persist();

  // Kept copies (see presetHistory). A preset that is gone from the list shows under "Deleted"
  // with its newest copy; one that is still here lists its copies under "Earlier versions".
  const goneRows = () => { const live = new Set(presets.map((x) => x.id)); const seen = new Set(); return (presetHistory || []).filter((r) => !live.has(r.presetId) && !seen.has(r.presetId) && seen.add(r.presetId)); };
  const keptErr = h('div', { class: 'form-error kept-err' });
  const bringBack = async (r, ask, btn) => {
    if (!await askFirst(ask)) return;
    btn.disabled = true; keptErr.textContent = '';
    await presetSaveNow();     // a half-typed edit lands first, so it is never written over the copy
    const res = await call('presets:restore', r.id).catch((e) => ({ ok: false, error: String(e.message || e) }));
    if (!res || !res.ok) { btn.disabled = false; keptErr.textContent = (res && res.error) || 'Cue could not bring it back. Try again.'; return; }
    presetsChanged();
    presetEditing = r.presetId; versionsFor = null; presetHistoryAt = 0;
    renderPresets();
  };
  const keptRow = (r, text, action, ask) => h('div', { class: 'kept-row' },
    h('div', { class: 'kept-what' }, text),
    h('button', { class: 'btn', onclick: (e) => bringBack(r, ask, e.currentTarget) }, action));
  const deletedTab = h('button', { class: `preset-tab deleted-tab ${presetEditing === '__deleted' ? 'on' : ''}`, onclick: () => openPreset('__deleted') });
  const deletedList = h('div', { class: 'kept-list' });
  const versionsLink = h('button', { class: 'btn ghost', onclick: () => { versionsFor = versionsFor === presetEditing ? null : presetEditing; paintKept(); if (versionsFor) loadPresetHistory(true); } }, 'Earlier versions');
  const versionsList = h('div', { class: 'kept-list' });
  const about = h('p');
  const T = coached() ? 'Presets' : 'Templates';
  const plain = (x) => x.kind === 'notes' || !coached(); // its checklist and objections are kept, and not shown: there is no coach to use them
  const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const sizeOf = (x) => (x.kind !== 'notes' && !coached() ? ['Sales call'] : x.kind === 'notes' ? ['Notes template', count((x.sections || []).length, 'section')] : [count(x.checklist.length, 'beat'), count((x.objections || []).length, 'objection')]);
  const paintKept = () => {
    const gone = goneRows();
    deletedTab.hidden = !gone.length && presetEditing !== '__deleted';
    deletedTab.textContent = `Deleted (${gone.length})`;
    deletedList.replaceChildren(...(gone.length
      ? gone.map((r) => keptRow(r, [h('b', {}, r.name || 'Untitled preset'), h('small', {}, `${r.kind === 'deleted' ? 'Deleted' : 'Last kept'} ${keptWhen(r.at)}${r.by ? ` by ${r.by}` : ''}`)], 'Bring back',
        { title: `Bring back the preset "${r.name || 'Untitled preset'}"?`, words: 'It returns to the list as it was.', confirm: 'Bring back' }))
      : [h('p', { class: 'kept-none' }, presetHistory ? 'Nothing here. A preset that gets deleted is kept here, so it can be brought back.' : 'Loading…')]));
    versionsLink.hidden = !presetHistory;
    const mine = (presetHistory || []).filter((r) => r.presetId === presetEditing);
    if (p) about.textContent = [...sizeOf(p), mine.length ? `changed ${agoText(mine[0].at)}` : null].filter(Boolean).join(', ');
    versionsList.replaceChildren(...(versionsFor !== presetEditing || !presetHistory ? [] : [
      h('div', { class: 'kept-head' }, 'Earlier versions of this preset'),
      mine.length ? null : h('p', { class: 'kept-none' }, 'None yet. Cue keeps a copy each time this preset is changed.'),
      ...mine.map((r) => keptRow(r, [h('b', {}, r.name || 'Untitled preset'), h('small', {}, `In use until ${keptWhen(r.at)}, then ${r.kind === 'deleted' ? 'deleted' : 'changed'}${r.by ? ` by ${r.by}` : ''}`)], 'Restore',
        { title: `Put this preset back to how it was until ${keptWhen(r.at)}?`, words: 'The version you have now is kept under Earlier versions, so you can switch back.', confirm: 'Restore' })),
    ]));
  };
  presetHistoryPaint = paintKept;
  paintKept();
  loadPresetHistory();

  const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'item';
  const uniqueId = (base, list) => { let id; do id = `${slug(base)}-${Math.random().toString(36).slice(2, 8)}`; while (list.some((x) => x.id === id)); return id; }; // (two people adding one at the same time: two ids)
  const csv = (arr) => (arr || []).join(', ');
  const fromCsv = (s) => String(s).split(',').map((x) => x.trim()).filter(Boolean);

  const tabs = h('div', { class: 'preset-tabs' },
    presets.map((x) => h('button', { class: `preset-tab ${x.id === presetEditing ? 'on' : ''}`, onclick: () => openPreset(x.id) },
      ico(x.kind === 'notes' ? 'notesTab' : 'presets'),
      h('span', {}, x.name, h('small', {}, [...sizeOf(x), settings.defaultPresetId === x.id ? 'default' : null].filter(Boolean).join(' · '))))),
    h('div', { class: 'preset-adds' },
      h('button', { class: 'btn ghost sm', onclick: () => {
        const np = { id: uniqueId('new-preset', presets), name: coached() ? 'New preset' : 'New template', description: '', checklist: [], objections: [], ...(coached() ? {} : { kind: 'notes', sections: ['Summary', 'Key points', 'Next steps'] }) };
        change((list) => [...list, np], () => { presetEditing = np.id; });
      } }, ico('plus'), coached() ? 'New preset' : 'New template'),
      h('button', { class: `btn ghost sm ai-tab ${presetEditing === '__ai' ? 'on' : ''}`, onclick: () => openPreset('__ai') }, ico('pen'), 'Write one with AI')),
    deletedTab);

  if (presetEditing === '__deleted') {
    $view.replaceChildren(
      h('h1', { class: 'page' }, T),
      h('p', { class: 'sub' }, 'Deleted presets are kept. Bring one back and it returns to the list as it was.'),
      h('div', { class: 'presets-layout' }, tabs, h('div', {}, deletedList, keptErr)));
    return;
  }

  if (presetEditing === '__ai') {
    const kind = h('select', { class: 'input', style: 'width:auto' }, coached() ? h('option', { value: 'coach' }, 'Coaching preset (checklist + objections)') : null, h('option', { value: 'notes' }, 'Note-taking template'));
    const prev = genRequest || {};
    kind.value = coached() ? prev.kind || 'coach' : 'notes';
    const desc = h('textarea', { rows: 3, placeholder: 'e.g. Closing call for a manufacturer owner who already took a discovery call. Sell held meetings vs hiring an SDR, get the decision on the call.', value: prev.description || '' });
    const script = h('textarea', { rows: 5, placeholder: 'Optional: a script, call notes or a playbook section', value: prev.script || '' });
    const learn = h('input', { type: 'checkbox', checked: prev.fromCalls !== false });
    const err = h('div', { class: 'form-error' }, genError);
    const gp = pictureStrip(genPics);
    gp.watch(desc); gp.watch(script);
    const go1 = h('button', { class: 'btn primary', onclick: () => run({ kind: kind.value, description: desc.value.trim(), script: script.value, images: picsToSend(genPics), fromCalls: learn.checked && kind.value === 'coach' }) }, 'Generate');
    // Generate (or run again with the answers to the questions). The draft is shown, not saved.
    // Errors are kept in genError: the page is rebuilt after a failure, and the message must survive that.
    async function run(req) {
      genRequest = req; genError = ''; presetDraft = null;
      if (!req.description && !req.script.trim() && !(req.images || []).length) { genError = 'Describe the call, or paste a script or a picture to build from.'; return renderPresets(); }
      go1.disabled = true; go1.textContent = 'Writing… (a minute or two)';
      const r = await call('presets:generate', req);
      go1.disabled = false; go1.textContent = 'Generate';
      if (!r.ok) { genError = r.error; return renderPresets(); }
      presetDraft = { mode: 'new', kind: req.kind, preset: r.preset };
      renderPresets();
    }
    const saveNew = () => {
      const g = presetDraft.preset;
      const base = { id: uniqueId(g.name || 'ai-preset', presets), name: g.name, description: g.description || '' };
      const np = presetDraft.kind === 'notes'
        ? { ...base, kind: 'notes', sections: g.sections || [], checklist: [], objections: [] }
        : { ...base, checklist: g.checklist.map(({ id, label, counts, phrases }) => ({ id, label, counts, phrases })), objections: g.objections.map(({ id, title, trigger, phrases, caveat, response }) => ({ id, title, trigger, phrases, caveat, response, links: [] })) };
      change((list) => [...list, np], () => { presetEditing = np.id; presetDraft = null; genPics.length = 0; });
    };
    const discardNew = () => { presetDraft = null; renderPresets(); };
    const draft = presetDraft && presetDraft.mode === 'new' ? presetDraft : null;
    const draftView = !draft ? null
      : (draft.preset.questions || []).length && !(draft.preset.checklist || []).length
        ? questionsPanel(draft.preset.questions, (answers) => run({ ...genRequest, description: `${genRequest.description}\n\nAnswers to your questions:\n${answers}` }))
        : previewPanel(draft, saveNew, discardNew);
    $view.replaceChildren(
      h('h1', { class: 'page' }, T),
      h('p', { class: 'sub' }, coached() ? 'Describe a kind of call and Claude writes the preset using our profile, the closing playbook and, if you like, what actually came up on our recent calls. You review it before anything is saved.' : 'Describe a kind of meeting and Claude writes the template. You review it before anything is saved.'),
      h('div', { class: 'presets-layout' }, tabs, h('div', {}, h('div', { class: 'panel' },
        coached() ? field('Make a', kind) : null,
        field('What kind of call is it?', desc),
        field('Build it from', script),
        h('div', { class: 'pic-row' }, gp.button, gp.note, gp.pick),
        gp.strip,
        !coached() ? null : h('label', { class: 'toggle' }, learn, h('span', { class: 'tx' }, h('b', {}, 'Learn from our recent calls'), h('span', {}, 'Reads the transcripts of our recent sales calls, won and lost, so the objections match what prospects really say.'))),
        err,
        h('div', { class: 'gen-go' }, go1)),
      draftView)));
    return;
  }

  if (!p) { $view.replaceChildren(h('h1', { class: 'page' }, T), tabs); return; }

  // Improve the open preset with AI: the proposed changes are shown; Accept writes them.
  // The box takes as much as is pasted into it (notes, a message from someone, a long brief) and pictures.
  const improveInput = h('textarea', { rows: 1, value: improveText, oninput: (e) => { improveText = e.target.value; }, placeholder: 'Type or paste what should change. A line is fine, so is a long brief or a pasted message. Pictures too.' });
  const ip = pictureStrip(improvePics);
  const improveErr = h('div', { class: 'form-error' });
  const improveBtn = h('button', { class: 'btn', onclick: async () => {
    improveErr.textContent = '';
    improveBtn.disabled = true; improveBtn.textContent = p.kind === 'notes' ? 'Writing… (about a minute)' : 'Reading our calls… (a minute or two)';
    const nothing = !improveText.trim() && !improvePics.length;
    const r = await call('presets:generate', { kind: p.kind === 'notes' ? 'notes' : 'coach', existing: JSON.parse(JSON.stringify(p)), instructions: improveText.trim() || (nothing ? 'Nothing specific. Change only what our recent calls or the playbook give a clear reason to change, and leave everything else exactly as it is.' : 'See the pictures: make the changes they call for.'), images: picsToSend(improvePics), fromCalls: p.kind !== 'notes' });
    improveBtn.disabled = false; improveBtn.textContent = 'Improve with AI';
    if (!r.ok) { improveErr.textContent = r.error; return; }
    presetDraft = { mode: 'improve', kind: p.kind === 'notes' ? 'notes' : 'coach', baseId: p.id, preset: r.preset };
    renderPresets();
  } }, 'Improve with AI');
  // The whole box is the text field: a click anywhere in it that is not a button or a picture starts typing.
  const improveRow = ip.watch(h('div', { class: 'improve', onmousedown: (e) => { if (e.target.closest('button, input, textarea, .pic')) return; e.preventDefault(); improveInput.focus(); } }, improveInput, ip.strip,
    h('div', { class: 'improve-foot' }, ip.button, ip.note, ip.pick, h('span', { class: 'grow' }), improveBtn)));
  // Accept: keep the preset's name, description and settings; change only the beats and objections the diff lists and the person left ticked.
  const acceptImprove = () => {
    const g = presetDraft.preset;
    const skip = presetDraft.skip || new Set();
    const bBy = new Map((p.checklist || []).map((b) => [b.id, b]));
    const oBy = new Map((p.objections || []).map((o) => [o.id, o]));
    const np = presetDraft.kind === 'notes'
      ? { ...p, sections: g.sections || [] }
      : { ...p,
        checklist: pickedItems(p.checklist || [], g.checklist, 'beats', skip).map((b) => ({ ...(bBy.get(b.id) || {}), id: b.id, label: b.label, counts: b.counts, phrases: b.phrases })),
        objections: pickedItems(p.objections || [], g.objections, 'objections', skip).map((o) => ({ ...(oBy.get(o.id) || { links: [] }), id: o.id, title: o.title, trigger: o.trigger, phrases: o.phrases, caveat: o.caveat, response: o.response })) };
    change((list) => list.map((x) => (x.id === np.id ? np : x)), () => {
      presetDraft = null;
      improveText = ''; improvePics.length = 0;   // the ask is done; Discard keeps it, to reword and run again
    });
  };
  const discardImprove = () => { presetDraft = null; renderPresets(); };
  const improveDraft = presetDraft && presetDraft.mode === 'improve' && presetDraft.baseId === p.id ? diffPanel(presetDraft, acceptImprove, discardImprove, p) : null;

  // Drawn again after a beat or an objection moved or was added: the cursor goes along with it.
  const redrawAt = async (n, what) => { touch(); await renderPresets(); $view.querySelectorAll('.editor-block')[n]?.querySelector(what)?.focus(); };
  const move = (arr, i, d) => { const j = i + d; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; redrawAt(j, `[aria-label="Move ${d < 0 ? 'up' : 'down'}"]`); };

  // See it on a call: a step-by-step preview of the card, or a full AI test call.
  const isAdmin = !authState.user || viewer().role === 'admin';
  const tryOut = h('div', { class: 'test-out' });
  const tryPanel = h('div', { class: 'panel try-panel' },
    h('div', { class: 'try-head' },
      h('span', { class: 'grow' }, h('b', {}, 'See it on a call'), h('span', {}, p.kind === 'notes'
        ? 'Walk through a call with this template: the call card, “Meeting over?” and the notes.'
        : `Walk through every stage of a call on the real call card, with this preset’s ${p.checklist.length} beat${p.checklist.length === 1 ? '' : 's'} and ${(p.objections || []).length} objection${(p.objections || []).length === 1 ? '' : 's'}. Nothing is recorded.`)),
      h('div', { class: 'try-btns' },
      h('button', { class: 'btn primary allow', onclick: async () => {
        const r = await call('preview:start', JSON.parse(JSON.stringify(p)));
        if (!r.ok) tryOut.textContent = r.error;
      } }, 'Preview on a call'),
      !WEB && isAdmin && p.kind !== 'notes' ? h('button', { class: 'btn', onclick: async (e) => {
        e.target.disabled = true; e.target.textContent = 'Writing a test call… (about 30 s)'; tryOut.textContent = '';
        const r = await call('preview:testCall', JSON.parse(JSON.stringify(p)));
        e.target.disabled = false; e.target.textContent = 'Test call with AI';
        tryOut.textContent = r.ok ? (r.waiting ? 'Click Start on the “Call detected” card. Claude wrote a call that covers every beat and raises the objections; it plays at 2× with the real AI cues, then writes notes (private, in My notes).' : 'Running.') : r.error;
      } }, 'Test call with AI') : null)),
    tryOut);

  // Advanced: when to use it, and coaching targets that differ from the team's.
  const teamCoach = await call('coaching:get').catch(() => null);
  const STAGES = [['opening', 'Opening'], ['discovery', 'Discovery'], ['pitch', 'Pitch'], ['objection', 'Objection'], ['close', 'Close'], ['wrap_up', 'Wrap-up']];
  const pc = () => { p.coaching = p.coaching || {}; p.coaching.talk_targets = p.coaching.talk_targets || {}; return p.coaching; };
  const numIn = (value, placeholder, onset) => h('input', { type: 'number', class: 'num-in', min: '0', max: '100', value: value ?? '', placeholder: String(placeholder ?? ''), oninput: (e) => { onset(e.target.value === '' ? undefined : Number(e.target.value)); touch(); } });
  const advanced = h('details', { class: 'advanced', open: !!((p.match || []).length || Object.keys(p.coaching?.talk_targets || {}).length || p.coaching?.monologue_seconds) },
    h('summary', {}, 'Advanced'),
    h('div', { class: 'panel' },
      field('Use automatically for meetings titled', h('input', { type: 'text', value: csv(p.match), placeholder: 'e.g. intro, discovery, demo', oninput: (e) => { p.match = fromCsv(e.target.value); touch(); } }),
        'Comma separated. When a calendar meeting’s title has one of these words, Cue picks this preset for it.'),
      plain(p) ? null : h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'Your talk share for this preset (%)'),
        h('div', { class: 'stage-grid' }, STAGES.map(([k, label]) => h('label', { class: 'stage-cell' }, h('span', {}, label),
          numIn(p.coaching?.talk_targets?.[k], teamCoach?.talk_targets?.[k], (v) => { const c = pc(); if (v == null) delete c.talk_targets[k]; else c.talk_targets[k] = v; })))),
        h('div', { class: 'hint' }, 'Leave a box empty to use the team target (shown faded). The card marks the target on the talk bar for each stage.')),
      plain(p) ? null : field('Longest monologue before a nudge (seconds)', numIn(p.coaching?.monologue_seconds, teamCoach?.monologue_seconds, (v) => { const c = pc(); if (v == null) delete c.monologue_seconds; else c.monologue_seconds = v; }),
        'Empty uses the team setting.')));

  const wins = coached() && authState.user ? await call('wins:get').catch(() => null) : null;
  const pst = wins?.stats?.[p.id];
  const beatStat = (id) => { const b = pst?.beats.find((x) => x.id === id); return b && (b.won.n || b.lost.n) ? h('span', { class: `beat-stat ${b.gap >= 30 ? 'good' : b.gap <= -20 ? 'bad' : ''}`, title: 'From won and lost sales calls (What wins)' }, `Won ${b.won.k}/${b.won.n} · Lost ${b.lost.k}/${b.lost.n}`) : null; };
  const itemBlocks = p.checklist.map((it, i) => h('div', { class: 'editor-block' },
    h('div', { class: 'bar' }, h('span', { class: 'n' }, `Beat ${i + 1}`), beatStat(it.id), h('span', { class: 'row-btns' },
      iconBtn('up', 'Move up', () => move(p.checklist, i, -1)),
      iconBtn('down', 'Move down', () => move(p.checklist, i, 1)),
      iconBtn('trash', 'Remove', () => { p.checklist.splice(i, 1); touch(); renderPresets(); }))),
    field('What he should do', h('input', { type: 'text', value: it.label, oninput: (e) => { it.label = e.target.value; touch(); } }), 'Shown on the cue card. Keep it short.'),
    field('Counts as done when', h('textarea', { rows: 2, value: it.counts || '', oninput: (e) => { it.counts = e.target.value; touch(); } }), 'Plain words. The AI uses this to recognize it even when he says it differently.'),
    field('Key phrases', h('input', { type: 'text', value: csv(it.phrases), oninput: (e) => { it.phrases = fromCsv(e.target.value); touch(); } }), 'Comma separated. If he says any of these, it ticks instantly.'),
  ));

  const objBlocks = (p.objections || []).map((o, i) => h('div', { class: 'editor-block' },
    h('div', { class: 'bar' }, h('span', { class: 'n' }, `Objection ${i + 1}`), h('span', { class: 'row-btns' },
      iconBtn('trash', 'Remove', () => { p.objections.splice(i, 1); touch(); renderPresets(); }))),
    field('Objection', h('input', { type: 'text', value: o.title, oninput: (e) => { o.title = e.target.value; touch(); } }), 'The card title, e.g. "Do you have experience in X?"'),
    field('Shows up when', h('textarea', { rows: 2, value: o.trigger || '', oninput: (e) => { o.trigger = e.target.value; touch(); } }), 'Describe what the prospect says, in plain words.'),
    field('Trigger phrases', h('input', { type: 'text', value: csv(o.phrases), oninput: (e) => { o.phrases = fromCsv(e.target.value); touch(); } }), 'Comma separated. If the prospect says any of these, the card shows instantly.'),
    field('Note on the card', h('input', { type: 'text', value: o.caveat || '', oninput: (e) => { o.caveat = e.target.value; touch(); } }), 'Optional, e.g. "Only say no if it is true."'),
    field('What to say', h('textarea', { rows: 6, value: (o.response || []).join('\n'), oninput: (e) => { o.response = e.target.value.split('\n').map((x) => x.trim()).filter(Boolean); touch(); } }), 'One line per point. Short lines read better mid-call.'),
    field('Links', h('textarea', { rows: 2, value: (o.links || []).map((l) => `${l.label} | ${l.url}`).join('\n'), oninput: (e) => {
      o.links = e.target.value.split('\n').map((line) => { const [label, url] = line.split('|').map((x) => (x || '').trim()); return url ? { label: label || 'Open', url } : null; }).filter(Boolean); touch();
    } }), 'Optional. One per line as "Label | https://…", e.g. call recordings to show.'),
  ));

  const duplicate = () => {
    const copy = JSON.parse(JSON.stringify(p)); copy.id = uniqueId(`${p.id}-copy`, presets); copy.name = `${p.name} (copy)`;
    change((list) => [...list, copy], () => { presetEditing = copy.id; });
  };
  const remove = async () => {
    // An empty preset (nothing in it yet) is not kept, so it gets the plain question.
    const kept = presetHistory && ((p.checklist || []).length || (p.objections || []).length || (p.sections || []).length || String(p.description || '').trim());
    if (!await askFirst({ title: `Delete the preset "${p.name}"?`, words: kept ? 'It is kept under Deleted, so you can bring it back.' : '', confirm: 'Delete', danger: true }) || !presets.includes(p)) return;
    change((list) => list.filter((x) => x.id !== p.id), () => { presetEditing = null; presetHistoryAt = 0; });
  };
  const name = h('h2', {}, p.name);
  $view.replaceChildren(
    pageHead(T, savedLabel),
    h('p', { class: 'sub' }, coached() ? 'Coaching presets are a checklist of beats plus the objections to watch for. Note templates set the sections for note-only meetings. Pick one when a call starts.' : 'How the notes of each kind of meeting are laid out. Cue picks one by the meeting’s title; you can change it on the note.'),
    h('div', { class: 'presets-layout' }, tabs, h('div', {},
      h('div', { class: 'preset-head' }, h('div', { class: 'grow' }, name, about),
        versionsLink,
        settings.defaultPresetId === p.id ? h('span', { class: 'chip' }, coached() ? 'Default for detected calls' : 'Your usual')
          : h('button', { class: 'btn', onclick: async () => { const r = await call('settings:save', { defaultPresetId: p.id }); if (r?.ok === false) flashError(r.error); else renderPresets(); } }, 'Make default'),
        dotsMenu(['Duplicate', duplicate], presets.length > 1 ? ['Delete', remove, true] : null)),
      versionsList, keptErr,
      h('div', { class: 'panel' },
        field('Name', h('input', { type: 'text', value: p.name, oninput: (e) => { p.name = e.target.value; name.textContent = p.name; touch(); } })),
        field('What this call is for', h('textarea', { rows: 2, value: p.description || '', oninput: (e) => { p.description = e.target.value; touch(); } }), 'Helps the AI write better notes.')),
      coached() ? tryPanel : null,
      p.kind === 'notes' || coached() ? [improveRow, improveErr, improveDraft] : null,
      p.kind === 'notes' ? h('div', {},
        h('div', { class: 'section-head' }, h('h2', {}, 'Note sections')),
        h('div', { class: 'panel' }, field('Sections, one per line', h('textarea', { rows: 7, value: (p.sections || []).join('\n'), oninput: (e) => { p.sections = e.target.value.split('\n').map((x) => x.trim()).filter(Boolean); touch(); } }), 'The notes after the meeting use these as headings, in this order.'))) : null,
      plain(p) ? null : h('div', { class: 'section-head' }, h('h2', {}, 'Checklist')),
      plain(p) ? null : itemBlocks,
      plain(p) ? null : h('button', { class: 'btn editor-add', onclick: () => { p.checklist.push({ id: uniqueId('beat', p.checklist), label: '', counts: '', phrases: [] }); redrawAt(p.checklist.length - 1, 'input'); } }, ico('plus'), 'Add a beat'),
      plain(p) ? null : h('div', { class: 'section-head' }, h('h2', {}, 'Objections')),
      plain(p) ? null : objBlocks,
      plain(p) ? null : h('button', { class: 'btn editor-add', onclick: () => { p.objections = p.objections || []; p.objections.push({ id: uniqueId('objection', p.objections), title: '', trigger: '', phrases: [], caveat: '', response: [], links: [] }); redrawAt(p.checklist.length + p.objections.length - 1, 'input'); } }, ico('plus'), 'Add an objection'),
      advanced,
      !coached() ? null : h('div', { class: 'row' }, h('button', { class: 'link-btn danger', onclick: async () => {
        if (!await askFirst({ title: 'Replace all presets with the starter set?', words: presetHistory ? 'The ones you have now are kept, and can be brought back from Deleted or Earlier versions.' : 'Your edits will be lost.', confirm: 'Replace all', danger: true })) return;
        await presetSaveNow();
        const r = await call('presets:reset').catch(() => ({ ok: false }));
        if (r?.ok === false) return flashError(r.error);
        dropPresets(); presetsChanged(); presetEditing = null; presetHistoryAt = 0; renderPresets();
      } }, 'Reset to starter presets')),
    )),
  );
}

function field(label, control, hint) {
  return h('div', { class: 'field' }, h('label', {}, label), control, hint ? h('div', { class: 'hint' }, hint) : null);
}
// One setting on one line: its name, a line about it (words or an element), and the field or button at the right, if it has one. A switch has its own row (toggle in renderSettings).
const setRow = (title, words, control) => h(control?.matches('input, select') ? 'label' : 'div', { class: 'set-row' },
  h('span', { class: 'tx' }, h('b', {}, title), words ? h('span', {}, words) : null), control);

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

// A teammate is only shown what they may change. Seeing Cue as them, that stays switched off: the preview only looks.
function lockSettings(root) {
  root.querySelectorAll('.panel:not([data-open])').forEach((p) => {
    p.classList.add('locked');
    p.querySelectorAll('input:not([data-own]), select, textarea, button:not(.allow)').forEach((el) => { el.disabled = true; });
  });
}

async function renderSettings() {
  const fresh = pageTicket();
  const s = await call('settings:get');
  const presets = await call('presets:get');
  // Every change is saved at once and says so.
  const save = async (patch) => {
    const r = await call('settings:save', patch);
    if (r?.ok !== false) { flash('Saved'); return true; }
    flashError(r.error); renderSettings();
    return false;
  };
  const out = h('div', { class: 'test-out', role: 'status' });

  const keyInput = (k, placeholder) => h('input', { type: 'password', value: s[k], placeholder, autocomplete: 'off', spellcheck: 'false',
    onfocus: (e) => { if (e.target.value.startsWith('••••')) e.target.value = ''; },
    onchange: (e) => { const v = e.target.value.trim(); if (v) save({ [k]: v }); } });

  // own: a teammate may switch it for themselves (lookOnly in main.js), so the lock leaves it alone (not in See as: that only looks).
  const toggle = (k, title, desc, disabled, own) => h('label', { class: 'toggle' },
    h('input', { type: 'checkbox', checked: !!s[k], disabled, 'data-own': own && !viewAs, onchange: (e) => save({ [k]: e.target.checked }) }),
    h('span', { class: 'tx' }, h('b', {}, title), h('span', {}, desc)));
  const choose = (k, options, wide) => h('select', { class: wide ? 'wide' : null, onchange: (e) => save({ [k]: e.target.value }) },
    options.map(([id, label]) => h('option', { value: id, selected: id === s[k] }, label)));

  // The look is everyone's own. The page is drawn again in it, and the choice keeps the focus.
  const pickLook = async (patch, group) => {
    const was = look;
    applyTheme(patch.theme || s.theme, patch.accent || s.accent);
    if (!await save(patch)) { applyTheme(was.theme, was.accent); return; }
    await renderSettings();
    $view.querySelector(`${group} .on`)?.focus();
  };

  const micSelect = choose('micDeviceId', [['', 'System default']], true);
  const callSelect = choose('callAudioDeviceId', [['', 'Automatic (this computer)']], true);
  if (!WEB) call('devices:list').then((list) => {
    for (const d of list || []) {
      micSelect.append(h('option', { value: d.id, selected: d.id === s.micDeviceId }, d.label));
      callSelect.append(h('option', { value: d.id, selected: d.id === s.callAudioDeviceId }, d.label));
    }
  });
  const mac = onMac();
  const keyRow = (label, key) => h('div', {}, h('span', {}, label), h('span', { class: 'kbd' }, key));

  const team = isClientUser() ? WEB ? null : await updatesPanel() : await teamSettingsPanels(s);
  const locked = !!viewer() && viewer().role === 'member';
  const keysPart = viewer()?.role === 'admin' || isClientUser() ? null : await keysPanel(s, keyInput, save, out);
  if (!fresh()) return;
  $view.replaceChildren(
    h('h1', { class: 'page' }, 'Settings'),
    h('p', { class: 'sub' }, isClientUser() ? 'Your account and how Cue listens to your calls.' : WEB ? 'Cue on the web: everything except recording calls. Recording, the call widget and audio live in the desktop app.' : `Each key and sign-in is only used with the service it belongs to${viewer()?.role === 'admin' ? '. Your Cue sign-in also reads the Master Inbox' : ''}.`),
    viewer()?.role === 'admin' ? h('div', { class: 'banner' },
      ico('shield'),
      h('span', { class: 'grow' }, h('b', {}, 'Team settings are on the Admin page'), coached() ? ' · coaching, playbook, presets, devices, calendars, share links, keys and the simulator' : ' · who we are, devices, calendars, share links and keys'),
      h('button', { class: 'btn', onclick: () => go({ view: 'admin' }) }, 'Open')) : null,
    h('div', { class: 'panel', 'data-open': '' }, h('h3', {}, 'Appearance'),
      // A mode (Light, Dark or the computer's) and a colour on top. Same list as the Master Inbox.
      setRow('Theme', 'For you only.', h('div', { class: 'src-pick', role: 'radiogroup', 'aria-label': 'Theme' }, [['light', 'Light'], ['dark', 'Dark'], ['system', 'Match my computer']].map(([id, label]) => {
        const on = themeMode(s.theme) === id;
        return h('button', { class: on ? 'on' : '', role: 'radio', 'aria-checked': String(on), onclick: () => pickLook({ theme: id }, '.src-pick') }, label);
      }))),
      setRow('Colour', ACCENTS.find(([id]) => id === accentOf(s))[1], h('div', { class: 'accent-pick', role: 'radiogroup', 'aria-label': 'Colour' }, ACCENTS.map(([id, label, light, dark]) => {
        const on = accentOf(s) === id;
        return h('button', { class: on ? 'on' : '', role: 'radio', 'aria-checked': String(on), 'aria-label': label, title: label, onclick: () => pickLook({ accent: id }, '.accent-pick') },
          h('span', { class: 'dot', style: `background:${document.documentElement.dataset.theme === 'dark' ? dark : light}` }));
      })))),
    !authState.user || locked || isClientUser() ? null : h('div', { class: 'panel' }, h('h3', {}, 'Notifications'),
      toggle('notifyTeamCalls', 'Tell me when a teammate starts a call', 'A notification with a link to watch it live.')),
    team,
    keysPart,
    WEB ? null : h('div', { class: 'panel' }, h('h3', {}, 'Audio'),
      locked ? null : [
        setRow('Microphone', null, micSelect),
        setRow('Language', null, choose('language', [['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['', 'Detect automatically']])),
        toggle('captureCallAudio', 'Listen to the other side of the call', 'Captures what plays through this computer\'s speakers or headphones (Meet, Teams, Cal Video). Without it Cue only hears you, and objection cues need key phrases from your side.'),
        setRow('Call audio source', info.platform === 'darwin'
          ? 'Automatic needs Screen & System Audio Recording permission for Cue (System Settings → Privacy & Security). If that doesn\'t pick up the other side, route the call through a loopback device like BlackHole and choose it here.'
          : 'Leave on automatic unless you route call audio through a specific device.', callSelect),
      ],
      info.platform === 'darwin' ? (() => {
        const heard = h('span', { role: 'status' }, 'Play a video with someone talking, then test. macOS may ask to let Cue record system audio: click Allow.');
        return setRow('Test', heard, h('div', { class: 'row' },
          h('button', { class: 'btn allow', onclick: async (e) => {
            e.target.disabled = true; e.target.textContent = 'Listening 5 s…';
            const r = await call('audio:testSystem');
            e.target.disabled = false; e.target.textContent = 'Test call audio';
            heard.textContent = r.ok ? `Working: heard the call audio (level ${Math.round(r.peak * 100)}%).`
              : r.error ? `Didn’t work: ${r.error}`
              : 'Heard only silence. Is something playing? If so, allow Cue under System Settings → Privacy & Security → Screen & System Audio Recording → System Audio Recording Only.';
          } }, 'Test call audio'),
          h('button', { class: 'btn allow', onclick: () => call('app:openScreenSettings') }, 'Open Settings')));
      })() : null),
    WEB ? null : h('div', { class: 'panel' }, h('h3', {}, 'Calls'),
      locked ? null : toggle('detectCalls', 'Notice when a call starts', info.detectSupported ? 'Watches for apps using the microphone and for open meeting windows (Meet, Zoom, Teams, Slack huddles), like Granola.' : `Windows only. On this computer, start calls from the sidebar, the menu bar icon, or ${mac ? 'Cmd+Option' : 'Ctrl+Alt'}+C.`, !info.detectSupported),
      info.platform === 'darwin' ? setRow('Meeting windows', info.windowAccess ? 'Watching (Accessibility allowed)' : 'Off. Allow Cue under Accessibility so a meeting is spotted even with your mic muted.',
        info.windowAccess ? null : h('button', { class: 'btn allow', onclick: () => call('app:openAxSettings') }, 'Open Settings')) : null,
      toggle('recWidget', 'Show the recording widget', 'A small pill at the middle of the right edge of the screen while a call is recorded: the clock, and End when you point at it. It is hidden from most screen shares and recordings. A call Cue starts by itself always shows it.', false, true),
      !coached() ? null : setRow('Cue card', 'One line above the recording widget. Click it to open the full card; the next call opens the way you left it. Drag the open card anywhere and it remembers the spot. It is hidden from screen shares.'),
      isClientUser() ? null : toggle('autoStartMeetings', 'Start recording by itself when a calendar meeting begins', 'Only when you join on Meet, Zoom, Teams, Cal Video or Webex and someone from outside the team is invited. The recording widget shows right away, with End on it. Press End when you leave: a call you join in the same app soon after can be recorded too. Interviews, internal meetings and calls that are not on your calendar always ask first.', false, true),
      locked ? null : toggle('autoStart', 'Start cues without asking', 'Skips the "Call detected" card for every call. ' + (coached() ? 'A booked sales meeting starts with your default preset; other calls start as notes.' : 'A booked sales meeting starts with your usual template.')),
      isClientUser() || locked ? null : setRow(coached() ? 'Default preset' : 'Your usual template', null, choose('defaultPresetId', presets.map((p) => [p.id, p.name]), true))),
    WEB ? null : h('div', { class: 'panel' }, h('h3', {}, 'App'),
      locked ? null : toggle('launchAtLogin', 'Open Cue when you sign in to this computer', `Cue runs quietly in the ${info.platform === 'darwin' ? 'menu bar' : 'tray'}, ready for your next call${isClientUser() ? '' : ' and getting your pre-call briefs ready'}. It does not open a window or start recording.`),
      info.loginItem === 'requires-approval' && s.launchAtLogin ? h('div', { class: 'banner warn' }, 'macOS is not letting Cue open at login. Allow Cue under System Settings → General → Login Items.') : null,
      setRow('Data folder', info.dataDir || '')),
    !coached() || !authState.user || isClientUser() ? null : h('div', { class: 'panel' }, h('h3', {}, 'Tutorial'),
      setRow('Watch how Cue works', 'The 90-second demo. Also in the menu under your name.', h('button', { class: 'btn allow', onclick: () => playDemo() }, ico('demo'), 'Watch'))),
    h('div', { class: 'panel' }, h('h3', {}, 'Keyboard shortcuts'), h('div', { class: 'keys' },
      WEB ? null : [keyRow('Start or end a call', mac ? '⌥⌘C' : 'Ctrl Alt C'), coached() ? keyRow('Open the Cue card, or shrink it to one line', mac ? '⇧⌘Space' : 'Ctrl Shift Space') : null],
      authState.user ? keyRow('Search your calls', mac ? '⌘K' : 'Ctrl K') : null)),
    accountPanel(),
  );
  if (locked) lockSettings($view);
}

// ---------------------------------------------------------------------------

let routedByMain = false;
window.cue.on('route', (r) => { routedByMain = true; if (viewAs) exitViewAs(false); go(r); });
// Typing in a call's notes or title: don't redraw the page under you (it would drop the
// caret and could show an older copy). Redraw only when the call itself moved on, e.g.
// "Writing notes…" became the notes.
const editingInView = () => { const a = document.activeElement; return !!a && $view.contains(a) && (a.isContentEditable || /^(TEXTAREA|INPUT)$/.test(a.tagName)); };
// On Settings a pause in the typing saves nothing, so what is half typed stays until the field is left.
const typingInView = () => editingInView() && !/^(checkbox|radio)$/.test(document.activeElement.type);
window.cue.on('calls:changed', async (p) => {
  renderList();
  if (route.view === 'home') renderHome();
  if (route.view !== 'call' || (p?.id && p.id !== route.id)) return;
  if (!editingInView()) return renderCall(route.id);
  const id = route.id;
  const c = await call('calls:get', id).catch(() => null);
  if (c && route.view === 'call' && route.id === id && c.status !== $view.dataset.status) renderCall(id);
});
window.cue.on('team:changed', (p) => {
  renderList(); renderTeamLive();
  // The call on screen moved on on another computer (its notes are written now): nothing else says so.
  if (route.view === 'call' && p?.id === route.id && p.status && p.status !== $view.dataset.status && !editingInView()) renderCall(route.id);
});
window.cue.on('auth:changed', async () => {
  if (typeof tabMemo !== 'undefined') tabMemo.clear();
  const was = authState.user?.id || null;
  authState = await rawCall('auth:state');
  // Someone else signed in, or nobody is: drop the Ask chats (they can quote the last person's calls).
  if ((authState.user?.id || null) !== was) { closeQuestion?.(); openNotes.clear(); typedNotes.clear(); workspaceDraft = null; }
  if ((authState.user?.id || null) !== was && typeof askReset === 'function') askReset();
  if ((authState.user?.id || null) !== was && typeof learnReset === 'function') learnReset();
  viewAsCheckAccount(); loadTeamEmails(); renderAccount(); renderNav(); renderTeamLive(); countWaiting(); renderFolders(); presetsChanged(); renderView(); });
window.cue.on('computers:changed', () => { countWaiting(); if (route.view === 'admin' || (route.view === 'settings' && !typingInView())) renderView(); });
window.cue.on('monitor:event', (e) => onMonitorEvent(e));
window.cue.on('settings:changed', async (s) => {
  applyTheme(s.theme, s.accent);
  if (route.view === 'settings' && !typingInView()) renderSettings();
  // Presets changed on another computer, on the web or by Claude: the Start menu and an open Presets page show them.
  const had = JSON.stringify(presetsCache);
  presetsChanged();
  if (route.view !== 'presets' || presetsUnsaved.size || editingInView()) return;
  const now = await call('presets:get').catch(() => null);
  if (now && JSON.stringify(now) !== had && route.view === 'presets' && !editingInView()) renderPresets();
});
window.cue.on('live:notes', (n) => { const el = document.getElementById('live-ai-notes'); if (el && n?.text) el.replaceChildren(h('div', { html: renderMd(n.text) })); });
window.cue.on('calendar:changed', () => {
  if (route.view === 'admin' || (route.view === 'settings' && !typingInView())) renderView();
  if (route.view === 'home' && authState.user) renderHome(); // Coming up (it repaints only if something is different)
});
let lastUpdateStatus = null;
window.cue.on('update:changed', (st) => { if (route.view === 'settings' && st.status !== lastUpdateStatus && !typingInView()) renderSettings(); lastUpdateStatus = st.status; });
// The preset preview's control bar: step through the stages of a call.
let previewBar = null;
function drawPreviewBar(info) {
  if (!info) { previewBar?.remove(); previewBar = null; return; }
  const bar = h('div', { class: 'preview-bar' },
    h('div', { class: 'pv-top' },
      h('span', { class: 'pv-dot' }),
      h('span', { class: 'grow' }, h('b', {}, `Preview · ${info.presetName}`), h('span', {}, `${info.step + 1}/${info.steps.length} · ${info.steps[info.step]}`)),
      h('button', { class: 'icon-btn', title: 'Back', 'aria-label': 'Back', html: ICON.back, onclick: () => call('preview:go', -1) }),
      h('button', { class: 'icon-btn', title: info.paused ? 'Play' : 'Pause', 'aria-label': info.paused ? 'Play' : 'Pause', html: info.paused ? ICON.play : ICON.pause, onclick: () => call('preview:pause') }),
      h('button', { class: 'icon-btn', title: 'Next', 'aria-label': 'Next', html: ICON.next, onclick: () => call('preview:go', 1) }),
      h('button', { class: 'icon-btn', title: 'End preview', 'aria-label': 'End preview', html: ICON.x, onclick: () => call('preview:stop') })),
    h('div', { class: 'pv-steps' }, info.steps.map((label, i) => h('button', { class: `pv-step ${i === info.step ? 'on' : i < info.step ? 'past' : ''}`, title: label, onclick: () => call('preview:to', i) }))));
  if (previewBar) previewBar.replaceWith(bar); else document.body.append(bar);
  previewBar = bar;
}
window.cue.on('preview:changed', drawPreviewBar);
window.cue.on('wins:changed', () => { if (route.view === 'wins') renderWins(); });

window.cue.on('live:state', (st) => {
  if (st?.preview) return; // the preset preview only drives the call card
  const wasLive = liveState?.mode === 'live';
  liveState = st;
  if (viewAs && !wasLive && st?.mode === 'live') exitViewAs(); // a call starting on this computer: back to your own Cue
  renderStart();
  if (route.view === 'live') renderLive(false);
  if (wasLive !== (st.mode === 'live')) renderList();
});

// Search every call (titles, people, notes and transcripts). Home's own field does the searching: the side
// menu's hands its words to it, once Home is there (until then the field of the page before may still show).
function homeSearch(use) {
  const find = () => $view.querySelector('.tab-tools .search');
  const before = route.view === 'home' ? null : find();
  if (route.view !== 'home') go({ view: 'home' });
  let tries = 0;
  const t = setInterval(look, 50);
  function look() {
    const box = route.view === 'home' && find();
    if (box && box !== before) use(box); else if (route.view === 'home' && ++tries < 40) return;
    clearInterval(t);
  }
  look();
}
const typeInHome = () => homeSearch((box) => { box.focus(); box.select(); });
const $find = document.getElementById('side-find');
let findSoon;
function findNow() {
  clearTimeout(findSoon);
  const words = $find.value.trim();
  if (words || route.view === 'home') homeSearch((box) => { box.value = words; box.dispatchEvent(new Event('input', { bubbles: true })); });
}
document.querySelector('#side-search .ico').innerHTML = ICON.search;
document.querySelector('#side-search .kbd').textContent = /Mac/i.test(navigator.platform) ? '⌘K' : 'Ctrl K';
$find.addEventListener('input', () => {
  clearTimeout(findSoon);
  if (!document.body.classList.contains('nav-open')) findSoon = setTimeout(findNow, 300); // over a phone's page it waits for Enter
});
$find.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); findNow(); showSideMenu(false); } }); // (the menu's button gets the focus: the same Enter would press it)
$find.addEventListener('blur', () => { clearTimeout(findSoon); $find.value = ''; }); // the words are in Home's field by now
document.getElementById('bar-search').innerHTML = ICON.search;
document.getElementById('bar-search').addEventListener('click', typeInHome);
document.getElementById('bar-ask').innerHTML = ICON.chat;
document.getElementById('bar-ask').addEventListener('click', () => go({ view: 'ask' }));
// Cmd/Ctrl+K: the side menu's search, or Home's own where the menu is closed (a phone).
document.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || !['k', 'j'].includes(e.key.toLowerCase())) return;
  e.preventDefault();
  // Cmd/Ctrl+J: Ask Cue. The box on this page when it has one, else the Ask page.
  if (e.key.toLowerCase() === 'j') { const box = $view.querySelector('.askp-input'); if (box) box.focus(); else if (authState.user && !isClientUser()) go({ view: 'ask' }); return; }
  if ($find.checkVisibility({ visibilityProperty: true })) { $find.focus(); $find.select(); } else typeInHome();
});

// Start once every script on the page (app.js, team.js) has run.
// The look: a mode (light, dark, or the computer's) plus a colour. Same ids as the Master Inbox.
// Synapse blue is the one everyone starts with: a colour is only stored once someone picks one, so picks stay.
const ACCENTS = [['blue', 'Synapse blue', '#1d6fd8', '#6fb1ff'], ['olive', 'Olive', '#5b6f00', '#b2c248'], ['navy', 'Navy', '#3d4f8c', '#8ea2e0'], ['clay', 'Clay', '#a4502e', '#e0896a'],
  ['slate', 'Slate', '#3f5566', '#9db3c4'], ['plum', 'Plum', '#7a3f75', '#c99ac4'], ['vision', 'Colour-blind friendly', '#0072b2', '#56b4e9']];
const themeMode = (t) => (['light', 'dark', 'system'].includes(t) ? t : t === 'synapse' ? 'dark' : 'light'); // the old Synapse theme is Dark + Navy
const accentOf = (s) => (ACCENTS.some(([id]) => id === s.accent) ? s.accent : s.theme === 'synapse' ? 'navy' : 'blue');
const prefersDark = matchMedia('(prefers-color-scheme: dark)');
let look = {};
function applyTheme(theme, accent) {
  if (theme !== undefined) look = { theme, accent };
  const mode = themeMode(look.theme);
  document.documentElement.dataset.theme = mode === 'system' ? (prefersDark.matches ? 'dark' : 'light') : mode;
  document.documentElement.dataset.accent = accentOf(look);
}
prefersDark.addEventListener('change', () => applyTheme());
window.addEventListener('DOMContentLoaded', async () => {
  call('settings:get').then((s) => applyTheme(s.theme, s.accent));
  info = await call('app:info');
  rawCall('app:started').catch(() => {});   // this page's script ran: Cue's shell counts the start (src/shell/codeload.js)
  document.body.classList.toggle('win', info.platform === 'win32'); // Windows: its window buttons sit over the top-right corner
  authState = await call('auth:state');
  loadTeamEmails();
  renderAccount();
  renderTeamLive();
  countWaiting();
  renderFolders();
  liveState = await call('call:state');
  if (!routedByMain) go(liveState.mode === 'live' ? { view: 'live' } : { view: 'home' });
  renderStart();
});
