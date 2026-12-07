// Notes / Companies / People / Files tabs, person and company pages, space
// pages, and files on a call. Loaded after app.js and team.js and uses their
// helpers (h, call, go, …).

// ---- company logos (from their website icon) ----
const logoCache = new Map(); // domain -> data URL | null
const logoWaiters = new Map(); // domain -> elements waiting for it
let logoTimer = null;
function companyLogo(domain, name, size = 26) {
  const el = h('span', { class: 'ent-ico', style: `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.45)}px` }, (name || domain || '?')[0].toUpperCase());
  if (!domain) return el;
  const d = String(domain).toLowerCase();
  const fill = (url) => { if (url) { el.classList.add('has-logo'); el.replaceChildren(h('img', { src: url, alt: '', draggable: 'false' })); } };
  if (logoCache.has(d)) { fill(logoCache.get(d)); return el; }
  if (!logoWaiters.has(d)) logoWaiters.set(d, []);
  logoWaiters.get(d).push(fill);
  clearTimeout(logoTimer);
  logoTimer = setTimeout(async () => {
    const want = [...logoWaiters.keys()];
    const waiting = new Map(logoWaiters); logoWaiters.clear();
    const got = await call('logos:get', want);
    for (const dom of want) { logoCache.set(dom, got[dom] || null); for (const f of waiting.get(dom) || []) f(got[dom] || null); }
  }, 30);
  return el;
}

const TABS = [['home', 'Notes', 'notesTab'], ['companies', 'Companies', 'companyTab'], ['people', 'People', 'personTab'], ['files', 'Files', 'filesTab']];

function tabBar(active) {
  return h('div', { class: 'tabs' }, TABS.map(([view, label, icon]) => h('button', { class: `tab ${active === view ? 'on' : ''}`, onclick: (e) => {
    // Show the new tab as chosen right away, even if its page takes a moment to load.
    for (const b of e.currentTarget.parentElement.children) b.classList.toggle('on', b === e.currentTarget);
    go({ view });
  } },
    h('span', { class: 'tab-ico', html: ICON[icon] }), label)));
}

const ago = (ts) => {
  if (!ts) return '';
  const d = Math.floor((Date.now() - new Date(ts).getTime()) / 86400000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : d < 365 ? `${Math.floor(d / 30)} mo ago` : `${Math.floor(d / 365)} yr ago`;
};
const fmtSize = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n > 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
const searchBox = (placeholder, onInput) => h('input', { class: 'input search', type: 'search', placeholder, oninput: (e) => onInput(e.target.value.trim().toLowerCase()) });
const match = (q, ...fields) => !q || fields.some((f) => String(f || '').toLowerCase().includes(q));

// A list of calls, grouped by day; rows can be dragged onto folders.
// Who a call was with: the first outside company (for its logo), and names.
const PERSONAL = /^(gmail|googlemail|yahoo|hotmail|outlook|live|msn|icloud|me|mac|aol|proton|protonmail|comcast|att|verizon|ymail)\./i;
let companyNames = new Map(); // domain -> display name (from the Companies list)
async function loadCompanyNames() {
  if (companyNames.size || !authState.user) return;
  try { companyNames = new Map((await call('companies:list')).map((c) => [c.domain, c.name])); } catch {}
}
// A call with no outside email on it (a phone call, a typed title, an imported note) still
// gets its company, and so its logo: the company is found by name in the call's title or
// its folder ("Harbor Sensors weekly", the "Harbor Sensors" folder), among the companies
// the team has met. Words are compared loosely ("Sensor" matches "Sensors"; Inc/LLC ignored).
const NAME_SKIP = new Set(['inc', 'llc', 'ltd', 'co', 'corp', 'corporation', 'company', 'group', 'the', 'and', 'of', 'llp', 'plc']);
const looseWords = (t) => String(t || '').toLowerCase().replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter((w) => w && !NAME_SKIP.has(w)).map((w) => (w.length > 3 ? w.replace(/s$/, '') : w));
let nameIndex = { size: -1, list: [] };
function companyNameIndex() {
  if (nameIndex.size === companyNames.size) return nameIndex.list;
  const list = [];
  for (const [domain, name] of companyNames) {
    if (!domain || isOurs(`x@${domain}`)) continue;
    const words = looseWords(name);
    const key = words.join(' ');
    const root = String(domain).split('.')[0].toLowerCase();
    if (key.replace(/ /g, '').length >= 4) list.push({ domain, key: ` ${key} ` });
    if (root.length >= 5 && root !== key.replace(/ /g, '')) list.push({ domain, squash: root });
  }
  list.sort((a, b) => (b.key || b.squash).length - (a.key || a.squash).length); // the longest (most specific) name wins
  nameIndex = { size: companyNames.size, list };
  return list;
}
function companyFromText(c) {
  if (!companyNames.size) return null;
  const folder = typeof foldersCache !== 'undefined' && c.folderId ? (foldersCache.find((f) => f.id === c.folderId)?.name || '') : '';
  const words = looseWords(`${c.title || ''} ${folder}`);
  const spaced = ` ${words.join(' ')} `;
  const squashed = words.join('');
  const hit = companyNameIndex().find((e) => (e.key ? spaced.includes(e.key) : squashed.includes(e.squash)));
  return hit ? hit.domain : null;
}

function callWho(c) {
  const outside = (Array.isArray(c.attendees) ? c.attendees : []).filter((a) => a && typeof a.email === 'string' && a.email.includes('@') && !isOurs(a.email));
  // The main outside company: the work domain most of the other side came from (free mail
  // like Gmail and our own domains don't count); without one, the company named in the
  // title or folder. Its favicon becomes the call's icon.
  const counts = new Map();
  for (const a of outside) { const d = a.email.split('@')[1].toLowerCase(); if (d && !PERSONAL.test(d)) counts.set(d, (counts.get(d) || 0) + 1); }
  const domain = [...counts].sort((x, y) => y[1] - x[1])[0]?.[0] || companyFromText(c);
  const company = domain ? (companyNames.get(domain) || domain.split('.')[0].replace(/^./, (x) => x.toUpperCase())) : null;
  const people = outside.map((a) => a.name || a.email.split('@')[0]).filter(Boolean);
  return { domain, company, people };
}
// Really on a call now: your current call, or a teammate's that started in the
// last 6 hours. Your own old "live" calls were cut off by a quit or crash.
function isLiveNow(c) {
  if (c.status !== 'live' && c.status !== 'writing') return false;
  if (c.status === 'writing') return true;
  if (typeof liveState !== 'undefined' && liveState?.mode === 'live' && liveState.callId === c.id) return true;
  return c.mine === false && Date.now() - c.startedAt < 6 * 3600_000;
}

function callAvatar(c, who) {
  if (who.domain) return companyLogo(who.domain, who.company, 30);
  const letter = (who.people[0] || '').trim()[0];
  return h('span', { class: 'ent-ico neutral', style: 'width:30px;height:30px' }, letter ? letter.toUpperCase() : h('span', { html: ICON.calls, style: 'display:inline-grid;width:14px;height:14px' }));
}

// A person shows their company's favicon (from their work email); free mail and our own
// team show their initial.
function personIcon(p, size) {
  const email = String(p.email || '').toLowerCase();
  const domain = String(p.domain || email.split('@')[1] || '').toLowerCase();
  // No favicon: their own initial, not the company's.
  if (domain && !PERSONAL.test(domain) && !isOurs(email || `x@${domain}`)) return companyLogo(domain, p.name || email, size);
  return h('span', { class: `avatar ${size > 30 ? 'big' : ''}` }, (p.name || email || '?')[0].toUpperCase());
}

// A title like "Closing call · 2:08 AM" next to the row's own 2:08 AM: show it once (the stored title is untouched).
function shownTitle(c) {
  const t = c.title || '';
  const tail = ` · ${timeOf(c.startedAt)}`;
  return t.endsWith(tail) && t.length > tail.length ? t.slice(0, -tail.length) : t;
}

function callRows(meetings, { showOwner = true } = {}) {
  const out = [];
  let lastDay = null;
  for (const c of meetings) {
    const day = dayLabel(c.startedAt);
    if (day !== lastDay) { out.push(h('div', { class: 'day-label' }, day)); lastDay = day; }
    const who = callWho(c);
    const sub = [who.company && !c.title?.toLowerCase().includes(who.company.toLowerCase()) ? who.company : null,
      who.people.length ? who.people.slice(0, 2).join(', ') + (who.people.length > 2 ? ` +${who.people.length - 2}` : '') : null,
      showOwner && c.mine === false && c.owner ? c.owner.split(' ')[0] : null].filter(Boolean).join(' · ');
    const liveNow = isLiveNow(c);
    const row = h('button', { class: `call-item ${selectedCalls.has(c.id) ? 'selected' : ''}`, 'data-call': c.id,
      onclick: (e) => onCallClick(e, c.id, () => go(c.status === 'live' && c.mine === false ? { view: 'monitor', id: c.id } : { view: 'call', id: c.id })),
      oncontextmenu: (e) => callContextMenu(e, c) },
      // The icon turns into a select box on hover (or once anything is selected).
      h('span', { class: 'ci-lead' }, callAvatar(c, who),
        h('span', { class: 'ci-check', role: 'checkbox', title: 'Select', 'aria-label': 'Select', html: ICON.check,
          onmousedown: (e) => e.stopPropagation(),
          onclick: (e) => { e.stopPropagation(); e.preventDefault(); toggleSelected(c.id); } })),
      h('span', { class: 'ci-main' },
        h('span', { class: 'ci-title' }, liveNow ? h('i', { class: 'live-dot' }) : null, c.outcome === 'won' || c.outcome === 'lost' ? h('span', { class: `oc-pill ${c.outcome}` }, c.outcome === 'won' ? 'Won' : 'Lost') : null, c.visibility === 'private' ? h('span', { class: 'lock inline', html: ICON.lock }) : null, shownTitle(c) || 'Untitled call'),
        sub ? h('span', { class: 'ci-sub' }, sub) : null),
      h('span', { class: 'ci-time' }, timeOf(c.startedAt)),
      rowActions(c));
    if (authState.user && !isClientUser()) makeDraggable(row, 'call', c.id);
    out.push(row);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Notes tab
// ---------------------------------------------------------------------------

// The 90-second product demo, on Home until it's been watched or hidden.
function demoCard() {
  if (!authState.user) return null;
  let hidden = false;
  try { hidden = localStorage.getItem('cue-demo-hidden') === '1'; } catch {}
  if (hidden) return null;
  const hide = (e) => { e?.stopPropagation(); try { localStorage.setItem('cue-demo-hidden', '1'); } catch {} card.remove(); };
  const card = h('div', { class: 'demo-card', role: 'button', tabindex: '0', onclick: () => playDemo(), onkeydown: (e) => { if (e.key === 'Enter') playDemo(); } },
    h('span', { class: 'demo-thumb' }, h('img', { src: 'assets/demo-poster.jpg', alt: '' }), h('span', { class: 'demo-play' })),
    h('span', { class: 'grow' }, h('b', {}, 'Watch how Cue works'), h('span', {}, 'A minute and a half: the live coach, notes, the Live tab, What wins and more.')),
    h('button', { class: 'link-btn', onclick: hide }, 'Hide'));
  return card;
}

async function playDemo() {
  const url = await call('demo:url');
  if (!url) { alert('Couldn’t load the demo. Check you’re signed in and online.'); return; }
  try { localStorage.setItem('cue-demo-hidden', '1'); } catch {}
  // Plays inside the Cue window: full-screen video goes black in the desktop app.
  const video = h('video', { src: url, controls: true, autoplay: true, playsinline: true, poster: 'assets/demo-poster.jpg', controlsList: 'nofullscreen noremoteplayback nodownload', disablePictureInPicture: true,
    ondblclick: (e) => e.preventDefault() });
  video.addEventListener('fullscreenchange', () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); });
  const close = () => { video.pause(); shade.remove(); removeEventListener('keydown', esc); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  const shade = h('div', { class: 'demo-shade', onclick: (e) => { if (e.target === shade) close(); } },
    h('div', { class: 'demo-player' }, video, h('button', { class: 'demo-close', 'aria-label': 'Close', onclick: close }, '×')));
  document.body.append(shade);
  addEventListener('keydown', esc);
}

// Teammates on a call right now: watch the transcript and checklist live.
async function liveNowSection() {
  if (!authState.user) return null;
  const list = await call('team:live').catch(() => []);
  if (!list?.length) return null;
  return h('div', { class: 'live-now' },
    h('div', { class: 'day-label' }, 'Live now'),
    list.map((c) => h('button', { class: 'cu-row now', onclick: () => go({ view: 'monitor', id: c.id }) },
      h('span', { class: 'cu-time' }, h('i', { class: 'live-dot' }), ` ${fmtDur(Date.now() - c.startedAt)}`),
      h('span', { class: 'grow' }, h('b', {}, c.title || 'Call'), h('span', {}, [c.owner, c.presetName].filter(Boolean).join(' · '))),
      h('span', { class: 'btn primary cu-go' }, 'Watch live'))));
}

// The brief for a prospect meeting (written from Salesforce, the booking form, their website
// and past calls), opened under its row in Coming up. Estimates say so.
const openBriefs = new Set(); // meetings whose brief is open, kept while Home redraws
const BASIS_TIP = { salesforce: 'From Salesforce', booking: 'From the booking form', website: 'From their website', research: 'From a research note', call: 'From a past call', setter: 'From our caller’s phone call with them', estimate: 'Cue’s estimate, not a fact' };
function briefPanel(b, { enter = false } = {}) {
  const x = b.brief || {};
  const shortDay = (on) => (on ? new Date(`${on}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '');
  // A titled part of the brief; nothing is drawn for a part with nothing in it.
  const sec = (k, body, cls = '') => (body ? h('div', { class: `cb-sec ${cls}` }, h('div', { class: 'cb-k' }, k), h('div', { class: 'cb-v' }, body)) : null);
  const lines = (xs, cls = 'cb-list') => ((xs || []).length ? h('ul', { class: cls }, xs.map((l) => h('li', {}, l))) : null);
  // "Booked by Daniel on Cal.com, Dec 4": the same words the card before a call uses.
  const how = [x.booked?.by ? `by ${x.booked.by}` : '', x.booked?.via ? (x.booked.via === 'Cal.com' ? 'on Cal.com' : `by ${x.booked.via.toLowerCase()}`) : ''].filter(Boolean).join(' ');
  const booked = [how, shortDay(x.booked?.on)].filter(Boolean).join(how ? ', ' : '');
  const buyer = [x.buyer?.name, x.buyer?.title].filter(Boolean).join(', ');
  const links = (x.links || []).length ? h('div', { class: 'cb-links' }, x.links.map((l) => h('a', { class: 'chip-btn', href: l.url, target: '_blank', rel: 'noopener noreferrer', title: l.url }, l.k))) : null;

  // Who they are: the company, the person on the call, how the meeting came about.
  const head = h('div', { class: 'cb-head' },
    h('div', { class: 'cb-id' },
      h('div', { class: 'cb-co' }, x.company || b.title || 'Prospect'),
      buyer ? h('div', { class: 'cb-who' }, buyer) : null,
      booked ? h('div', { class: 'cb-meta' }, `Booked ${booked}`) : null),
    links);

  const facts = (x.facts || []).length ? h('div', { class: 'cb-facts' }, x.facts.map((f) => h('div', { class: `cb-fact ${f.basis === 'estimate' ? 'est' : ''}`, title: BASIS_TIP[f.basis] || '' },
    h('span', { class: 'cb-k' }, f.k), h('span', { class: 'cb-v' }, f.v, f.basis === 'estimate' ? h('span', { class: 'cb-est' }, ' est.') : null)))) : null;

  // Our caller's phone call with them (from the dialer): their own words first, checked against
  // the transcript before they were saved, then what was said, who called and how it ended.
  const sc = x.call || {};
  const callMeta = [sc.by ? `${sc.by} called` : '', shortDay(sc.on), sc.minutes ? `${sc.minutes} min` : '', sc.outcome].filter(Boolean).join(' · ');
  const said = (sc.quotes || []).length ? h('div', { class: 'cb-said' }, sc.quotes.map((q) => h('blockquote', { class: 'cb-q', title: 'Their own words on the call' }, `“${q}”`))) : null;
  const heard = lines(sc.lines);
  const onCall = said || heard ? h('div', { class: 'cb-call' },
    h('div', { class: 'cb-call-top' }, h('span', { class: 'cb-k' }, 'On the call'), callMeta ? h('span', { class: 'cb-meta' }, callMeta) : null),
    h('div', { class: 'cb-call-body' }, said, heard)) : null;

  const know = [
    sec('Wants', x.goal),
    sec('Pain', x.pain?.text ? [x.pain.text, x.pain.source ? h('span', { class: 'cb-src' }, ` (${x.pain.source})`) : null] : null),
    sec('Decides', x.decider?.v ? h('span', { title: BASIS_TIP[x.decider.basis] || '' }, x.decider.v) : null),
    sec('Timeline', x.timeline),
    sec('Before', lines(x.history)),
  ].filter(Boolean);
  const plan = [
    sec('Open with', x.opener, 'cb-open'),
    sec('Ask', (x.ask || []).length ? h('ol', { class: 'cb-ask' }, x.ask.map((l) => h('li', {}, l))) : null),
    sec('The math', x.math),
    sec('Watch out', lines(x.watch, 'cb-list cb-watch')),
  ].filter(Boolean);
  const body = know.length || plan.length ? h('div', { class: 'cb-body' },
    know.length ? h('div', { class: 'cb-col' }, h('div', { class: 'cb-col-k' }, 'What we know'), know) : null,
    plan.length ? h('div', { class: 'cb-col cb-plan' }, h('div', { class: 'cb-col-k' }, 'For the call'), plan) : null) : null;

  const from = ['Salesforce', 'the booking form', 'their website', onCall ? 'our caller’s phone call' : '', 'past calls'].filter(Boolean);
  const sources = `From ${from.slice(0, -1).join(', ')} and ${from[from.length - 1]}`;
  return h('div', { class: `cu-brief ${enter ? 'cb-enter' : ''}` }, head, facts, onCall, body,
    h('div', { class: 'cb-foot' }, x.website ? h('span', {}, x.website) : null, h('span', {}, sources), (x.facts || []).some((f) => f.basis === 'estimate') ? h('span', {}, '“est.” is Cue’s estimate, not a fact') : null));
}

// Today's and tomorrow's meetings, with the template Cue would use, then the team's other
// prospect meetings this week (the salesperson's, as the owner sees them). The next prospect
// meeting opens its brief by itself, once: who they are is the first thing to read.
let briefOpenedOnce = false;
async function comingUp() {
  const all = await call('calendar:upcoming');
  const list = [...all.filter((e) => !e.team).slice(0, 6), ...all.filter((e) => e.team)].sort((a, b) => a.start - b.start);
  if (!list.length) return null;
  const next = list.find((e) => e.brief);
  const keyOf = (e) => e.brief?.id || `${e.start}|${e.title}`; // the brief's own id when there is one: it stays the same if the meeting moves
  if (next && !briefOpenedOnce) { briefOpenedOnce = true; openBriefs.add(keyOf(next)); }
  const now = Date.now();
  const people = (e) => (e.attendees || []).filter((a) => !isOurs(a.email)).map((a) => a.name || (a.email || '').split('@')[0]).filter(Boolean);
  const draws = [];
  const root = h('div', { class: 'coming-up' },
    h('div', { class: 'day-label' }, 'Coming up'),
    list.map((e) => {
      const live = !e.team && e.start - 5 * 60_000 <= now && now <= e.end;
      const who = people(e);
      const key = keyOf(e);
      const wrap = h('div', { class: 'cu-item' });
      const draw = (enter = false) => wrap.replaceChildren(
        h('div', { class: `cu-row ${live ? 'now' : ''}` },
          h('span', { class: 'cu-time' }, live ? 'Now' : `${dayLabel(e.start) === 'Today' ? '' : `${dayLabel(e.start)} `}${timeOf(e.start)}`),
          h('span', { class: 'grow' }, h('b', {}, e.title || 'Meeting'), e.brief?.lines?.[0] ? h('span', { class: 'cu-sum' }, e.brief.lines[0]) : who.length ? h('span', {}, who.slice(0, 3).join(', ') + (who.length > 3 ? ` +${who.length - 3}` : '')) : null),
          e.brief ? h('button', { class: `chip-btn cu-bb ${openBriefs.has(key) ? 'on' : ''}`, 'aria-expanded': String(openBriefs.has(key)), title: 'Who they are, who booked it, what they want', onclick: () => { if (openBriefs.has(key)) openBriefs.delete(key); else openBriefs.add(key); draw(openBriefs.has(key)); } }, 'Brief') : null,
          e.presetName ? h('span', { class: 'cu-tpl', title: 'Template Cue will use' }, e.presetName.replace(/^Notes:\s*/, '')) : null,
          e.team ? h('span', { class: 'cu-tpl cu-team', title: 'A teammate’s meeting: it isn’t on your calendar' }, 'Team') : null,
          WEB || e.team ? null : h('button', { class: `btn cu-go ${live ? 'primary' : ''}`, onclick: async () => { await call('call:start', { presetId: e.presetId, calendarEvent: e }); go({ view: 'live' }); } }, 'Start')),
        e.brief && openBriefs.has(key) ? briefPanel(e.brief, { enter: enter === true }) : null);
      draw();
      draws.push(() => draw());
      return wrap;
    }));
  // Home keeps this list to show at once next time: before it is shown again, each row is
  // redrawn so a brief the person closed since is closed (and one they opened is open).
  root.syncBriefs = () => draws.forEach((d) => d());
  return root;
}

// Home's tabs (Notes, Companies, People, Files) open at once with what they showed last
// time, then quietly redraw if anything changed (like Notion). The other tabs' lists are
// fetched in the background while you're on Notes, so even the first switch is instant.
const tabMemo = new Map(); // view -> { data, sig }
function keepSearch(paint) {
  const box = $view.querySelector('.tab-tools .search');
  const q = box ? box.value : '';
  const focused = !!box && document.activeElement === box;
  const pos = box ? box.selectionStart : 0;
  paint();
  if (!q && !focused) return;
  const next = $view.querySelector('.tab-tools .search');
  if (!next) return;
  next.value = q;
  if (q) next.dispatchEvent(new Event('input', { bubbles: true }));
  if (focused) { next.focus(); try { next.setSelectionRange(pos, pos); } catch {} }
}
async function instantTab(view, load, paint, sign = (d) => JSON.stringify(d)) {
  const fresh = pageTicket();
  const memo = tabMemo.get(view);
  // Only when arriving from another page: a refresh of the page on screen just redraws if changed.
  if (memo && pageEnter) paint(memo.data);
  let data;
  try { data = await load(); } catch { data = null; }
  if (!fresh()) return;
  if (data == null) { if (!memo) paint(null); return; }
  const sig = sign(data);
  tabMemo.set(view, { data, sig });
  if (memo && memo.sig === sig && $view.dataset.view === view) return; // what's on screen is already current
  keepSearch(() => paint(data));
}
const TAB_LOAD = {
  companies: async () => (await call('companies:list')).sort((a, b) => new Date(b.last_met) - new Date(a.last_met)),
  people: async () => (await call('people:list')).sort((a, b) => new Date(b.last_met) - new Date(a.last_met)),
  files: () => call('files:list'),
};
let warming = false;
function warmTabs() {
  if (warming || !authState.user || isClientUser()) return;
  warming = true;
  Promise.all(Object.entries(TAB_LOAD).filter(([v]) => !tabMemo.has(v)).map(([v, load]) => load().then((d) => {
    if (d && !tabMemo.has(v)) tabMemo.set(v, { data: d, sig: JSON.stringify(d) });
  }).catch(() => {}))).finally(() => { warming = false; });
}

async function renderNotesTab() {
  const client = isClientUser();
  const load = async () => {
    const [all, , nudge, soon, liveNow, crmQueue] = await Promise.all([call('calls:list'), loadCompanyNames(),
      client || WEB ? null : calendarNudge(), client ? null : comingUp(), client ? null : liveNowSection(),
      client ? null : crmQueueSection().catch(() => null)]); // the admin's Mac: calls teammates asked to send to Salesforce (crm.js)
    return { all, nudge, soon, liveNow, crmQueue };
  };
  const sign = (d) => JSON.stringify(d.all) + [d.nudge, d.soon, d.liveNow, d.crmQueue].map((n) => n?.outerHTML || '').join('|');
  await instantTab('home', load, (d) => {
    if (!d) d = { all: [] };
    const all = d.all || [];
    const list = h('div', { class: 'folder-list' });
    let searchSeq = 0;
    // Snippets come back with <b>…</b> around matches; everything else is escaped.
    const snippetEl = (sn) => h('span', { class: 'snippet', html: esc(String(sn).replace(/[#*_`>]+/g, '').replace(/\s*\n\s*-?\s*/g, ' · ').replace(/^ · /, '')).replace(/&lt;b&gt;/g, '<mark>').replace(/&lt;\/b&gt;/g, '</mark>') });
    const draw = (q) => {
      const byTitle = all.filter((c) => match(q, c.title, c.owner, c.presetName));
      list.replaceChildren(...(byTitle.length ? callRows(byTitle) : [h('div', { class: 'placeholder' }, q ? 'Searching notes and transcripts…' : 'No calls yet.')]));
      if (!q || q.length < 3 || !authState.user) { if (q && !byTitle.length) list.replaceChildren(h('div', { class: 'placeholder' }, 'No calls match.')); return; }
      const seq = ++searchSeq;
      setTimeout(async () => {
        if (seq !== searchSeq) return;
        const hits = (await call('calls:search', q)).filter((m) => !byTitle.some((c) => c.id === m.id));
        if (seq !== searchSeq) return;
        const rows = byTitle.length ? callRows(byTitle) : [];
        if (hits.length) {
          rows.push(h('div', { class: 'group', style: 'padding-left:0' }, `Mentioned in ${hits.length} call${hits.length === 1 ? '' : 's'}`));
          for (const m of hits) rows.push(h('button', { class: 'folder-call', onclick: () => go({ view: 'call', id: m.id }) },
            h('span', { class: 'grow' }, h('b', {}, m.title || 'Untitled call'),
              h('span', {}, [m.owner, `${dayLabel(m.startedAt)} ${timeOf(m.startedAt)}`].filter(Boolean).join(' · ')),
              m.snippet ? snippetEl(m.snippet) : null)));
        }
        list.replaceChildren(...(rows.length ? rows : [h('div', { class: 'placeholder' }, 'No calls match.')]));
      }, 250);
    };
    draw('');
    d.soon?.syncBriefs?.();
    $view.replaceChildren(client ? h('h1', { class: 'page' }, 'Your calls') : tabBar('home'), client ? null : demoCard(), d.liveNow || null, d.crmQueue || null, d.nudge || null, d.soon || null,
      h('div', { class: 'row tab-tools' }, searchBox('Search titles, people, notes and transcripts', draw)),
      list);
  }, sign);
  setTimeout(warmTabs, 300); // the other tabs' lists, so switching to them is instant
}

// ---------------------------------------------------------------------------
// Companies
// ---------------------------------------------------------------------------

async function renderCompanies() {
  if (!authState.user) { pageTicket(); return $view.replaceChildren(tabBar('companies'), h('div', { class: 'placeholder' }, 'Sign in to see companies.')); }
  return instantTab('companies', TAB_LOAD.companies, (all) => {
    all = all || [];
    const body = h('tbody');
    const draw = (q) => body.replaceChildren(...all.filter((c) => match(q, c.name, c.domain)).map((c) => h('tr', { onclick: () => go({ view: 'company', id: c.domain }) },
      h('td', {}, h('div', { class: 'ent' }, companyLogo(c.domain, c.name), h('span', {}, h('b', {}, c.name), h('small', {}, c.domain)))),
      h('td', { class: 'num' }, c.people), h('td', { class: 'num' }, c.meetings), h('td', { class: 'dim' }, ago(c.last_met)))));
    draw('');
    const tidy = h('button', { class: 'link-btn', onclick: async () => {
      tidy.textContent = 'Naming…'; tidy.disabled = true;
      const r = await call('companies:aiNames');
      if (!r.ok) alert(r.error);
      renderCompanies();
    } }, h('span', { html: ICON.pen, style: 'display:inline-grid;width:13px;height:13px;vertical-align:-2px;margin-right:4px' }), 'Tidy names with AI');
    $view.replaceChildren(tabBar('companies'),
      h('div', { class: 'row tab-tools' }, searchBox('Search companies', draw), h('span', { class: 'saved' }, `${all.length} companies`), tidy),
      h('table', { class: 'ent-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Company'), h('th', { class: 'num' }, 'People'), h('th', { class: 'num' }, 'Meetings'), h('th', {}, 'Last met'))), body));
  });
}

async function renderCompany(domain) {
  const fresh = pageTicket();
  $view.replaceChildren(h('div', { class: 'placeholder' }, h('span', { class: 'spin' }), 'Loading…'));
  const c = await call('companies:get', domain);
  if (!fresh()) return;
  if (!c) return go({ view: 'companies' });
  const saveName = debounce((v) => call('companies:update', { domain, patch: { name: v } }), 500);
  const saveNotes = debounce((v) => call('companies:update', { domain, patch: { notes: v } }), 500);
  $view.replaceChildren(
    h('button', { class: 'link-btn back', onclick: () => go({ view: 'companies' }) }, '‹ Companies'),
    h('div', { class: 'folder-head' }, companyLogo(c.domain, c.name, 44),
      h('input', { class: 'title-input', value: c.name || '', placeholder: 'Company name', oninput: (e) => saveName(e.target.value) })),
    h('div', { class: 'meta', style: 'margin:-10px 0 18px' }, h('span', {}, c.domain), h('span', {}, `${c.meetings || 0} meetings`), c.last_met ? h('span', {}, `last met ${ago(c.last_met)}`) : null),
    briefSection('company', domain, c.aiSummary, c.aiSummaryAt),
    h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', {}, 'People')),
      h('div', { class: 'people-chips' }, (c.people || []).map((p) => h('button', { class: 'person-chip', onclick: () => go({ view: 'person', id: p.email }) },
        h('span', { class: 'avatar' }, (p.name || p.email)[0].toUpperCase()), h('span', {}, h('b', {}, p.name), h('small', {}, `${p.meetings} meeting${p.meetings === 1 ? '' : 's'}`)))))),
    h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', {}, 'Team notes')),
      h('textarea', { class: 'notes', placeholder: 'Anything the team should know about them.', value: c.notes || '', oninput: (e) => saveNotes(e.target.value) })),
    h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', {}, 'Meetings')), h('div', { class: 'folder-list' }, callRows(c.meetings || []))));
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

async function renderPeople() {
  if (!authState.user) { pageTicket(); return $view.replaceChildren(tabBar('people'), h('div', { class: 'placeholder' }, 'Sign in to see people.')); }
  return instantTab('people', TAB_LOAD.people, (all) => {
    all = all || [];
    const body = h('tbody');
    const draw = (q) => body.replaceChildren(...all.filter((p) => match(q, p.name, p.email, p.company)).map((p) => h('tr', { onclick: () => go({ view: 'person', id: p.email }) },
      h('td', {}, h('div', { class: 'ent' }, personIcon(p, 26), h('span', {}, h('b', {}, p.name), p.title ? h('small', {}, p.title) : null))),
      h('td', {}, p.company ? h('span', { class: 'co-cell', onclick: (e) => { e.stopPropagation(); go({ view: 'company', id: p.domain }); } }, h('span', { class: 'link-like' }, p.company)) : h('span', { class: 'dim' }, '—')),
      h('td', { class: 'dim' }, p.email), h('td', { class: 'num' }, p.meetings), h('td', { class: 'dim' }, ago(p.last_met)))));
    draw('');
    $view.replaceChildren(tabBar('people'),
      h('div', { class: 'row tab-tools' }, searchBox('Search people, emails or companies', draw), h('span', { class: 'saved' }, `${all.length} people`)),
      h('table', { class: 'ent-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Person'), h('th', {}, 'Company'), h('th', {}, 'Email'), h('th', { class: 'num' }, 'Meetings'), h('th', {}, 'Last met'))), body));
  });
}

async function renderPerson(email) {
  const fresh = pageTicket();
  $view.replaceChildren(h('div', { class: 'placeholder' }, h('span', { class: 'spin' }), 'Loading…'));
  const p = await call('people:get', email);
  if (!fresh()) return;
  if (!p) return go({ view: 'people' });
  const save = (patch) => call('people:update', { email, patch });
  const saveName = debounce((v) => save({ name: v }), 500);
  const saveTitle = debounce((v) => save({ title: v }), 500);
  const saveNotes = debounce((v) => save({ notes: v }), 500);
  $view.replaceChildren(
    h('button', { class: 'link-btn back', onclick: () => go({ view: 'people' }) }, '‹ People'),
    h('div', { class: 'folder-head' }, personIcon({ ...p, email }, 44),
      h('input', { class: 'title-input', value: p.name || '', placeholder: 'Name', oninput: (e) => saveName(e.target.value) })),
    h('div', { class: 'meta', style: 'margin:-10px 0 18px' },
      h('input', { class: 'inline-input', value: p.title || '', placeholder: 'Add a title (e.g. Owner)', oninput: (e) => saveTitle(e.target.value) }),
      p.company ? h('button', { class: 'chip co-chip', onclick: () => go({ view: 'company', id: p.domain }) }, companyLogo(p.domain, p.company, 14), p.company) : null,
      h('span', {}, email), h('span', {}, `${p.meetings || 0} meetings`), p.last_met ? h('span', {}, `last met ${ago(p.last_met)}`) : null),
    briefSection('person', email, p.aiSummary, p.aiSummaryAt),
    h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', {}, 'Team notes')),
      h('textarea', { class: 'notes', placeholder: 'Anything to remember for the next call.', value: p.notes || '', oninput: (e) => saveNotes(e.target.value) })),
    h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', {}, 'Meetings')), h('div', { class: 'folder-list' }, callRows(p.meetings || []))));
}

// "What we know" written by Claude from their meetings.
function briefSection(kind, id, text, at) {
  const body = h('div', { class: 'md brief' }, text ? h('div', { html: renderMd(text) }) : h('div', { class: 'placeholder' }, 'No brief yet. Claude can write one from the notes of their meetings.'));
  const btn = h('button', { class: 'link-btn', onclick: async () => {
    btn.textContent = 'Writing…'; btn.disabled = true;
    const r = await call('entity:summarize', { kind, id });
    btn.disabled = false; btn.textContent = 'Refresh';
    if (!r.ok) { alert(r.error); return; }
    body.replaceChildren(h('div', { html: renderMd(r.text) }));
    stamp.textContent = 'updated just now';
  } }, h('span', { html: ICON.pen, style: 'display:inline-grid;width:13px;height:13px;vertical-align:-2px;margin-right:4px' }), text ? 'Refresh' : 'Write brief');
  const stamp = h('span', { class: 'saved' }, at ? `updated ${ago(at)}` : '');
  return h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', {}, 'What we know'), stamp, btn), body);
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

function fileRows(files, { showCall = true, onChange } = {}) {
  return files.map((f) => h('div', { class: 'file-row' },
    h('span', { class: 'file-ico', html: ICON.filesTab }),
    h('button', { class: 'grow file-name', onclick: async () => { const r = await call('files:open', f.id); if (!r.ok) alert(r.error); } }, h('b', {}, f.name),
      h('span', {}, [showCall && f.meetingTitle ? f.meetingTitle : null, f.uploader, fmtSize(f.size), ago(f.createdAt)].filter(Boolean).join(' · '))),
    h('button', { class: 'link-btn danger', onclick: async () => { if (!confirm(`Delete ${f.name}?`)) return; const r = await call('files:delete', f.id); if (!r.ok) alert(r.error); onChange && onChange(); } }, 'Delete')));
}

async function renderFiles() {
  if (!authState.user) { pageTicket(); return $view.replaceChildren(tabBar('files'), h('div', { class: 'placeholder' }, 'Sign in to see files.')); }
  return instantTab('files', TAB_LOAD.files, (all) => {
    all = all || [];
    const list = h('div', { class: 'file-list' });
    const draw = (q) => {
      const shown = all.filter((f) => match(q, f.name, f.meetingTitle, f.uploader));
      list.replaceChildren(...(shown.length ? fileRows(shown, { onChange: renderFiles }) : [h('div', { class: 'placeholder' }, all.length ? 'No files match.' : 'No files yet. Attach files to a call (open the call, then "Attach files" or drop them on it).')]));
    };
    draw('');
    $view.replaceChildren(tabBar('files'), h('div', { class: 'row tab-tools' }, searchBox('Search files', draw), h('span', { class: 'saved' }, `${all.length} files`)), list);
  });
}

// Files section on a call page (attach button + drop anywhere on the page).
function callFilesSection(c) {
  if (!authState.user) return null;
  const list = h('div', { class: 'file-list' });
  const load = async () => {
    const files = await call('files:list', c.id);
    list.replaceChildren(...(files.length ? fileRows(files, { showCall: false, onChange: load }) : [h('div', { class: 'placeholder', style: 'font-size:13px' }, 'Drop files here or attach them: decks, contracts, screenshots (up to 50 MB each).')]));
  };
  load();
  const attach = h('button', { class: 'link-btn', onclick: async () => {
    attach.textContent = 'Uploading…';
    const r = await call('files:attach', c.id);
    attach.textContent = 'Attach files';
    if (!r.ok) alert(r.error); load();
  } }, 'Attach files');
  const sec = h('div', { class: 'section files-drop' }, h('div', { class: 'section-head' }, h('h2', {}, 'Files'), attach), list);
  sec.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); sec.classList.add('drop'); } });
  sec.addEventListener('dragleave', () => sec.classList.remove('drop'));
  sec.addEventListener('drop', async (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault(); sec.classList.remove('drop');
    const paths = [...e.dataTransfer.files].map((f) => window.cue.pathForFile(f)).filter(Boolean);
    attach.textContent = 'Uploading…';
    const r = await call('files:drop', { meetingId: c.id, paths });
    attach.textContent = 'Attach files';
    if (!r.ok) alert(r.error); load();
  });
  return sec;
}

// ---------------------------------------------------------------------------
// Spaces
// ---------------------------------------------------------------------------

async function renderSpace(id) {
  const fresh = pageTicket();
  if (!spacesCache.length && id !== 'mine' && id !== 'team' && id !== 'clients') spacesCache = await call('spaces:list');
  if (!fresh()) return;
  const sp = id === 'mine' ? { id, name: 'My notes' } : id === 'team' ? { id, name: 'Team' } : id === 'clients' ? { id, name: 'Clients' } : spacesCache.find((x) => x.id === id);
  if (!sp) return go({ view: 'home' });
  const folders = typeof topFolders === 'function' ? topFolders(id) : [];
  const meetings = id === 'mine' || id === 'team' || id === 'clients' ? await call('spaces:meetings', id) : [];
  const sub = id === 'mine' ? 'Only you can see these: calls you recorded and your private folders.' : id === 'team' ? 'Shared with the whole team.' : id === 'clients' ? 'Calls recorded by people at your clients with Cue for clients. Each client only sees their own.' : 'A shared space for its own folders.';
  if (!fresh()) return;
  $view.replaceChildren(
    h('div', { class: 'folder-head' },
      h('span', { class: 'big-icon' }, id === 'mine' ? h('span', { class: 'lock-ico big', html: ICON.lock }) : id === 'team' ? h('img', { src: 'assets/logo.svg', style: 'width:30px;height:30px;border-radius:8px' }) : (cueIcon(id === 'clients' ? 'handshake' : sp.icon, 30) || h('span', { class: 'space-letter big' }, sp.name[0].toUpperCase()))),
      h('h1', { class: 'page', style: 'margin:0' }, sp.name)),
    h('p', { class: 'sub', style: 'margin-top:-8px' }, sub),
    folders.length ? h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', {}, 'Folders')),
      h('div', { class: 'folder-cards' }, folders.map((f) => h('button', { class: 'folder-card', onclick: () => go({ view: 'folder', id: f.id }) }, folderIcon(f, 18), h('span', { class: 'grow' }, f.name), f.count ? h('span', { class: 'n' }, f.count) : null)))) : null,
    id === 'mine' || id === 'team' ? h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', {}, 'Calls')),
      meetings.length ? h('div', { class: 'folder-list' }, callRows(meetings, { showOwner: id === 'team' })) : h('div', { class: 'placeholder' }, 'Nothing here yet.')) : null,
    !folders.length && id !== 'mine' && id !== 'team' ? h('div', { class: 'placeholder' }, 'No folders yet. Use ⋯ → New folder next to this space in the sidebar, or drag folders onto it.') : null);
}
