// Notes / Companies / People / Files tabs, person and company pages, space
// pages, and files on a call. Loaded after app.js and team.js and uses their
// helpers (h, call, go, …).

// ---- company logos (from their website icon) ----
const logoCache = new Map(); // domain -> data URL | null
const logoWaiters = new Map(); // domain -> elements waiting for it
let logoTimer = null;
function companyLogo(domain, name, size = 24) {
  const el = h('span', { class: 'ent-ico', style: `width:${size}px;height:${size}px` }, (name || domain || '?')[0].toUpperCase());
  if (size < 24) el.innerHTML = ICON.companyTab; // its letter would be under 12px, and the name is right beside it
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

// Home's name, at its right the open tab's search field and buttons, and its tabs.
function tabBar(active, ...right) {
  const head = pageHead(isClientUser() ? 'Your calls' : 'Home', ...right);
  head.lastChild.classList.add('tab-tools');
  return isClientUser() ? [head] : [head, h('div', { class: 'tabs' }, TABS.map(([view, label, icon]) => h('button', { class: `tab ${active === view ? 'on' : ''}`, onclick: (e) => {
    // Show the new tab as chosen right away, even if its page takes a moment to load.
    for (const b of e.currentTarget.parentElement.children) b.classList.toggle('on', b === e.currentTarget);
    go({ view });
  } },
    h('span', { class: 'tab-ico', html: ICON[icon] }), label)))];
}

const fmtSize = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n > 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
// A search field with its magnifier. words: what it searches, on hover and for screen readers; attrs: the field's own.
const searchField = (words, attrs) => h('label', { class: 'find' }, ico('search'),
  h('input', { placeholder: 'Search', title: words, 'aria-label': words, ...attrs, type: 'search', class: `input search ${attrs.class || ''}` }));
const searchBox = (words, onInput) => searchField(words, { oninput: (e) => onInput(e.target.value.trim().toLowerCase()) });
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
  return (c.mine === false || WEB) && Date.now() - c.startedAt < 6 * 3600_000;
}

// A call going on somewhere else is watched, not edited: what is typed on its page would be written over when it ends.
// (On the web your own call is somewhere else too. One that has said live for 6 hours was cut off.)
const watchable = (c) => c.status === 'live' && (c.mine === false || (WEB && Date.now() - c.startedAt < 6 * 3600_000));

function callAvatar(c, who) {
  if (who.domain) return companyLogo(who.domain, who.company, 32);
  if (who.people.length) return avatar(who.people[0], true);
  return h('span', { class: 'ent-ico', style: 'width:32px;height:32px' }, h('span', { html: ICON.calls, style: 'display:inline-grid;width:16px;height:16px' }));
}

// A title like "Closing call · 2:08 AM" next to the row's own 2:08 AM: show it once (the stored title is untouched).
function shownTitle(c) {
  const t = c.title || '';
  const tail = ` · ${timeOf(c.startedAt)}`;
  return t.endsWith(tail) && t.length > tail.length ? t.slice(0, -tail.length) : t;
}

const howMany = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// plain: the meetings of one company or person: one line each, the day where the time is.
function callRows(meetings, { showOwner = true, plain = false } = {}) {
  const out = [];
  let lastDay = null;
  for (const c of meetings) {
    const day = dayLabel(c.startedAt);
    if (day !== lastDay && !plain) { out.push(h('div', { class: 'day-label' }, day)); lastDay = day; }
    const who = callWho(c);
    const sub = [who.company && !c.title?.toLowerCase().includes(who.company.toLowerCase()) ? who.company : null,
      who.people.length ? who.people.slice(0, 2).join(', ') + (who.people.length > 2 ? ` +${who.people.length - 2}` : '') : null,
      c.recordedBy || (showOwner && c.mine === false && c.owner ? c.owner.split(' ')[0] : null)].filter(Boolean).join(' · ');
    const liveNow = isLiveNow(c);
    const row = h('button', { class: `call-item ${plain ? 'plain' : ''} ${selectedCalls.has(c.id) ? 'selected' : ''}`, 'data-call': c.id,
      onclick: (e) => onCallClick(e, c.id, () => go(watchable(c) ? { view: 'monitor', id: c.id } : { view: 'call', id: c.id })),
      oncontextmenu: (e) => callContextMenu(e, c) },
      // The icon turns into a select box on hover (or once anything is selected).
      h('span', { class: 'ci-lead' }, plain ? ico('calls') : callAvatar(c, who),
        h('span', { class: 'ci-check', role: 'checkbox', 'aria-checked': String(selectedCalls.has(c.id)), title: 'Select', 'aria-label': 'Select', html: ICON.check,
          onmousedown: (e) => e.stopPropagation(),
          onclick: (e) => { e.stopPropagation(); e.preventDefault(); toggleSelected(c.id); } })),
      h('span', { class: 'ci-main' },
        h('span', { class: 'ci-title' }, liveNow ? h('i', { class: 'live-dot' }) : null, h('span', { class: 'ci-name' }, shownTitle(c) || 'Untitled call'),
          c.visibility === 'private' ? h('span', { class: 'lock', title: 'Only you can see this call', html: ICON.lock }) : null,
          c.outcome === 'won' || c.outcome === 'lost' ? h('span', { class: `oc-pill ${c.outcome}` }, c.outcome === 'won' ? 'Won' : 'Lost') : null),
        sub ? h('span', { class: 'ci-sub' }, sub) : null),
      h('span', { class: 'ci-time' }, plain ? agoText(c.startedAt, '') : timeOf(c.startedAt)),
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
  if (!authState.user || !coached()) return null; // the video shows the coach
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
  if (!url) { flashError('Couldn’t load the demo. Check you’re signed in and online.'); return; }
  try { localStorage.setItem('cue-demo-hidden', '1'); } catch {}
  // Plays inside the Cue window: full-screen video goes black in the desktop app.
  const video = h('video', { src: url, controls: true, autoplay: !document.hidden, playsinline: true, poster: 'assets/demo-poster.jpg', controlsList: 'nofullscreen noremoteplayback nodownload', disablePictureInPicture: true,
    ondblclick: (e) => e.preventDefault() });
  video.addEventListener('fullscreenchange', () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); });
  // Closing Cue's window only hides it: the demo must not keep playing to nobody.
  const hushed = () => { if (document.hidden) video.pause(); };
  const close = () => { video.pause(); shade.remove(); removeEventListener('keydown', esc); document.removeEventListener('visibilitychange', hushed); };
  document.addEventListener('visibilitychange', hushed);
  const esc = (e) => { if (e.key === 'Escape') close(); };
  const shade = h('div', { class: 'demo-shade', onclick: (e) => { if (e.target === shade) close(); } },
    h('div', { class: 'demo-player' }, video, h('button', { class: 'demo-close', 'aria-label': 'Close', html: ICON.x, onclick: close })));
  document.body.append(shade);
  addEventListener('keydown', esc);
}

// Teammates on a call right now: watch the transcript and checklist live.
async function liveNowSection() {
  if (!authState.user) return null;
  const list = await call('team:live').catch(() => []);
  if (!list?.length) return null;
  return h('div', { class: 'live-now' },
    h('h2', { class: 'day-label' }, 'Live now'),
    h('div', { class: 'folder-list' }, list.map(liveRow))); // the same rows as on the Live page (team.js)
}

// The brief for a prospect meeting (written from Salesforce, the booking form, their website
// and past calls), opened under its row in Coming up. A short note in reading order: the
// company, the people, the numbers, what has happened so far, the plan for the call, then the
// deck made for them. Each part is a paragraph that runs the width of the row, its name in
// the column the meeting's time sits in. The parts come ready from src/shared/briefs.js.
const openBriefs = new Set(); // meetings whose brief is open, kept while Home redraws
const BRIEF_CLOSE_MS = 280;   // a little longer than the close in app.css (.cu-brief)
const LINKEDIN = /^https:\/\/([a-z0-9-]+\.)?linkedin\.com\//i;
const LINKEDIN_MARK = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>';
function briefPanel(b, { when = '' } = {}) {
  const p = b.parts || { parts: [], links: [] };
  // A link to LinkedIn says so: LinkedIn's mark in front, and a quiet blue (.cb-li in app.css).
  const link = (label, url, cls = '') => {
    const li = LINKEDIN.test(url);
    return h('a', { class: `cb-link ${li ? 'cb-li ' : ''}${cls}`.trim(), href: url, target: '_blank', rel: 'noopener noreferrer', title: url },
      li ? h('span', { class: 'cb-mark', 'aria-hidden': 'true', html: LINKEDIN_MARK }) : null, label);
  };
  // One sentence: its label in the quiet color, the words, a quiet aside, the full stop. A
  // person's sentence ends with their LinkedIn link (a search when no profile is on file).
  const say = (x) => (x.who
    ? [x.who.line, x.who.url ? [' ', link(/\/search\//.test(x.who.url) ? 'Find on LinkedIn' : 'LinkedIn', x.who.url)] : []]
    : [x.k ? h('span', { class: 'cb-k' }, `${x.k} `) : null, x.v, x.tail ? h('span', { class: 'cb-note' }, x.tail) : null, x.end]);
  const para = (xs) => h('p', { class: 'cb-p' }, xs.map((x, i) => [i ? ' ' : null, say(x)]).flat(3));
  const part = (x) => h('section', { class: 'cb-part', 'data-part': x.id }, h('h3', { class: 'cb-title' }, x.title), h('div', { class: 'cb-text' }, x.paras.map(para)));

  const copy = h('button', { class: 'link-btn cb-copy', title: 'Copy this brief as text, to paste into a message', onclick: async () => {
    const [first, ...rest] = String(b.text || '').split('\n');
    copy.textContent = (await copyText([when ? `${first}, ${when}` : first, ...rest].join('\n'))) ? 'Copied' : 'Copy failed';
    setTimeout(() => { copy.textContent = 'Copy to send'; }, 1500);
  } }, 'Copy to send');
  const caption = [p.buyer, p.booked].filter(Boolean).join(' · ');
  const from = ['Salesforce', 'the booking form', 'their website', p.hasCall ? 'our caller’s phone call' : '', 'past calls'].filter(Boolean);
  const sources = `From ${from.slice(0, -1).join(', ')} and ${from[from.length - 1]}.${p.estimates ? ' “est.” is Cue’s estimate, not a fact.' : ''}`;
  return h('div', { class: 'cu-brief' }, h('div', { class: 'cb-clip' }, h('div', { class: 'cb-note-body' },
    h('div', { class: 'cb-top' }, h('span', { class: 'cb-meta' }, caption), b.text ? copy : null),
    p.parts.map(part),
    h('div', { class: 'cb-end' },
      p.deck ? h('p', { class: 'cb-deck' }, 'I made a deck for them. Look it over before the call. ', link('Open the deck', p.deck, 'cb-go')) : null,
      h('div', { class: 'cb-foot' },
        (p.links || []).length ? h('span', { class: 'cb-links' }, p.links.map((l) => link(l.k, l.url))) : null,
        h('span', { class: 'cb-meta cb-src' }, sources))))));
}

// Today's and tomorrow's meetings, with the template Cue would use, then the team's other
// prospect meetings this week (the salesperson's, as the owner sees them). The next prospect
// meeting opens its brief by itself, once: who they are is the first thing to read.
let briefOpenedOnce = false;
const openNotes = new Set();    // the coming meetings whose Notes box is open, and what is typed in them: Home is drawn again under it
const typedNotes = new Map();
async function comingUp() {
  const [all, cal] = await Promise.all([call('calendar:upcoming'), call('calendar:status').catch(() => null)]);
  const list = [...all.filter((e) => !e.team).slice(0, 6), ...all.filter((e) => e.team)].sort((a, b) => a.start - b.start);
  const old = staleCalendar(cal); // said even with no meetings to list: that is when one is most likely missing
  if (!list.length) return old && h('div', { class: 'coming-up' }, h('div', { class: 'day-label' }, 'Coming up'), old);
  const next = list.find((e) => e.brief);
  const keyOf = (e) => e.brief?.id || `${e.start}|${e.title}`; // the brief's own id when there is one: it stays the same if the meeting moves
  if (next && !briefOpenedOnce) { briefOpenedOnce = true; openBriefs.add(keyOf(next)); }
  const now = Date.now();
  const people = (e) => (e.attendees || []).filter((a) => !isOurs(a.email)).map((a) => a.name || (a.email || '').split('@')[0]).filter(Boolean);
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const draws = [];
  const keepNote = debounce((e) => call('prepnote:save', { event: { title: e.title, start: e.start, id: e.id }, text: noteOf(e) }), 400);
  const noteKey = (e) => `${keyOf(e)}|${new Date(e.start).toDateString()}`; // (moved to another day: it has the note main gives it)
  const noteOf = (e) => typedNotes.get(noteKey(e)) ?? (e.prepNote || '');
  const root = h('div', { class: `coming-up ${list.every((e) => e.team && !e.own) ? 'all-team' : ''}` },
    h('h2', { class: 'day-label' }, 'Coming up'), old,
    list.map((e, i) => {
      const live = !e.team && e.start - 5 * 60_000 <= now && now <= e.end;
      // Meetings on one day sit together: a new day starts after a gap, and the day is said
      // once, on its first meeting.
      const sameDay = i > 0 && new Date(list[i - 1].start).toDateString() === new Date(e.start).toDateString();
      const who = people(e);
      const key = keyOf(e);
      const when = `${new Date(e.start).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}, ${timeOf(e.start)}`;
      const wrap = h('div', { class: `cu-item ${i > 0 && !sameDay ? 'cu-newday' : ''}` });
      let panel = null; let closing = 0;
      // The brief opens and closes in place: its height and its text ease together, and a
      // second click while it is still closing just opens it again.
      const show = (open, moving) => {
        clearTimeout(closing);
        if (open) {
          if (!panel || !panel.isConnected) {
            panel = briefPanel(e.brief, { when });
            wrap.append(panel);
            if (moving) void panel.offsetHeight; // so the height eases from closed
          }
          panel.inert = false;
          panel.classList.add('open');
        } else if (panel) {
          const old = panel;
          old.inert = true;
          old.classList.remove('open');
          const drop = () => { if (!old.classList.contains('open')) { old.remove(); if (panel === old) panel = null; } };
          if (moving) closing = setTimeout(drop, BRIEF_CLOSE_MS); else drop();
        }
      };
      const toggle = (ev) => {
        const open = !openBriefs.has(key);
        if (open) openBriefs.add(key); else openBriefs.delete(key);
        ev.currentTarget.classList.toggle('on', open);
        ev.currentTarget.setAttribute('aria-expanded', String(open));
        show(open, !still());
      };
      const draw = () => {
        clearTimeout(closing); panel = null;
        const noting = openNotes.has(key);
        // A prospect meeting is named for the company: the booking tool's own title ("Intro
        // Call with Synapse Mfg between …") is the same on every row, so it moves to the
        // row's tooltip. Under it: who we are meeting, then the company's size.
        const co = e.brief?.company || '';
        const l0 = e.brief?.lines?.[0] || '';
        // When every size on the line is Cue's estimate, it says so once, at the end.
        const sizes = (co && l0.startsWith(co) ? l0.slice(co.length).replace(/^\s*·\s*/, '') : l0).split(' · ').filter(Boolean);
        const size = sizes.length > 1 && sizes.every((x) => / \(est\.\)$/.test(x)) ? `${sizes.map((x) => x.replace(/ \(est\.\)$/, '')).join(' · ')} (est.)` : sizes.join(' · ');
        const name = co || e.title || 'Meeting';
        const sub = e.brief ? [e.brief.parts?.buyer, size].filter(Boolean).join(' · ') : who.length ? who.slice(0, 3).join(', ') + (who.length > 3 ? ` +${who.length - 3}` : '') : '';
        wrap.replaceChildren(
          h('div', { class: `cu-row ${live ? 'now' : ''} ${e.brief ? 'has-brief' : ''}`, title: co ? e.title : null,
            // The whole row opens the brief; its buttons and links keep their own clicks.
            onclick: e.brief ? (ev) => { if (!ev.target.closest('button, a')) wrap.querySelector('.cu-bb')?.click(); } : null },
            h('span', { class: 'cu-time' }, live ? 'Now' : `${sameDay || dayLabel(e.start) === 'Today' ? '' : `${dayLabel(e.start)} `}${timeOf(e.start)}`),
            h('span', { class: 'grow' }, h('b', {}, name), sub ? h('span', { class: e.brief ? 'cu-sum' : '' }, sub) : null),
            e.presetName ? h('span', { class: 'cu-tpl', title: 'Template Cue will use' }, presetLabel(e.presetName)) : null,
            e.team && !e.own ? h('span', { class: 'cu-tpl cu-team', title: e.host ? `On ${e.host}’s calendar, not yours` : 'A teammate’s meeting: it isn’t on your calendar' }, e.host || 'Team') : null,
            WEB || e.team ? null : h('button', { class: `btn cu-go ${noting || noteOf(e) ? 'on' : ''}`, 'aria-expanded': String(noting), title: 'Write notes for this meeting now. They start its notes when the call begins.', onclick: () => { if (noting) openNotes.delete(key); else openNotes.add(key); draw(); wrap.querySelector('.cu-note')?.focus(); } }, 'Notes'),
            WEB || e.team || !live || !e.link ? null : h('button', { class: 'btn cu-go', title: 'Opens the meeting and starts recording', onclick: () => { call('shell:open', e.link); startCall({ presetId: e.presetId, calendarEvent: e }); } }, 'Join'),
            WEB || e.team ? null : h('button', { class: `btn cu-go ${live ? 'primary' : ''}`, onclick: () => startCall({ presetId: e.presetId, calendarEvent: e }) }, 'Start'),
            e.brief ? h('button', { class: `cu-bb ${openBriefs.has(key) ? 'on' : ''}`, 'aria-expanded': String(openBriefs.has(key)), 'aria-label': 'Brief', title: 'Where they’re at, who’s involved, the numbers and the plan for the call', html: ICON.chev, onclick: toggle }) : null));
        if (noting) wrap.append(h('textarea', { class: 'input cu-note', rows: 3, 'data-key': key, value: noteOf(e), 'aria-label': `Notes for ${name}`, placeholder: 'What to ask, what to remember. This starts the notes of the call.', oninput: (ev) => { typedNotes.set(noteKey(e), ev.target.value); keepNote(e); }, onblur: () => keepNote.flush() }));
        if (e.brief && openBriefs.has(key)) show(true, false);
      };
      draw();
      draws.push(draw);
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
  // A note being written on a coming meeting (Home) goes on in the new box.
  const note = document.activeElement?.closest?.('.cu-note'); const at = note && [note.selectionStart, note.selectionEnd];
  paint();
  if (note) { const n = [...$view.querySelectorAll('.cu-note')].find((x) => x.dataset.key === note.dataset.key); if (n && n !== document.activeElement) { n.focus({ preventScroll: true }); n.setSelectionRange(...at); } }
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
  const head = (...tools) => tabBar(view, ...tools);
  if (!memo) showLoading('Loading…', head(view === 'home' ? null : h('span', { class: 'saved' }), searchBox('Search', () => {})), true); // the field is there at once, so nothing moves
  let data;
  try { data = await load(); } catch { data = null; }
  if (!fresh()) return;
  if (data == null) { if (!memo) $view.replaceChildren(...head(), errorState(`${{ home: 'Your calls', companies: 'Companies', people: 'People', files: 'Files' }[view]} didn’t load`, NOT_LOADED, renderView)); return; }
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

// Before the first call.
const noCalls = () => empty(ICON.phone, 'No calls yet', 'Start a call and its notes show up here.', WEB
  ? h('a', { class: 'btn', href: 'https://cue.synapsemfg.com/download', target: '_blank', rel: 'noopener' }, 'Get the desktop app')
  : h('button', { class: 'btn', onclick: (e) => { e.stopPropagation(); menuOpen = true; renderStart().then(() => $start.querySelector('.menu button')?.focus()); } }, 'Start a call'));

async function renderNotesTab() {
  const client = isClientUser();
  const load = async () => {
    const [all, , nudge, soon, liveNow, crmQueue] = await Promise.all([call('calls:list'), loadCompanyNames(),
      client || WEB ? null : calendarNudge(), client ? null : comingUp(), client ? null : liveNowSection(),
      client ? null : crmQueueSection().catch(() => null)]); // the admin's Mac: calls teammates asked to send to Salesforce (crm.js)
    if (!all) return null;
    return { all, nudge, soon, liveNow, crmQueue };
  };
  const sign = (d) => JSON.stringify(d.all) + [d.nudge, d.soon, d.liveNow, d.crmQueue].map((n) => n?.outerHTML || '').join('|');
  await instantTab('home', load, (d) => {
    const { all } = d;
    d.soon?.syncBriefs?.();
    const sections = d.liveNow || d.crmQueue || d.soon;
    const above = h('div', { class: 'home-top' }, client ? null : demoCard(), d.liveNow, d.crmQueue, d.nudge, d.soon, sections ? h('h2', { class: 'day-label' }, 'Calls') : null);
    const list = h('div', { class: 'folder-list' });
    let searchSeq = 0;
    // Snippets come back with <b>…</b> around matches; everything else is escaped.
    const snippetEl = (sn) => h('span', { class: 'snippet', html: esc(String(sn).replace(/(<\/?b>)|[#*_`>]+/g, (m, tag) => tag || '').replace(/\s*\n\s*-?\s*/g, ' · ').replace(/^ · /, '')).replace(/&lt;b&gt;/g, '<mark>').replace(/&lt;\/b&gt;/g, '</mark>') });
    const noMatch = () => empty(ICON.search, 'No calls match');
    const draw = (q) => {
      const seq = ++searchSeq;
      above.hidden = !!q; // what matches comes right under the search field
      const byTitle = all.filter((c) => {
        const who = callWho(c); // the company and the people as the row shows them
        return match(q, c.title, c.owner, c.presetName, who.company, ...who.people, ...(c.attendees || []).filter((a) => !isOurs(a.email)).map((a) => a.email));
      });
      const deeper = q.length >= 3 && authState.user;
      list.replaceChildren(...(byTitle.length ? callRows(byTitle) : [!all.length ? noCalls() : deeper ? h('div', { class: 'placeholder' }, 'Searching notes and transcripts…') : noMatch()]));
      if (!deeper) return;
      setTimeout(async () => {
        if (seq !== searchSeq) return;
        const found = await call('calls:search', q).catch(() => null);
        if (seq !== searchSeq) return;
        const rows = byTitle.length ? callRows(byTitle) : [];
        if (!found) return list.replaceChildren(...rows, errorState('The search didn’t work', NOT_LOADED, () => draw(q)));
        const hits = found.filter((m) => !byTitle.some((c) => c.id === m.id));
        if (hits.length) {
          rows.push(h('div', { class: 'day-label' }, `Mentioned in ${howMany(hits.length, 'call')}`));
          for (const m of hits) rows.push(h('button', { class: 'folder-call', onclick: () => go({ view: 'call', id: m.id }) },
            h('span', { class: 'grow' }, h('b', {}, m.title || 'Untitled call'),
              h('span', {}, [m.owner, `${dayLabel(m.startedAt)} ${timeOf(m.startedAt)}`].filter(Boolean).join(' · ')),
              m.snippet ? snippetEl(m.snippet) : null)));
        }
        list.replaceChildren(...(rows.length ? rows : [noMatch()]));
      }, 250);
    };
    draw('');
    $view.replaceChildren(...tabBar('home', all.length ? searchBox('Search titles, people, notes and transcripts', draw) : null), above, list);
  }, sign);
  setTimeout(warmTabs, 300); // the other tabs' lists, so switching to them is instant
}

// ---------------------------------------------------------------------------
// Companies, people and files: one list each
// ---------------------------------------------------------------------------

// What the three share. The count and the rows follow the search field. more: what else stands in the head.
function paintList(view, all, { one, many, search, fields, rows, none, how, noMatch }, more) {
  const count = h('span', { class: 'saved' });
  const list = h('div');
  const draw = (q) => {
    const shown = all.filter((x) => match(q, ...fields(x)));
    count.textContent = howMany(shown.length, one, many);
    list.replaceChildren(...(shown.length ? rows(shown) : [all.length ? empty(ICON.search, noMatch) : empty(ICON[TABS.find(([v]) => v === view)[2]], none, how)]));
  };
  draw('');
  $view.replaceChildren(...tabBar(view, ...(all.length ? [count, searchBox(search, draw), more] : [])), list);
}
const FROM_CALLS = 'They appear after a call with somebody outside your team.';

async function renderCompanies() {
  if (!authState.user) { pageTicket(); return $view.replaceChildren(...tabBar('companies'), h('div', { class: 'placeholder' }, 'Sign in to see companies.')); }
  return instantTab('companies', TAB_LOAD.companies, (all) => {
    const more = dotsMenu(['Tidy names with AI', async () => {
      const wait = h('span', { class: 'placeholder', role: 'status' }, h('span', { class: 'spin' }), 'Naming…');
      more.replaceWith(wait);
      const r = await call('companies:aiNames');
      wait.replaceWith(more);
      if (!r.ok) flashError(r.error);
      else if (route.view === 'companies') renderCompanies();
    }]);
    paintList('companies', all, {
      one: 'company', many: 'companies', search: 'Search companies', fields: (c) => [c.name, c.domain], none: 'No companies yet', how: FROM_CALLS, noMatch: 'No company matches',
      rows: (list) => list.map((c) => h('button', { class: 'ent-row', onclick: () => go({ view: 'company', id: c.domain }) }, companyLogo(c.domain, c.name, 32),
        h('span', { class: 'grow' }, h('b', {}, c.name), h('small', {}, c.domain, h('span', { class: 'wide' }, ` · ${howMany(c.people, 'person', 'people')} · ${howMany(c.meetings, 'meeting')}`))),
        h('span', { class: 'when' }, agoText(c.last_met, '', false)))),
    }, more);
  });
}

async function renderPeople() {
  if (!authState.user) { pageTicket(); return $view.replaceChildren(...tabBar('people'), h('div', { class: 'placeholder' }, 'Sign in to see people.')); }
  return instantTab('people', TAB_LOAD.people, (all) => paintList('people', all, {
    one: 'person', many: 'people', search: 'Search people, emails or companies', fields: (p) => [p.name, p.email, p.company], none: 'No people yet', how: FROM_CALLS, noMatch: 'Nobody matches',
    // The whole row opens the person; their name and their company are the buttons in it.
    rows: (list) => list.map((p) => h('div', { class: 'ent-row person-row', onclick: () => go({ view: 'person', id: p.email }) }, avatar(p.name || p.email),
      h('span', { class: 'who' }, h('button', { class: 'text-btn' }, p.name || p.email), p.title ? h('span', {}, p.title) : null),
      h('span', { class: 'co' }, p.company ? h('button', { class: 'text-btn', onclick: (e) => { e.stopPropagation(); go({ view: 'company', id: p.domain }); } }, p.company) : null),
      h('span', { class: 'mail', title: p.email }, p.email),
      h('span', { class: 'when' }, agoText(p.last_met, '', false)))),
  }));
}

async function renderFiles() {
  if (!authState.user) { pageTicket(); return $view.replaceChildren(...tabBar('files'), h('div', { class: 'placeholder' }, 'Sign in to see files.')); }
  return instantTab('files', TAB_LOAD.files, (all) => paintList('files', all, {
    one: 'file', search: 'Search files', fields: (f) => [f.name, f.meetingTitle, f.uploader], none: 'No files yet', how: 'Attach files to a call and they show up here.', noMatch: 'No files match',
    rows: (list) => [h('table', { class: 'ent-table files-table' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Name'), h('th', { class: 'wide' }, 'Call'), h('th', { class: 'wide' }, 'Added by'), h('th', { class: 'wide' }, 'Size'), h('th', {}, 'Added'), h('th'))),
      h('tbody', {}, list.map((f) => h('tr', {},
        h('td', {}, h('button', { class: 'text-btn', title: f.name, onclick: async () => { const r = await call('files:open', f.id); if (!r.ok) flashError(r.error); } }, ico('file'), f.name)),
        h('td', { class: 'wide' }, f.meetingTitle ? h('button', { class: 'text-btn', title: f.meetingTitle, onclick: () => go({ view: 'call', id: f.meetingId }) }, f.meetingTitle) : null),
        h('td', { class: 'wide' }, f.uploader), h('td', { class: 'wide' }, fmtSize(f.size)), h('td', {}, agoText(f.createdAt, '')),
        h('td', { class: 'row-btns' }, h('button', { class: 'icon-btn', title: 'Delete', 'aria-label': `Delete ${f.name}`, html: ICON.trash, onclick: async () => {
          if (!await askFirst({ title: `Delete ${f.name}?`, confirm: 'Delete', danger: true })) return;
          const r = await call('files:delete', f.id); if (!r.ok) flashError(r.error);
          renderFiles();
        } }))))))],
  }));
}

// ---------------------------------------------------------------------------
// One company, one person
// ---------------------------------------------------------------------------

// The head: a picture, the name (typed straight onto the page) and the address under it, then the facts in a row.
const entHead = (picture, name, address, facts) => [
  h('div', { class: 'page-head ent-head' }, picture, h('div', { class: 'page' }, name, h('div', { class: 'sub' }, address)), h('div', { class: 'actions' })),
  h('dl', { class: 'facts' }, facts.map(([what, value]) => h('div', {}, h('dt', {}, what), h('dd', {}, value))))];
const entPart = (cls, title, beside, ...body) => h('div', { class: `section ${cls}` }, h('div', { class: 'section-head' }, h('h2', {}, title), beside), body);
const meetingsPart = (meetings) => entPart('ent-meet', 'Meetings', null, meetings.length ? h('div', { class: 'folder-list' }, callRows(meetings, { plain: true })) : h('div', { class: 'placeholder' }, 'No meetings yet.'));

// Saves what is typed half a second after the last key. said: where "Saved" shows for a moment.
const saveSoon = (send, said) => debounce(async (v) => {
  const r = await send(v);
  if (r?.ok === false) { flashError(r.error); return; }
  if (said) { said.textContent = 'Saved'; setTimeout(() => { said.textContent = ''; }, 2000); }
}, 500);
function teamNotes(value, hint, send) {
  const said = h('span', { class: 'saved', role: 'status' });
  const save = saveSoon(send, said);
  return entPart('', 'Team notes', said, h('textarea', { class: 'input', 'aria-label': 'Team notes', placeholder: hint, value: value || '', oninput: (e) => save(e.target.value) }));
}

async function renderCompany(domain) {
  const fresh = pageTicket();
  const back = h('button', { class: 'link-btn back', onclick: () => go({ view: 'companies' }) }, ico('left'), 'Companies');
  showLoading('Loading the company…', back);
  const c = await call('companies:get', domain).catch(() => null);
  if (!fresh()) return;
  if (!c) { $view.replaceChildren(back, errorState(`${domain} didn’t load`, NOT_LOADED, () => renderCompany(domain))); return; }
  const save = (patch) => call('companies:update', { domain, patch });
  const saveName = saveSoon((name) => save({ name }));
  const people = c.people || []; const meetings = c.meetings || [];
  $view.replaceChildren(back,
    ...entHead(companyLogo(c.domain, c.name, 32), h('input', { class: 'title-input', value: c.name || '', placeholder: 'Company name', oninput: (e) => saveName(e.target.value) }), c.domain,
      [['People', people.length], ['Meetings', meetings.length], ['Last met', agoText(c.last_met, 'Not yet')]]),
    h('div', { class: 'ent-cols' },
      briefSection('company', domain, c.aiSummary, c.aiSummaryAt),
      h('div', { class: 'ent-side' },
        teamNotes(c.notes, 'Anything the team should know about them.', (notes) => save({ notes })),
        people.length ? entPart('', 'People', null, ...people.map((p) => h('button', { class: 'ent-row', onclick: () => go({ view: 'person', id: p.email }) },
          avatar(p.name || p.email), h('span', { class: 'grow' }, p.name || p.email), h('span', { class: 'when' }, howMany(p.meetings, 'meeting'))))) : null),
      meetingsPart(meetings)));
}

async function renderPerson(email) {
  const fresh = pageTicket();
  const back = h('button', { class: 'link-btn back', onclick: () => go({ view: 'people' }) }, ico('left'), 'People');
  showLoading('Loading the person…', back);
  const p = await call('people:get', email).catch(() => null);
  if (!fresh()) return;
  if (!p) { $view.replaceChildren(back, errorState(`${email} didn’t load`, NOT_LOADED, () => renderPerson(email))); return; }
  const save = (patch) => call('people:update', { email, patch });
  const saveName = saveSoon((name) => save({ name }));
  const saveTitle = saveSoon((title) => save({ title }));
  const meetings = p.meetings || [];
  $view.replaceChildren(back,
    ...entHead(avatar(p.name || email, true), h('input', { class: 'title-input', value: p.name || '', placeholder: 'Name', oninput: (e) => saveName(e.target.value) }), email,
      [['Title', h('input', { class: 'inline-input', value: p.title || '', 'aria-label': 'Title', placeholder: 'Add a title (e.g. Owner)', oninput: (e) => saveTitle(e.target.value) })],
        ...(p.company ? [['Company', h('button', { class: 'text-btn', onclick: () => go({ view: 'company', id: p.domain }) }, companyLogo(p.domain, p.company, 16), p.company)]] : []),
        ['Meetings', meetings.length], ['Last met', agoText(p.last_met, 'Not yet')]]),
    h('div', { class: 'ent-cols' },
      briefSection('person', email, p.aiSummary, p.aiSummaryAt),
      h('div', { class: 'ent-side' }, teamNotes(p.notes, 'Anything to remember for the next call.', (notes) => save({ notes }))),
      meetingsPart(meetings)));
}

// "What we know" written by Claude from their meetings.
function briefSection(kind, id, text, at) {
  const body = h('div', { class: 'md brief' }, text ? h('div', { html: renderMd(text) }) : h('div', { class: 'placeholder' }, 'No brief yet. Claude can write one from the notes of their meetings.'));
  const label = h('span', {}, text ? 'Refresh' : 'Write brief');
  const btn = h('button', { class: 'link-btn', onclick: async () => {
    const was = label.textContent;
    label.textContent = 'Writing…'; btn.disabled = true;
    const r = await call('entity:summarize', { kind, id });
    btn.disabled = false; label.textContent = r.ok ? 'Refresh' : was;
    if (!r.ok) { flashError(r.error); return; }
    body.replaceChildren(h('div', { html: renderMd(r.text) }));
    stamp.textContent = 'Updated just now';
  } }, ico(text ? 'refresh' : 'pen'), label);
  const stamp = h('span', { class: 'saved' }, at ? `Updated ${agoText(at)}` : '');
  return entPart('ent-know', 'What we know', [stamp, btn], body);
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
  const sub = id === 'mine' ? 'Only you can see these: calls you recorded and your private folders.' : id === 'team' ? 'Shared with the whole team.' : id === 'clients' ? 'Calls recorded by people at your clients with Cue for clients. Each client only sees their own.' : 'A shared space for its own folders.';
  const head = [
    h('div', { class: 'page-head folder-head' },
      h('span', { class: 'big-icon' }, id === 'mine' ? h('span', { class: 'lock-ico big', html: ICON.lock }) : id === 'team' || id === 'clients' ? h('span', { class: 'lock-ico big', html: id === 'team' ? ICON.team : ICON.companyTab }) : (cueIcon(sp.icon, 32) || h('span', { class: 'space-letter big' }, sp.name[0].toUpperCase()))),
      h('h1', { class: 'page' }, sp.name)),
    h('p', { class: 'sub' }, sub)];
  showLoading('Loading the space…', head, true);
  const builtIn = id === 'mine' || id === 'team' || id === 'clients'; // the other spaces hold folders only
  const meetings = builtIn ? await call('spaces:meetings', id).catch(() => null) : [];
  if (!fresh()) return;
  if (!meetings) { $view.replaceChildren(...head, errorState('This space didn’t load', NOT_LOADED, () => renderSpace(id))); return; }
  $view.replaceChildren(...head,
    folders.length ? h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', {}, 'Folders')),
      h('div', { class: 'folder-cards' }, folders.map((f) => h('button', { class: 'folder-card', onclick: () => go({ view: 'folder', id: f.id }) }, folderIcon(f, 18), h('span', { class: 'grow' }, f.name), f.count ? h('span', { class: 'n' }, f.count) : null)))) : null,
    !builtIn ? (folders.length ? null : empty(ICON.folder, 'No folders yet', 'Make one here, or drag a folder onto this space in the side menu.', h('button', { class: 'btn', onclick: () => newFolder(id) }, ico('plus'), 'New folder')))
      : meetings.length ? h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', {}, 'Calls')), h('div', { class: 'folder-list' }, callRows(meetings, { showOwner: id !== 'mine' })))
        : empty(ICON.calls, 'Nothing here yet', id === 'clients' ? 'Calls your clients record show up here.' : 'Calls show up here once they are recorded.'));
}
