// Team features for the main window: sign-in, who's live, watching a
// teammate's call with nudges, and the shared settings panels.
// Loaded after app.js and uses its helpers (h, call, go, …).

// ---------------------------------------------------------------------------
// Sign-in
// ---------------------------------------------------------------------------

let signinAs = 'team'; // 'team' | 'client'
let teamGoogle = true; // false: Google is switched off (supabase/048), so the team has its PIN and an admin approves each computer
let teamPin = true;    // false: the PIN is closed, so no version of Cue takes it any more
// Asked each time a page that depends on it is drawn; drawn again only when the answer is another one, or says what went wrong.
async function readSignInWays(again) {
  const r = await call('auth:ways').catch(() => null);
  const was = teamGoogle;
  teamGoogle = r?.google !== false;
  teamPin = r?.pin !== false;
  if (r?.error || teamGoogle !== was) again(r?.error);
}
async function signedInNow() {
  authState = await call('auth:state');
  renderAccount(); renderNav(); renderFolders(); renderTeamLive(); presetsChanged();
  go({ view: 'home' });
}
const signinLinks = (...links) => h('div', { class: 'signin-links' }, links.map((l) => l && h('button', { class: 'link-like', type: 'button', onclick: l[1] }, l[0])));
const signInAs = (who) => () => { stopGoogle(); signinAs = who; renderSignIn(); };
const withoutSignIn = () => { stopGoogle(); sessionStorage.setItem('cue-offline', '1'); go({ view: 'home' }); };

let googleTry = 0;         // counts the tries, so a late answer to one that was given up says nothing
let googleWaiting = false; // Google is open in the browser
function stopGoogle() { if (googleWaiting) { googleWaiting = false; googleTry += 1; call('auth:cancelGoogle'); } }
async function startGoogle(other) {
  const mine = googleTry += 1;
  googleWaiting = true;
  renderSignIn();
  const r = await call('auth:signInGoogle', { other });
  if (mine !== googleTry || r?.leaving) return; // (leaving: the web version, on its way to Google)
  googleWaiting = false;
  if (r?.ok) return signedInNow();
  if ($view.querySelector('.google-signin')) renderSignIn(r?.error || 'Google sign-in failed. Try again.');
}
function renderGoogleSignIn(message) {
  $view.replaceChildren(h('div', { class: 'signin google-signin' },
    h('img', { class: 'signin-logo', src: 'assets/logo.svg', alt: '' }),
    h('h1', {}, 'Sign in to your team'),
    h('p', {}, 'Cue is Synapse Mfg’s in-house call coach and note taker.'),
    h('div', { class: 'form-error', role: 'alert' }, message || ''),
    h('button', { class: 'btn primary', type: 'button', disabled: googleWaiting, onclick: () => startGoogle(false) }, googleWaiting ? 'Waiting for Google…' : 'Continue with Google'),
    h('p', { class: 'signin-note' }, googleWaiting ? 'Choose your account in the browser, then come back here.' : 'Use the Google account you were added to Cue with. Your calls, notes and presets are shared with the Synapse team.'),
    googleWaiting ? signinLinks(['Cancel', () => { stopGoogle(); renderSignIn(); }])
      : signinLinks(['Client sign-in', signInAs('client')], ['Use another Google account', () => startGoogle(true)], WEB ? null : ['Use without signing in', withoutSignIn])));
}

function renderSignIn(message) {
  const asClient = signinAs === 'client';
  if (!asClient) readSignInWays((why) => { if (signinAs === 'team' && !googleWaiting && $view.querySelector('.signin') && !authState.user) renderSignIn(why || message); });
  if (!asClient && teamGoogle) return renderGoogleSignIn(message);
  const email = h('input', { type: 'text', placeholder: asClient ? 'you@yourcompany.com' : 'you@synapsemfg.com', autocomplete: 'username', spellcheck: 'false' });
  const pin = asClient
    ? h('input', { type: 'text', placeholder: 'From your Cue invite', autocomplete: 'off', maxlength: '12', class: 'pin-input', spellcheck: 'false', style: 'text-transform:uppercase' })
    : h('input', { type: 'password', inputmode: 'numeric', placeholder: '••••', autocomplete: 'off', maxlength: '12', class: 'pin-input' });
  const err = h('div', { class: 'form-error', role: 'alert' }, message || '');
  const btn = h('button', { class: 'btn primary', type: 'submit' }, 'Sign in');
  const form = h('form', { class: 'signin', onsubmit: async (e) => {
    e.preventDefault();
    err.textContent = '';
    if (!/^\S+@\S+\.\S+$/.test(email.value.trim())) { err.textContent = asClient ? 'Enter your email.' : 'Enter your work email.'; return; }
    if (asClient ? !/^[A-Za-z0-9]{6,12}$/.test(pin.value.trim()) : !/^\d{4,12}$/.test(pin.value.trim())) { err.textContent = asClient ? 'Enter the code from your invite.' : 'Enter the team PIN (numbers only).'; return; }
    btn.disabled = true; btn.textContent = 'Signing in…';
    const r = await call('auth:signIn', { email: email.value, pin: pin.value, asClient });
    btn.disabled = false; btn.textContent = 'Sign in';
    if (!r.ok) { err.textContent = r.error; pin.value = ''; pin.focus(); return; }
    await signedInNow();
  } },
  h('img', { class: 'signin-logo', src: 'assets/logo.svg', alt: '' }),
  h('h1', {}, asClient ? 'Sign in to Cue' : 'Sign in to your team'),
  h('p', {}, asClient ? 'Cue records your meetings and writes the notes for you.' : 'Cue is Synapse Mfg’s in-house call coach and note taker.'),
  h('div', { class: 'field' }, h('label', {}, asClient ? 'Email' : 'Work email'), email),
  h('div', { class: 'field' }, h('label', {}, asClient ? 'Invite code' : 'Team PIN'), pin),
  err, btn,
  h('p', { class: 'signin-note' }, asClient ? 'Use the email and the code from your Cue invite (your Synapse contact sends it).' : 'Your calls, notes and presets are shared with the Synapse team. Use your work email and the team PIN.'),
  signinLinks(asClient ? ['Synapse team sign-in', signInAs('team')] : ['Client sign-in', signInAs('client')], WEB || asClient ? null : ['Use without signing in', withoutSignIn]));
  $view.replaceChildren(form);
  setTimeout(() => email.focus(), 50);
}

function renderAccount() {
  const el = document.getElementById('account');
  if (!el) return;
  if (!authState.configured) { el.replaceChildren(); return; }
  const u = authState.user;
  const gear = h('button', { class: 'icon-btn', title: 'Settings', 'aria-label': 'Settings', html: ICON.settings, onclick: () => go({ view: 'settings' }) });
  if (!u) {
    el.replaceChildren(h('div', { class: 'side-me' }, h('button', { class: 'account-btn', onclick: () => { sessionStorage.removeItem('cue-offline'); renderSignIn(); } }, ico('personTab'), h('span', { class: 'grow' }, 'Sign in to your team')), gear));
    return;
  }
  const name = u.name || u.email;
  const row = (icon, label, fn) => h('button', { type: 'button', onclick: () => { menu.hidePopover(); fn(); } }, ico(icon), label);
  const menu = h('div', { class: 'menu side-menu', id: 'me-menu', popover: 'auto', onbeforetoggle: (e) => {
    if (e.newState !== 'open') return;
    const dark = document.documentElement.dataset.theme === 'dark';
    menu.replaceChildren(h('p', {}, u.email),
      row('settings', 'Settings', () => go({ view: 'settings' })),
      isClientUser() ? null : [row('presets', 'Presets', () => go({ view: 'presets' })), row('demo', 'Watch how Cue works', playDemo)],
      viewAs ? null : [h('hr'),   // looking at Cue as someone else changes nothing of yours
        row(dark ? 'sun' : 'moon', dark ? 'Light mode' : 'Dark mode', async () => {
          const theme = dark ? 'light' : 'dark';
          applyTheme(theme, look.accent);
          await call('settings:save', { theme });
          if (route.view === 'settings') renderSettings();
        }),
        row('logout', 'Sign out', signOut)]);
  } });
  el.replaceChildren(h('div', { class: 'side-me' },
    h('button', { class: 'account-btn', popovertarget: 'me-menu', title: u.email, 'aria-label': `Your account, ${name}` },
      h('span', { class: 'side-who' }, name[0].toUpperCase()), h('span', { class: 'grow' }, name)),
    gear, menu));
}

// ---------------------------------------------------------------------------
// Who's live right now (sidebar)
// ---------------------------------------------------------------------------

let teamLiveKey = '';
async function renderTeamLive() {
  teamLive = authState.user && !isClientUser() ? await call('team:live').catch(() => []) : [];
  const key = teamLive.map((c) => c.id).join(',');
  if (key === teamLiveKey) return;
  teamLiveKey = key;
  renderNav();
  if (route.view === 'watch') renderWatch();
}

// Computers waiting for an admin to approve them: the number on the Admin row.
let computersWaiting = 0;
async function countWaiting() {
  setWaiting(viewer()?.role === 'admin' ? await call('computers:list').catch(() => null) : null);
}
// Also on the open Admin page: beside its Devices tab, and in the line under People.
function setWaiting(list) {
  const n = (list || []).filter((d) => d.status === 'pending').length;
  if (n === computersWaiting) return;
  computersWaiting = n;
  renderNav();
  const tab = $view.querySelector('.tab[data-tab="devices"] .n');
  if (tab) tab.textContent = n || '';
  $view.querySelector('.waiting-line')?.replaceWith(waitingLine());
}
const waitingLine = () => h('p', { class: 'hint waiting-line', hidden: !computersWaiting }, `${computersWaiting} waiting for approval on `,
  h('button', { class: 'link-like', onclick: () => go({ view: 'admin', part: 'devices' }) }, 'Devices'), '.');

// The Live page: every call happening on the team right now.
let watchTimer = null;
// A call that is running, on this page and on Home.
function liveRow(c) {
  const timer = h('span', { class: 'lw-time' }, fmtDur(Date.now() - c.startedAt));
  timer.dataset.start = c.startedAt;
  const ownReal = c.mine && !/^Simulation · /.test(c.title || '');
  return h('button', { class: 'call-item live-row', onclick: () => go(ownReal ? { view: 'live' } : { view: 'monitor', id: c.id }) },
    h('span', { class: 'lw-dot' }),
    h('span', { class: 'ci-main' },
      h('span', { class: 'ci-title' }, c.title || 'Call'),
      h('span', { class: 'ci-sub' }, [c.mine ? 'You' : c.owner || 'Teammate', c.presetName].filter(Boolean).join(' · '))),
    timer,
    h('span', { class: 'btn' }, ownReal ? 'Open' : 'Watch live'));
}
function renderWatch() {
  clearInterval(watchTimer);
  const list = teamLive;
  $view.replaceChildren(
    h('h1', { class: 'page' }, 'Live'),
    h('p', { class: 'sub' }, list.length
      ? 'Open a call to follow the transcript, checklist and talk time as it happens, and send a quiet nudge.'
      : 'Calls show up here the moment anyone on the team starts recording.'),
    list.length ? h('div', { class: 'folder-list' }, list.map(liveRow)) : empty(ICON.live, 'Nobody is on a call right now', 'This page updates by itself.'));
  if (list.length) watchTimer = setInterval(() => {
    if (route.view !== 'watch') return clearInterval(watchTimer);
    document.querySelectorAll('.lw-time').forEach((el) => { el.textContent = fmtDur(Date.now() - Number(el.dataset.start)); });
  }, 1000);
}

// ---------------------------------------------------------------------------
// Watching a teammate's call
// ---------------------------------------------------------------------------

let mon = null; // {id, meeting, snapshot, names}

function stopMonitor() {
  if (mon) call('monitor:close');
  mon = null;
}

// score: null until there are a few pitch lines to go by.
const dreamCard = (score) => h('div', { class: `ws dream ${score == null ? '' : score >= 70 ? 'good' : score >= 45 ? 'mid' : 'low'}`, title: 'Share of pitch lines that sold the buyer’s outcome instead of listing features' },
  h('span', { class: 'ws-l' }, 'Outcome selling'), h('b', {}, score == null ? '–' : `${score}%`),
  h('span', {}, score == null ? 'Shows after a few pitch lines' : 'of pitch lines sell the outcome'));

async function renderMonitor(id) {
  const fresh = pageTicket();
  stopMonitor();
  showLoading('Connecting to the call…', pageHead(teamLive.find((c) => c.id === id)?.title || 'Live call'));
  const r = await call('monitor:open', id).catch(() => null);
  if (!fresh()) { if (r?.meeting && route.view !== 'monitor') call('monitor:close'); return; }
  if (!r || !r.meeting) { $view.replaceChildren(pageHead('Live call'), empty(ICON.live, 'That call isn’t available', 'It may be over by now.', h('button', { class: 'btn', onclick: () => go({ view: 'watch' }) }, 'Back to Live'))); return; }
  const first = (r.meeting.owner || 'Caller').split(' ')[0];
  mon = { id, meeting: r.meeting, snapshot: r.snapshot, names: { me: first, them: 'Them' } };

  const input = h('input', { type: 'text', class: 'input nudge-input', maxlength: '200', placeholder: `Send ${first} a quiet nudge` });
  const status = h('div', { class: 'nudge-status', role: 'status' });
  let clearSoon;
  const sendNudge = async (text) => {
    text = String(text || '').trim();
    if (!text) return;
    clearTimeout(clearSoon);
    status.classList.remove('bad');
    status.textContent = 'Sending…';
    const res = await call('nudge:send', { id, text });
    status.classList.toggle('bad', !res.ok); // why it failed stays until the next try
    status.textContent = res.ok ? `Sent to ${first}` : res.error;
    if (res.ok) { input.value = ''; clearSoon = setTimeout(() => { status.textContent = ''; }, 2500); }
  };
  const quick = ['Tie it to their goal', 'Ask their close rate', 'Do the meeting math', 'Compare to an in-house hire', 'Ask for the decision', 'Slow down, let them talk'];

  $view.replaceChildren(
    pageHead(r.meeting.title),
    h('div', { class: 'meta live-facts' }, h('span', { class: 'chip live' }, 'Live'), r.meeting.owner ? h('span', {}, r.meeting.owner) : null,
      r.meeting.presetName ? h('span', {}, r.meeting.presetName) : null, h('span', { id: 'mon-clock' }, fmtClock(Date.now() - r.meeting.startedAt))),
    h('div', { id: 'mon-stats', class: 'wins-sum' }),
    h('div', { id: 'mon-alert' }),
    h('form', { class: 'nudge-box', onsubmit: (e) => { e.preventDefault(); sendNudge(input.value); } }, input,
      h('button', { class: 'askp-send', type: 'submit', title: 'Send', 'aria-label': 'Send the nudge', html: ASK_ICON.send })),
    h('div', { class: 'quick' }, quick.map((q) => h('button', { class: 'prompt-chip', type: 'button', onclick: () => sendNudge(q) }, q))),
    status,
    h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', {}, 'Checklist')), h('ul', { class: 'checks', id: 'mon-checks' })),
    h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', {}, 'Live transcript')), h('div', { class: 'lines', id: 'mon-lines' },
      (r.meeting.transcript || []).map((s) => lineRow(s, null, false, mon.names))), h('div', { class: 'lines', id: 'mon-partial' })),
  );
  paintMonitor();
}

function paintMonitor() {
  if (!mon) return;
  const s = mon.snapshot;
  const stats = document.getElementById('mon-stats');
  const checks = document.getElementById('mon-checks');
  const alert = document.getElementById('mon-alert');
  if (!stats) return;
  if (!s) { stats.replaceChildren(h('div', { class: 'placeholder' }, 'Waiting for the first update…')); return; }
  stats.replaceChildren(coverage(s.done, s.total), dreamCard(s.dreamScore));
  checks.replaceChildren(...(s.items || []).map((i) => checkRow(i, false)));
  const bits = [];
  if (s.objection) bits.push(h('div', { class: 'banner warn' }, h('span', { class: 'grow' }, h('b', {}, `Objection: ${s.objection.title}`), s.objection.quote ? ` “${s.objection.quote}”` : '')));
  if (s.pitchNudge) bits.push(h('div', { class: 'banner warn' }, `Cue told ${mon.names.me}: ${s.pitchNudge.text}`));
  if (s.teamNudge) bits.push(h('div', { class: 'banner' }, `On ${mon.names.me}’s card now: “${s.teamNudge.text}”`));
  alert.replaceChildren(...bits);
  const partial = document.getElementById('mon-partial');
  partial.replaceChildren(...['them', 'me'].filter((k) => s.partials && s.partials[k]).map((k) => lineRow({ speaker: k, text: s.partials[k] }, null, true, mon.names)));
}

function onMonitorEvent(e) {
  if (!mon || e.id !== mon.id) return;
  const main = document.getElementById('main');
  const atBottom = main.scrollHeight - main.scrollTop - main.clientHeight < 120;
  if (e.type === 'segment') {
    document.getElementById('mon-lines')?.append(lineRow(e.seg, null, false, mon.names));
  } else if (e.type === 'snapshot') {
    mon.snapshot = e.snapshot;
    paintMonitor();
  } else if (e.type === 'status' && e.status !== 'live') {
    const id = mon.id;
    setTimeout(() => { if (route.view === 'monitor' && route.id === id) go({ view: 'call', id }); }, 1500);
    return;
  }
  if (atBottom) main.scrollTop = main.scrollHeight;
}

setInterval(() => {
  const el = document.getElementById('mon-clock');
  if (el && mon) el.textContent = fmtClock(Date.now() - mon.meeting.startedAt);
}, 1000);

// ---------------------------------------------------------------------------
// Settings panels for team features (after Appearance in Settings)
// ---------------------------------------------------------------------------

async function teamSettingsPanels(s) {
  const panels = [await connectionsPanel(s)];
  if (WEB) return panels; // connecting Claude and updates happen in the desktop app
  const claudeOut = h('div', { class: 'hint', role: 'status' });
  panels.push(h('div', { class: 'panel' }, h('h3', {}, 'Claude'),
    setRow('Your calls in Claude', `Let Claude search and read every team call, the same way it reads Granola today.${authState.user ? '' : ' Sign in first.'}`,
      h('button', { class: 'btn allow', disabled: !authState.user, onclick: async (e) => {
        e.target.disabled = true; e.target.textContent = 'Connecting…';
        const r = await call('claude:connect');
        e.target.textContent = r.ok ? 'Connected' : 'Connect Claude';
        e.target.disabled = false;
        claudeOut.textContent = r.ok ? r.message : r.error;
      } }, 'Connect Claude')),
    claudeOut), await updatesPanel());
  return panels;
}

async function updatesPanel() {
  const client = isClientUser();
  const up = await call('update:state');
  const upText = {
    off: 'Updates are checked in installed copies only.',
    idle: 'Checking for updates shortly…',
    current: 'You have the latest version.',
    available: up.auto ? `Version ${up.latest} is on its way.` : `Version ${up.latest} is available.`,
    downloading: `Downloading ${up.latest}… ${up.progress || 0}%`,
    ready: up.failed === up.latest
      ? `Version ${up.latest} is downloaded. It couldn’t go in by itself, so it goes in the next time you quit Cue.`
      : `Version ${up.latest} is downloaded. Cue puts it in by itself when you’re not using it, never during a call.`,
    downloaded: `Version ${up.latest} was saved to Downloads. Open it and drag Cue into Applications.`,
    error: `Couldn't check for updates: ${up.error || ''}`,
  }[up.status] || '';
  const upBtns = [];
  if (up.status === 'ready') upBtns.push(h('button', { class: 'btn primary allow', onclick: async () => { const r = await call('update:install'); if (!r.ok) flashError(r.error); } }, 'Update now'));
  // A Mac where Cue can't replace itself: the new version is downloaded by hand.
  if (up.status === 'available' && !up.auto && info.platform === 'darwin') upBtns.push(h('button', { class: 'btn primary allow', onclick: async (e) => { e.target.disabled = true; e.target.textContent = 'Downloading…'; const r = await call('update:mac'); e.target.disabled = false; e.target.textContent = r.ok ? 'Opened' : 'Download update'; if (!r.ok) flashError(r.error); } }, 'Download update'));
  if (!client && up.status !== 'off' && up.status !== 'downloading' && up.status !== 'ready') upBtns.push(h('button', { class: 'btn allow', onclick: async () => { await call('update:check'); renderSettings(); } }, 'Check now'));
  return h('div', { class: 'panel' }, h('h3', {}, 'Updates'),
    setRow(`Cue ${up.current || info.version}`, client && !['current', 'ready', 'available'].includes(up.status) ? 'Cue updates itself.' : upText, upBtns.length ? h('div', { class: 'row' }, upBtns) : null),
    up.error && up.status !== 'error' && !client ? h('div', { class: 'form-error' }, up.error) : null);
}

// Who is signed in: the last part of Settings, for everyone.
function accountPanel() {
  if (!authState.configured) return null;
  const u = authState.user;
  return h('div', { class: 'panel' }, h('h3', {}, 'Account'),
    u ? setRow(u.email, `Signed in as ${u.name || u.email}.${isClientUser() ? ' Your recordings and notes are private to you and shared with your Synapse team. Nobody else sees them.' : ''}`,
      h('button', { class: 'btn allow', onclick: signOut }, ico('logout'), 'Sign out'))
      : setRow('Not signed in', 'Calls stay on this computer.',
        h('button', { class: 'btn', onclick: () => { sessionStorage.removeItem('cue-offline'); renderSignIn(); } }, 'Sign in')));
}

// Settings → Connections: what each thing Cue reads from is really doing. A saved key or token
// is never "Connected": only having worked lately is, and the row says when.
// cal, team, ctx: calendar:status, teamcal:status, context:status (null while they are on their way).
function connectionRows({ s = {}, cal = {}, team = null, ctx = null, user = null, web = false, preview = false }) {
  const admin = user?.role === 'admin';
  const MIN = 60_000; const DAY = 1440 * MIN;
  const ms = (t) => (typeof t === 'number' ? t : Date.parse(t) || 0);
  const failed = (error, worked) => ['bad', `Not working: ${String(error).trim().slice(0, 160).replace(/[.\s]+$/, '')}.${ms(worked) ? ` Last worked ${agoText(worked)}.` : ''}`];
  const worked = (t, freshFor, verb, tail = '') => (Date.now() - ms(t) < freshFor ? ['ok', `Connected. Last ${verb} ${agoText(t)}${tail}.`] : ['bad', `Last ${verb} ${agoText(t)}${tail}.`]);
  const none = ['', 'Not connected.'];
  const rows = [];
  const add = (id, name, use, state, acts = []) => rows.push({ id, name, use, dot: state[0], text: state[1], acts });

  const mine = cal.mine;
  add('google', 'Google Calendar', 'Your own meetings: titles, guests and times, read every minute',
    preview ? ['', 'Not shown while you see Cue as someone else.']
      : web ? ['', 'Connect it in the Cue desktop app.']
        : mine?.error ? failed(mine.error, mine.at)
          : mine?.at ? worked(mine.at, 30 * MIN, 'read', mine.email ? `, as ${mine.email}` : '')
            : mine ? ['', 'Signed in. Reading it for the first time.'] : none,
    preview || web ? [] : mine?.error ? ['again', 'disconnect'] : mine ? ['disconnect'] : cal.waiting ? [] : ['connect']);
  // The older way: the calendar's private link. Only there while a link is saved.
  if (s.calendarUrl && !preview) {
    add('link', 'Calendar link', cal.synced ? 'Your own meetings. Saved to your Cue account, so it works on any computer you sign in on' : 'Your own meetings. Saved on this computer; sign in to keep it on your account',
      cal.lastError ? failed(cal.lastError, cal.lastFetched) : cal.lastFetched ? worked(cal.lastFetched, 30 * MIN, 'read') : ['', 'Saved. Reading it for the first time.'], ['unlink']);
  }
  if (!user) return rows; // signed out: only this computer's own calendar

  // The rest is set up once by the admin, for everyone.
  const shared = (id, name, use, state, part) => {
    const help = admin || state[0] === 'ok' ? '' : /^(Not working|Your meetings)|Not copied:/.test(state[1]) ? ' Dylan can fix this.' : state[0] === 'bad' ? ' It is read while Dylan’s Cue is open.' : state === none ? ' Dylan connects this.' : '';
    add(id, name, use, [state[0], state[1] + help], admin && !preview ? [state === none ? `${part}-new` : part] : []);
  };
  const asked = (st, state) => (!st ? ['', 'Checking…'] : st.failed ? ['', 'Couldn’t check just now.'] : state());
  // The last copy that worked can have left someone out: a teammate's own meetings say when theirs
  // were last copied (as Home does), and the admin gets the names (seeing Cue as someone: that person's only).
  const copied = () => {
    const at = ms(team.lastSyncAt); const via = team.by ? `, through ${team.by}` : '';
    const own = !admin && cal.source === 'team' && ms(cal.updatedAt) ? Math.min(ms(cal.updatedAt), at) : at;
    if (at - own > 30 * MIN) return ['bad', `Your meetings were last copied ${agoText(own)}${via}.`];
    const state = worked(own, 30 * MIN, 'copied', via);
    const missed = (team.members || []).filter((m) => m.error && (admin || m.email === user.email)).map((m) => m.name || m.email);
    return missed.length ? ['bad', `${state[1].replace('Connected. ', '')} Not copied: ${missed.join(', ')}.`] : state;
  };
  shared('teamcal', 'Team calendars', 'Everyone’s meetings, for whoever has not connected their own',
    asked(team, () => (team.error ? failed(team.error, team.lastSyncAt) : !team.connected ? none : !ms(team.lastSyncAt) ? ['', 'Set up, not copied yet.'] : copied())), 'teamcal');
  const source = (id, name, use) => {
    const r = ctx?.synced?.[id];
    shared(id, name, use, asked(ctx, () => (r?.error ? failed(r.error, r.worked)
      : r?.connected && ms(r.at) ? worked(r.at, DAY, 'read', Number.isFinite(r.count) ? `, ${r.count.toLocaleString()} names` : '')
        : id === 'slack' && ctx.slack ? ['', 'Token saved, not read yet.'] : none)), 'context');
  };
  source('salesforce', 'Salesforce', 'Booked meetings and the brief before each call');
  source('slack', 'Slack', 'Booking posts, so names are spelled right');
  source('drive', 'Drive call lists', 'The callers’ contact lists, so names are spelled right');
  // Read on the admin's computer, which is the only place that knows how it went. The Master Inbox takes
  // the Cue sign-in that is already there; the dialer needs a key.
  const here = admin && !preview && !web;
  const answered = (r, unread) => (r?.error ? failed(r.error, r.at) : r?.at ? worked(r.at, DAY, 'answered') : ['', unread]);
  add('inbox', 'Master Inbox', `What the prospect last wrote, for the brief${here ? `. Uses your Cue sign-in, ${user.email}` : ''}`,
    preview || !admin ? ['', 'Read on Dylan’s computer, with his Cue sign-in. Only his computer can tell whether it works.']
      : web ? ['', 'Read by the Cue desktop app, with your Cue sign-in. Only that app can tell whether it works.']
        : answered(s.connections?.inbox, 'Not checked yet on this computer.'),
    here ? ['check-inbox'] : []);
  add('dialer', 'Dialer (CallCloud)', 'The phone call that booked the meeting, for the brief',
    preview || !admin ? ['', 'Dylan connects this. Only his computer can tell whether it works.']
      : web ? ['', 'Connect it in the Cue desktop app.']
        : s.callcloudKey ? answered(s.connections?.dialer, 'Key saved, not checked yet.') : ['', 'Not connected on this computer.'],
    here ? [s.callcloudKey ? 'check-dialer' : 'keys'] : []);
  return rows;
}

async function connectionsPanel(s) {
  const cal = await call('calendar:status');
  const user = viewer();
  const out = h('div', { class: 'form-error', role: 'status' });
  const admin = (part) => () => go({ view: 'admin', part });
  // Each gives back what went wrong, if anything; false when nothing was done.
  const acts = {
    connect: ['Connect', async (b) => (cal.canConnect ? connectMyCalendar(b) : void await call('calendar:connect'))],
    again: ['Connect again', (b) => connectMyCalendar(b)],
    disconnect: ['Disconnect', async () => await askFirst({ title: 'Disconnect your Google Calendar from Cue on this computer?', confirm: 'Disconnect', danger: true }) && void await call('mycal:disconnect')],
    unlink: ['Disconnect', async () => await askFirst({ title: 'Disconnect your calendar?', confirm: 'Disconnect', danger: true }) && void await call('calendar:disconnect')],
    'check-inbox': ['Check', async () => void await call('masterinbox:check')], // (how it went is kept, and the row says it)
    'check-dialer': ['Check', async () => void await call('callcloud:check')],
    teamcal: ['Open', admin('teamcal')], 'teamcal-new': ['Set up', admin('teamcal')], context: ['Open', admin('context')], 'context-new': ['Set up', admin('context')], keys: ['Add the key', admin('keys')],
  };
  const button = (id, name, first) => {
    const [label, run] = acts[id];
    return h('button', { class: `btn ${label === 'Disconnect' ? 'ghost' : first ? 'primary' : ''} allow`, 'aria-label': `${label}: ${name}`, onclick: async (e) => {
      const b = e.currentTarget;
      if (id.startsWith('check-')) { b.disabled = true; b.textContent = 'Checking…'; }
      const error = await Promise.resolve(run(b)).catch((x) => x.message);
      if (error) out.textContent = error; else if (error !== false && route.view === 'settings') renderSettings();
    } }, label);
  };
  const list = h('div', {});
  const draw = (more) => {
    const rows = connectionRows({ s, cal, user, web: WEB, preview: !!viewAs, ...more });
    const first = rows.find((r) => /^(connect|again|keys)$|-new$/.test(r.acts[0])); // the one dark button: what still needs connecting
    list.replaceChildren(...rows.map((r) => h('div', { class: 'set-row ctx-row conn', 'data-conn': r.id },
      h('span', { class: 'tx' }, h('b', {}, h('span', { class: `dot ${r.dot}`, html: ICON[{ ok: 'ringCheck', bad: 'alert' }[r.dot] || 'ring'] }), r.name),
        h('span', { class: 'grow' }, h('span', {}, r.text), h('span', {}, `${r.use}.`))), r.acts.map((id, i) => button(id, r.name, r === first && !i)))));
  };
  draw();
  // The admin's Mac only (it has the Salesforce command line tool): each finished call's notes go to its deal.
  const crmAuto = h('div', {});
  const drawCrmAuto = (ctx) => crmAuto.replaceChildren(...(ctx?.salesforce && user?.role === 'admin' && !WEB && !viewAs ? [h('label', { class: 'toggle' },
    h('input', { type: 'checkbox', checked: s.crmAuto !== false, onchange: async (e) => { await call('settings:save', { crmAuto: e.target.checked }); s.crmAuto = e.target.checked; flash('Saved'); } }),
    h('span', { class: 'tx' }, h('b', {}, 'Put call notes in Salesforce by themselves'),
      h('span', {}, 'About 10 minutes after a call with a prospect or a client, yours or a teammate’s, this Mac logs the notes on the contact and their deal. The coaching stays in Cue. When it isn’t certain which deal it was, the call waits on Home for you.')))] : []));
  // The team's are asked for over the network: the page doesn't wait for them.
  const ask = (ch) => call(ch).catch(() => null).then((r) => r || { failed: true });
  if (user) Promise.all([ask('teamcal:status'), ask('context:status')]).then(([team, ctx]) => { draw({ team, ctx }); drawCrmAuto(ctx); });

  const link = h('input', { type: 'password', placeholder: 'https://calendar.google.com/calendar/ical/…/private-…/basic.ics', autocomplete: 'off', spellcheck: 'false',
    onchange: async (e) => {
      const r = await call('settings:save', { calendarUrl: e.target.value.trim() });
      if (r.calendarError) { linkErr.textContent = r.calendarError; linkErr.hidden = false; e.target.value = ''; } else { flash('Saved'); renderSettings(); }
    } });
  const linkErr = h('div', { class: 'form-error', role: 'alert', hidden: true });
  // Open to everyone: each person connects their own calendar. (The link itself is a setting, so a teammate can't type one in; Cue can still pick it up.)
  return h('div', { class: 'panel', 'data-open': '' }, h('h3', {}, 'Connections'),
    h('div', { class: 'hint' }, 'What Cue reads from, and when each one last worked.'),
    cal.waiting ? h('div', { class: 'cal-state' },
      h('div', { class: 'row' }, h('span', { class: 'spin' }), h('b', { class: 'grow' }, 'Waiting for the secret address…'),
        h('button', { class: 'link-btn allow', onclick: async () => { await call('calendar:cancel'); renderSettings(); } }, 'Cancel')),
      h('ol', { class: 'cal-steps' },
        h('li', {}, 'In the Google Calendar tab that just opened, scroll to ', h('b', {}, 'Integrate calendar'), '.'),
        h('li', {}, 'Next to ', h('b', {}, 'Secret address in iCal format'), ', click the copy button.'),
        h('li', {}, 'That’s it. Cue picks it up on its own and clears your clipboard.'))) : null,
    list, crmAuto, out,
    (cal.upcoming || []).length ? setRow('Your next meetings', cal.upcoming.slice(0, 4).map((e) => h('div', {}, `${dayLabel(e.start)} ${timeOf(e.start)} · ${e.title}`))) : null,
    s.calendarUrl || WEB || viewAs ? null : h('details', { class: 'cal-manual' }, h('summary', {}, 'Use your calendar’s private link instead'),
      user?.role === 'member' ? null : field('Private calendar link', link, 'Google Calendar → Settings → your calendar → "Secret address in iCal format".'), linkErr,
      cal.canConnect ? h('button', { class: 'link-btn allow', onclick: async () => { await call('calendar:connect'); renderSettings(); } }, 'Open Google Calendar, and Cue picks the link up when you copy it') : null));
}

// ---------------------------------------------------------------------------
// Admin (only Dylan): everything that changes Cue for the whole team
// ---------------------------------------------------------------------------

// The page opens at once. Each part loads on its own and takes its place when it is ready,
// so one slow read holds back only its own box. (They used to load one after another with
// nothing drawn until the last: a 40-second count in one part left the page looking dead.)
// All of them are on the page; those of the other tabs are out of sight, so what was typed there stays.
const ADMIN_TABS = [['people', 'People'], ['devices', 'Devices'], ['coaching', 'Coaching'], ['connections', 'Connections'], ['simulator', 'Simulator']];
const ADMIN_PARTS = [
  ['team', 'Team', () => adminPanel(), 'people'],
  ['viewas', 'See Cue as someone else', () => viewAsPanel(), 'people'],
  ['clients', 'Clients', () => clientsPanel(), 'people'],
  ['devices', 'Devices', () => devicesPanel(), 'devices'],
  ['workspace', 'Who we are and how we sell', () => workspacePanel(), 'coaching'],
  ['coaching', 'Coaching', () => coachingPanel(), 'coaching'],
  ['teamcal', 'Team calendars', () => teamCalendarPanel(), 'connections'],
  ['context', 'Names from your records', () => contextPanel(), 'connections'],
  ['share', 'Share links', () => shareDomainPanel(), 'connections'],
  ['keys', 'Keys', () => adminKeysPanel(), 'connections'],
  ['simulator', 'Simulator', () => simulatorPanel(), 'simulator'],
];
let adminTab = 'people'; // stays while Cue is open
const adminTabOf = (key) => ADMIN_PARTS.find((p) => p[0] === key)?.[3];
const adminPart = (key) => [...$view.children].find((el) => el.dataset.admin === key);
function tagPart(key, el) {
  const out = el || h('div', { hidden: true });
  out.dataset.admin = key;
  out.classList.toggle('other-tab', adminTabOf(key) !== adminTab);
  return out;
}
const adminTabInSight = () => $view.querySelector('.tab.on').scrollIntoView({ block: 'nearest', inline: 'nearest' }); // on a phone the tabs are wider than the page
function openAdminTab(tab) {
  adminTab = tab;
  for (const b of $view.querySelectorAll('.tab[data-tab]')) { b.classList.toggle('on', b.dataset.tab === tab); b.ariaCurrent = b.dataset.tab === tab ? 'true' : null; }
  adminTabInSight();
  for (const [key] of ADMIN_PARTS) if (adminPart(key)) tagPart(key, adminPart(key));
}
// One part, or a line where it goes that says why it didn't load, with a button that loads only this one again.
async function loadAdminPart(part) {
  const [key, title, build] = part;
  try { return tagPart(key, await build()); } catch (e) {
    const el = h('div', { class: 'panel' }, h('h3', {}, title), h('div', { class: 'banner warn', role: 'alert' },
      h('span', { class: 'grow' }, `${title} didn’t load. ${String(e && e.message || e).slice(0, 140)}`),
      h('button', { class: 'btn', onclick: async (ev) => { ev.currentTarget.disabled = true; el.replaceWith(await loadAdminPart(part)); } }, 'Try again')));
    return tagPart(key, el);
  }
}

async function renderAdmin() {
  const fresh = pageTicket();
  if (authState.user?.role !== 'admin') return go({ view: 'settings' });
  // Already on screen (a button or a sync asked for a redraw): the page stays as it is and
  // each part is swapped for its new self. A box being typed in is left alone.
  const open = !!adminPart(ADMIN_PARTS[0][0]);
  // Opened from Settings → Connections, or from the notice about a new computer: that part's tab, once.
  const part = adminTabOf(route.part) && route.part;
  const first = part && ADMIN_PARTS.find((p) => p[3] === adminTabOf(part))[0] === part; // then the page's name and tabs stay in sight
  const show = () => { route.part = null; (first ? $view : adminPart(part)).scrollIntoView(); };
  if (part && open) { openAdminTab(adminTabOf(part)); show(); } else if (part) adminTab = adminTabOf(part);
  const ready = new Map();
  const loads = ADMIN_PARTS.map(async (p) => {
    const el = await loadAdminPart(p);
    if (!fresh()) return;
    const old = adminPart(p[0]);
    if (!old) { ready.set(p[0], el); return; }
    const typing = document.activeElement;
    if (open && typing && old.contains(typing) && /^(INPUT|TEXTAREA)$/.test(typing.tagName)) return;
    old.replaceWith(el);
  });
  if (open) return;
  // A new visit: a short wait so the page comes up whole when it can. After that it shows
  // what is ready, with a quiet line where a part is still on its way.
  await Promise.race([Promise.all(loads), new Promise((done) => setTimeout(done, 300))]);
  if (!fresh()) return;
  $view.replaceChildren(
    h('h1', { class: 'page' }, 'Admin'),
    h('p', { class: 'sub' }, 'Only you see this page. Changes here apply to everyone on the team; Grant and Christian can read team settings but can’t change them.'),
    h('div', { class: 'tabs' }, ADMIN_TABS.map(([tab, name]) => h('button', { class: `tab ${tab === adminTab ? 'on' : ''}`, 'data-tab': tab, 'aria-current': tab === adminTab ? 'true' : null, onclick: () => openAdminTab(tab) },
      name, tab === 'devices' ? h('span', { class: 'n', title: 'Waiting for approval' }, computersWaiting || '') : null))),
    ...ADMIN_PARTS.map(([key, title]) => ready.get(key) || tagPart(key, h('div', { class: 'panel' }, h('h3', {}, title), bars('Loading…', 3)))));
  adminTabInSight();
  if (part) setTimeout(show); // after the new page's jump to its top
}

// Sends one change. The button is off until the answer is there, and after a yes it stays off (the part is
// drawn again), so a double press sends it once.
async function sendOnce(btn, ch, arg) {
  btn.disabled = true;
  const r = await call(ch, arg).catch((e) => ({ ok: false, error: `That didn’t work: ${String(e && e.message || e).slice(0, 120)}` }));
  if (r?.ok === false) btn.disabled = false;
  return r || { ok: true };
}
// The same, for a button in a table: a no is said at the foot of the page, a yes draws the parts again.
async function sendAndRedraw(btn, ch, arg) {
  const r = await sendOnce(btn, ch, arg);
  if (r.ok === false) flashError(r.error); else renderView();
}
// A row's three dots: the right-click menu, under the button. The keyboard goes into it, and back when it closes.
const moreButton = (label, items) => h('button', { class: 'icon-btn', title: label, 'aria-label': label, 'aria-haspopup': 'menu', html: ICON.dots, onclick: (e) => {
  const b = e.currentTarget;
  b.focus(); // on a phone the table slides it into sight
  const at = b.getBoundingClientRect();
  contextMenu({ preventDefault() {}, clientX: at.right, clientY: at.bottom + 4 }, items(b));
  const menu = document.querySelector('.ctx-menu');
  menu.style.left = `${Math.max(8, Math.min(at.right, innerWidth - 8) - menu.offsetWidth)}px`;
  if (at.bottom + 4 + menu.offsetHeight > innerHeight - 8) menu.style.top = `${Math.max(8, at.top - 4 - menu.offsetHeight)}px`; // no room below the button
  menu.querySelector('button').focus({ focusVisible: e.detail === 0 });
} });
const adminTable = (heads, rows, name = '') => h('table', { class: `ent-table ${name}` }, h('thead', {}, h('tr', {}, heads.map((x) => h('th', {}, x)))), h('tbody', {}, rows));

// Who we are + how we sell
let workspaceDraft = null; // typed and not saved (no network): shown again, and tried again, each time the panel is drawn
let workspaceBase = null;  // what the team had when that was typed
async function workspacePanel() {
  const ws = await call('workspace:get');
  const was = { companyProfile: ws.companyProfile, knowledge: ws.knowledge };
  const profile = h('textarea', { rows: 5, value: workspaceDraft?.companyProfile ?? ws.companyProfile, placeholder: 'Who we are, what we sell, who buys it, our pricing. Claude reads this on every call.' });
  const knowledge = h('textarea', { rows: 8, value: workspaceDraft?.knowledge ?? ws.knowledge, placeholder: 'Leave empty to use the built-in Synapse closing playbook (sell the dream outcome, meeting math, in-house hire comparison).' });
  const saved = h('span', { class: 'saved' });
  const save = debounce(async () => {
    // Only the text that was edited: the other one may have been changed elsewhere since this page was drawn.
    const patch = Object.fromEntries(Object.entries(boxes).filter(([k, box]) => !held.has(k) && box.value !== was[k]).map(([k, box]) => [k, box.value]));
    if (!Object.keys(patch).length) { workspaceDraft = kept(); return; }
    workspaceDraft = { ...kept(), ...patch }; workspaceBase = { ...was, ...Object.fromEntries([...held].map((k) => [k, workspaceBase[k]])) };
    const r = await call('workspace:save', patch).catch(() => ({ ok: false, error: 'Not saved. Check your connection, then open this page again.' }));
    if (r === false || r?.ok === false) { saved.textContent = 'Not saved'; flashError(r ? r.error : 'Only the admin can change this.'); return; }
    Object.assign(was, patch); workspaceDraft = kept();
    saved.textContent = ws.shared ? 'Saved for the team' : 'Saved'; setTimeout(() => { saved.textContent = ''; }, 1600); }, 600);
  // Changed by somebody else since: shown, but not written over their text until you type in that box or choose.
  const boxes = { companyProfile: profile, knowledge };
  const held = new Set(Object.keys(workspaceDraft || {}).filter((k) => (workspaceBase[k] || '').trim() !== was[k]));
  const kept = () => (held.size ? Object.fromEntries([...held].map((k) => [k, boxes[k].value])) : null);
  const stale = h('div', { class: 'banner warn', hidden: !held.size },
    h('span', { class: 'grow' }, `${held.size > 1 ? 'This' : held.has('knowledge') ? 'The sales playbook' : 'The company profile'} was changed somewhere else after you typed here, and your text was not saved. Type there to save yours over it.`),
    h('button', { class: 'btn', onclick: () => { for (const k of held) boxes[k].value = was[k]; held.clear(); workspaceDraft = null; stale.hidden = true; save(); } }, 'Use the team’s text'));
  const typed = (k) => { held.delete(k); stale.hidden = !held.size; save(); };
  if (workspaceDraft) save();
  for (const [k, box] of Object.entries(boxes)) box.addEventListener('input', () => typed(k));
  return h('div', { class: 'panel' }, h('div', { class: 'section-head' }, h('h3', {}, 'Who we are and how we sell'), saved), stale,
    field('Company profile', profile, ws.shared ? 'Shared with the team.' : 'Saved on this computer until you sign in.'),
    field('Sales playbook', knowledge, ws.knowledge ? 'Shared with the team. Cue coaches and grades calls against it.' : 'No playbook yet. Paste how your team sells (offer, prices, objections) and Cue will coach against it.'),
    !ws.knowledge && ws.bundledKnowledge ? h('div', { class: 'row', style: 'margin:-4px 0 12px' }, h('button', { class: 'link-btn', onclick: () => { knowledge.value = ws.bundledKnowledge; typed('knowledge'); } }, 'Copy the built-in playbook here to edit it')) : null);
}

// The team's keys, and this computer's own (the dialer and the deck maker).
async function adminKeysPanel() {
  const s = await call('settings:get');
  const saveSetting = (patch) => call('settings:save', patch);
  const keyInput = (k, placeholder) => h('input', { type: 'password', value: s[k], placeholder, autocomplete: 'off', spellcheck: 'false',
    onfocus: (e) => { if (e.target.value.startsWith('••••')) e.target.value = ''; },
    onchange: (e) => { const v = e.target.value.trim(); if (v) saveSetting({ [k]: v }); } });
  return keysPanel(s, keyInput, saveSetting, h('div', { class: 'test-out' }));
}

// ---------------------------------------------------------------------------
// API keys: one set for the whole team, managed by the admin
// ---------------------------------------------------------------------------

async function keysPanel(s, keyInput, save, out) {
  const k = await call('keys:state');
  const test = h('button', { class: 'btn allow', onclick: async (e) => {
    e.target.disabled = true; out.textContent = 'Testing…';
    const r = await call('settings:test');
    e.target.disabled = false;
    if (!r || r.ok === false) { out.textContent = r?.error || 'Couldn’t test the keys.'; return; }
    const line = (name, v) => h('div', {}, `${name}: `, v === 'untested' ? h('span', {}, 'saved for the team (it can only be tested in the Cue app)') : h('span', { class: v === 'ok' ? 'ok' : 'bad' }, v === 'ok' ? 'working' : v));
    out.replaceChildren(line('ElevenLabs', r.elevenlabs), line('Anthropic', r.anthropic));
  } }, 'Test keys');

  if (!k.signedIn) {
    return h('div', { class: 'panel' }, h('h3', {}, 'Keys (this computer)'),
      setRow('ElevenLabs API key', 'Sign in to use the team’s keys instead.', keyInput('elevenlabsKey', 'xi-…')),
      setRow('Anthropic API key', null, keyInput('anthropicKey', 'sk-ant-…')),
      setRow('Test', out, test));
  }
  if (!k.isAdmin) {
    return h('div', { class: 'panel' }, h('h3', {}, 'Keys'),
      setRow('ElevenLabs and Anthropic', [k.source === 'team' ? 'Cue uses the team’s ElevenLabs and Anthropic keys, managed by your admin. Nothing to set up here.'
        : k.computerPending ? 'This computer is waiting for your admin to approve it. The team’s keys show up here as soon as they do. Nothing to paste.'
          : 'Your admin hasn’t added the team keys yet.', out], test));
  }
  const testRow = h('div', { class: 'row', style: 'margin-bottom:12px' }, test, out);
  const status = h('span', { class: 'saved' });
  const teamKey = (f, placeholder) => h('input', { type: 'password', value: k[f], placeholder, autocomplete: 'off', spellcheck: 'false',
    onfocus: (e) => { if (e.target.value.startsWith('••••')) e.target.value = ''; },
    onchange: async (e) => {
      const v = e.target.value.trim();
      if (!v) return;
      status.textContent = 'Saving…';
      const r = await call('keys:saveTeam', { [f]: v });
      status.textContent = r.ok ? 'Saved for the whole team' : r.error;
      setTimeout(() => { status.textContent = ''; }, 2500);
    } });
  return h('div', { class: 'panel' },
    h('div', { class: 'section-head' }, h('h3', {}, 'Team keys'), status),
    h('p', { class: 'hint' }, 'Everyone on the team uses these. Only admins can change them.'),
    field('ElevenLabs API key', teamKey('elevenlabsKey', 'xi-…'), 'Live transcription for both sides of every call.'),
    field('Anthropic API key', teamKey('anthropicKey', 'sk-ant-…'), 'Live cues, objection detection, notes and the preset generator.'),
    field('Model', h('select', { onchange: async (e) => { const r = await call('keys:saveTeam', { model: e.target.value }); status.textContent = r.ok ? 'Saved for the whole team' : r.error; } },
      Object.entries(info.models || {}).map(([id, m]) => h('option', { value: id, selected: id === k.model }, m.label))),
      'Opus judges best. Sonnet is faster at half the price. Haiku is fastest and far cheaper; try it if cues feel slow. Some jobs pick their own model. Ask Cue uses Haiku for a simple lookup, Opus for a harder question about one call, and Sonnet, which can ask Opus, for the rest. Call titles and company names always use Haiku.'),
    testRow,
    WEB ? null : dialerKey(keyInput),
    WEB ? null : deckMaker(s, keyInput, save));
}

// A Check button always answers: a request that fails shows why and the button comes back.
const checkFailed = (e) => ({ ok: false, error: `Could not check: ${String(e && e.message || e).slice(0, 120)}` });

// The dialer's key, kept on this computer only (the one that writes the pre-call briefs).
// With it, each brief also reads our caller's phone call with the prospect. Cue only reads.
function dialerKey(keyInput) {
  const out = h('span', { class: 'saved' });
  const check = h('button', { class: 'btn', onclick: async () => {
    check.disabled = true; out.textContent = 'Checking…';
    const r = await call('callcloud:check').catch(checkFailed);
    check.disabled = false;
    out.textContent = r.ok ? `Connected${r.workspace ? ` to ${r.workspace}` : ''}. Briefs will include the setter’s call from the next run.` : r.error;
  } }, 'Check');
  return h('div', { class: 'part' },
    h('h3', {}, 'Dialer (this computer)'),
    field('CallCloud API key', keyInput('callcloudKey', 'ccp_…'),
      'Lets each pre-call brief read our caller’s phone call with the prospect: what they said, who decides, their own words. Make a key in CallCloud under Settings, Developers, New key, and paste it here. Cue only reads calls; it never changes anything in CallCloud.'),
    h('div', { class: 'row' }, check, out));
}

// The deck maker's address and key, kept on this computer only (the one that writes the
// briefs). With them, each brief links to a copy of the deck with the prospect's name on it.
function deckMaker(s, keyInput, saveSetting) {
  const out = h('span', { class: 'saved' });
  const check = h('button', { class: 'btn', onclick: async () => {
    check.disabled = true; out.textContent = 'Checking…';
    const r = await call('deck:check').catch(checkFailed);
    check.disabled = false;
    out.textContent = r.ok ? `Connected${r.master ? `: it copies “${r.master}”` : ''}. Briefs get a Deck button from the next run.` : r.error;
  } }, 'Check');
  const address = h('input', { type: 'text', value: s.deckMakerUrl || '', placeholder: 'https://script.google.com/macros/s/…/exec', autocomplete: 'off', spellcheck: 'false',
    onchange: (e) => saveSetting({ deckMakerUrl: e.target.value.trim() }) });
  return h('div', { class: 'part' },
    h('h3', {}, 'Deck maker (this computer)'),
    field('Web app address', address,
      'Makes a copy of the pay-per-meeting deck for each prospect, with their name on the cover, and puts the link in their brief. It is a small Google script you deploy once; this is the address Google gives it.'),
    field('Key', keyInput('deckMakerKey', 'shown when you run setUp'), 'The key the script shows when you run setUp. Cue sends it with every request, and only to that address.'),
    h('div', { class: 'row' }, check, out));
}

// Admin: who's on the team.
// Admin: connect Google once and every teammate's calendar comes with it.
async function teamCalendarPanel() {
  const st = await call('teamcal:status');
  const err = h('div', { class: 'form-error' });
  const connect = h('button', { class: `btn ${st.connected ? '' : 'primary'}`, disabled: !st.available, onclick: async (e) => {
    e.target.disabled = true; e.target.textContent = 'Waiting for Google…'; err.textContent = '';
    const r = await call('teamcal:connect');
    if (!r.ok) { err.textContent = r.error; e.target.disabled = false; e.target.textContent = 'Connect team calendars'; return; }
    renderView();
  } }, st.connected ? 'Reconnect' : 'Connect team calendars');
  return h('div', { class: 'panel' }, h('h3', {}, 'Team calendars'),
    h('p', { class: 'hint' }, st.connected
      ? `Connected through ${st.by}. Every teammate’s meetings sync every 5 minutes while your Cue is open. Each person only sees their own; you see everyone’s.`
      : 'Sign in with Google once as the admin. Cue then reads the calendar of everyone on the team, so nobody else has to set anything up.'),
    st.connected && st.error ? h('div', { class: 'banner warn', style: 'margin-bottom:10px' }, st.error) : null,
    st.connected ? h('ul', { class: 'members' }, (st.members || []).map((m) => h('li', {},
      avatar(m.name || m.email, true),
      h('span', { class: 'grow' }, h('b', {}, m.name), h('span', {}, ` ${m.email}`)),
      m.error ? h('span', { class: 'chip bad', title: m.error }, 'Not shared') : m.count != null ? h('span', { class: 'chip' }, `${m.count} meetings`) : h('span', { class: 'chip' }, 'Waiting')))) : null,
    h('div', { class: 'row' }, connect,
      st.connected ? WEB ? null : h('button', { class: 'btn', onclick: async (e) => { e.target.textContent = 'Syncing…'; await call('teamcal:sync'); renderView(); } }, 'Sync now') : null,
      st.connected ? h('span', { class: 'saved' }, `Last sync ${agoText(st.lastSyncAt, 'not yet')}`) : null,
      st.connected && !WEB ? h('button', { class: 'link-btn danger', onclick: async () => { if (await askFirst({ title: 'Disconnect team calendars for everyone?', confirm: 'Disconnect', danger: true })) { await call('teamcal:disconnect'); renderView(); } } }, 'Disconnect') : null),
    st.available ? null : h('div', { class: 'hint' }, st.webOnly ? 'Connect or reconnect team calendars from the Cue desktop app.' : 'This build has no Google sign-in set up.'),
    err);
}

// Plays a scripted call through the real pipeline so every part of Cue can be
// tried without a real prospect: the "Call detected" card, the widget, AI cues,
// objections, coach tips, talk time, live notes, "Meeting over?" and the notes.
async function simulatorPanel() {
  if (WEB) return h('div', { class: 'panel' }, h('h3', {}, 'Simulator'), h('div', { class: 'hint' }, 'Run the simulator from the Cue desktop app: it drives the call widget on your screen.'));
  const scripts = await call('sim:scripts');
  const presets = await call('presets:get');
  let pick = scripts[0]?.id || 'custom';
  const scriptSel = h('select', { onchange: (e) => { pick = e.target.value; custom.hidden = pick !== 'custom'; syncPreset(); } },
    scripts.map((x) => h('option', { value: x.id }, `${x.name} (${x.lines} lines)`)), h('option', { value: 'custom' }, 'Paste my own script…'));
  const custom = h('textarea', { rows: 6, hidden: true, placeholder: 'REP: Thanks for jumping on, how do you find new customers today?\nMark: Mostly referrals.\nREP: …' });
  const presetSel = h('select', {}, h('option', { value: '' }, 'Best fit for the script'), presets.map((p) => h('option', { value: p.id }, p.name)));
  const syncPreset = () => { if (pick === 'notes') presetSel.value = (presets.find((p) => p.kind === 'notes') || {}).id || ''; };
  const speed = h('select', {}, [[1, 'Real time'], [2, '2× faster'], [4, '4× faster'], [8, '8× faster']].map(([v, l]) => h('option', { value: v, selected: v === 2 }, l)));
  const opt = (checked, title, desc) => { const box = h('input', { type: 'checkbox', checked }); return [box, h('label', { class: 'toggle' }, box, h('span', { class: 'tx' }, h('b', {}, title), h('span', {}, desc)))]; };
  const [detect, detectRow] = opt(true, 'Start with the “Call detected” card', 'Like when a Meet or Zoom call opens. Click Start on the card to begin.');
  const [leave, leaveRow] = opt(true, 'End with the other side leaving', 'Cue asks “Meeting over?” the moment they leave, then writes the notes.');
  const [visible, visibleRow] = opt(false, 'Show it on Live', 'Teammates see it glow on their Live tab (titled “Simulation · …”) and can watch along. Off: only you see it, and the notes land in My notes.');
  const status = h('div', { class: 'test-out' });
  const run = h('button', { class: 'btn primary', onclick: async () => {
    status.textContent = '';
    run.disabled = true;
    const r = await call('sim:start', { scriptId: pick === 'custom' ? null : pick, custom: pick === 'custom' ? custom.value : null, presetId: presetSel.value || null, speed: Number(speed.value), detect: detect.checked, endBy: leave.checked ? 'leave' : 'auto', visible: visible.checked });
    run.disabled = false;
    if (!r.ok) { status.textContent = r.error; return; }
    status.replaceChildren(
      h('span', {}, r.waiting ? 'The “Call detected” card is on your screen. Click Start on it. ' : 'Running. The widget is on your screen. '),
      visible.checked ? h('button', { class: 'link-btn', onclick: () => go({ view: 'watch' }) }, 'Watch it on Live') : null);
  } }, 'Run simulation');
  return h('div', { class: 'panel' }, h('h3', {}, 'Simulator'),
    h('p', { class: 'hint' }, 'Plays a scripted call through the real Cue: the call card, AI cues and objections, coach tips and talk time, live notes, “Meeting over?” and the finished notes. It uses the team’s AI keys like a real call (a few cents a run). Delete the call afterwards if you don’t want it.'),
    field('Script', scriptSel), custom,
    h('div', { class: 'grid-2' }, field('Preset', presetSel), field('Speed', speed)),
    detectRow, leaveRow, visibleRow,
    h('div', { class: 'row', style: 'margin:6px 0 4px;gap:12px' }, run, h('button', { class: 'btn', onclick: () => call('call:stop') }, 'End the running call')),
    status);
}

// Admin → Names from your records: where Cue learns how people and companies
// are spelled (Salesforce bookings, Slack booking posts, Drive call lists).
const SLACK_MANIFEST = {
  display_information: { name: 'Cue', description: 'Reads booking posts so Cue spells names right in call notes.' },
  features: { bot_user: { display_name: 'Cue', always_online: false } },
  oauth_config: { scopes: { bot: ['channels:read', 'channels:history', 'channels:join', 'groups:read', 'groups:history', 'users:read'] } },
  settings: { org_deploy_enabled: false, socket_mode_enabled: false, token_rotation_enabled: false },
};
async function contextPanel() {
  if (WEB) return h('div', { class: 'panel' }, h('h3', {}, 'Names from your records'), h('div', { class: 'hint' }, 'Set up from the Cue desktop app.'));
  const st = await call('context:status');
  const row = (name, ok, text, extra) => h('div', { class: 'ctx-row' }, h('span', { class: `dot ${ok === true ? 'ok' : ok === false ? 'bad' : ''}` }), h('b', {}, name), h('span', { class: 'grow' }, text), extra || null);
  const s = st.synced || {};
  const line = (src) => (s[src]?.error ? `Last sync failed: ${s[src].error}${s[src].worked ? ` (last worked ${agoText(s[src].worked)})` : ''}` : `${(st.counts[src] || 0).toLocaleString()} names · synced ${agoText(s[src]?.at)}`);
  const out = h('div', { class: 'test-out' });
  const token = h('input', { type: 'password', class: 'input', placeholder: 'xoxb-…', autocomplete: 'off', style: 'flex:1' });
  const slackBox = h('div', { class: 'ctx-slack', hidden: true },
    h('ol', { class: 'cal-steps' },
      h('li', {}, h('a', { href: `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(SLACK_MANIFEST))}`, target: '_blank', rel: 'noopener' }, 'Create the Cue app in Slack'), ' (opens Slack with everything filled in), then click ', h('b', {}, 'Create'), '.'),
      h('li', {}, 'Click ', h('b', {}, 'Install to Workspace'), ' and allow it.'),
      h('li', {}, 'Copy the ', h('b', {}, 'Bot User OAuth Token'), ' (starts with xoxb-) and paste it here. Private channels: invite @Cue to them.')),
    h('div', { class: 'row', style: 'gap:8px' }, token, h('button', { class: 'btn primary', onclick: async (e) => {
      e.target.disabled = true; out.textContent = 'Checking…';
      const r = await call('context:slackToken', token.value);
      e.target.disabled = false;
      out.textContent = r.ok ? 'Slack connected. Reading the channels now.' : r.error;
      if (r.ok) setTimeout(renderView, 1500);
    } }, 'Connect')));
  return h('div', { class: 'panel' },
    h('div', { class: 'section-head' }, h('h3', {}, 'Names from your records'),
      h('button', { class: 'btn', disabled: st.running, onclick: async (e) => { e.target.disabled = true; e.target.textContent = 'Syncing…'; await call('context:sync'); setTimeout(renderView, 4000); } }, st.running ? 'Syncing…' : 'Sync now')),
    h('p', { class: 'hint' }, 'Cue checks call notes against these, so people and companies are spelled right (Salesforce bookings, Slack booking posts, the callers’ contact lists). Your Mac refreshes them every 6 hours; Grant and Christian’s notes use them too.'),
    row('Salesforce', st.salesforce ? !s.salesforce?.error : false, st.salesforce ? line('salesforce') : 'The Salesforce CLI (sf) isn’t on this Mac.'),
    row('Slack', st.slack ? !s.slack?.error : null, st.slack ? line('slack') : 'Not connected yet.',
      st.slack ? h('button', { class: 'link-btn danger', onclick: async () => { if (!await askFirst({ title: 'Disconnect Slack?', words: 'Cue stops reading booking posts.', confirm: 'Disconnect', danger: true })) return; await call('context:slackToken', ''); renderView(); } }, 'Disconnect')
        : h('button', { class: 'btn', onclick: () => { slackBox.hidden = !slackBox.hidden; } }, 'Connect Slack')),
    slackBox, out,
    row('Google Drive', st.drive ? !s.drive?.error : false, st.drive ? line('drive') : 'Google Drive for desktop isn’t mirroring “Client Data Exports” on this Mac.'));
}

// Admin → Clients: Cue for clients (a note taker). Invite people at a client;
// each gets a personal code. They only ever see their own calls; the team sees
// everything they record (in the Clients space).
const orgKeyOf = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim().split(/\s+/)[0] || '';
// Their own link: the download page greets them and shows only their steps. It lets nobody in; the sign-in does that.
const inviteLink = (kind, name) => `https://cue.synapsemfg.com/download/#${kind}${firstName(name) ? `=${encodeURIComponent(firstName(name))}` : ''}`;
const ourAddress = (email) => /@synapsemfg\.com$/i.test(email); // Google's list shows only these after Continue with Google
const teamLink = (m) => inviteLink(ourAddress(m.email) ? 'team' : 'partner', m.name);
function inviteText({ name, email, code }) {
  return [`Hi ${String(name || '').split(' ')[0] || 'there'},`, '',
    'You’re set up on Cue, the meeting note taker we use at Synapse. It records your calls and writes the notes for you, and your Synapse team sees them too.', '',
    `1. Open your invite and download Cue: ${inviteLink('client', name)}`,
    '2. Install it (the page shows what to click if your computer warns you)',
    `3. Sign in with ${email} and this code: ${code}`, '', 'Thanks!'].join('\n');
}
// For a teammate: there is no code, only the Google account with this address gets in.
function teamInviteText({ name, email }) {
  return [`Hi ${String(name || '').split(' ')[0] || 'there'},`, '',
    'You’re invited to Cue, the app we use at Synapse to record meetings and write the notes.', '',
    `1. Open your invite and download Cue: ${teamLink({ name, email })}`,
    '2. Install it (the page shows what to click if your computer warns you)',
    `3. Click ${ourAddress(email) ? 'Continue with Google' : 'Use another Google account'} and choose ${email}. Another account won’t work.`, '', 'Thanks!'].join('\n');
}
// The email, ready to look over: in Gmail as the person signed in to Cue, or to copy. Cue sends nothing itself.
const inviteMailUrl = (to, text) => `https://mail.google.com/mail/?${new URLSearchParams({ ...(authState.user?.email ? { authuser: authState.user.email } : {}), view: 'cm', fs: '1', to, su: 'Your Cue invite', body: text })}`;
// A client's code stays out of that address (browsers keep addresses): the click copies it, to paste into the draft.
const inviteBox = (email, text, link, note, done, code) => h('div', { class: 'invite-box' },
  h('b', {}, `Invite for ${email}`), h('pre', {}, text),
  h('div', { class: 'row', style: 'gap:8px' },
    h('a', { class: 'btn primary', href: inviteMailUrl(email, code ? text.replace(code, '[paste the code here]') : text), target: '_blank', rel: 'noopener', onclick: async () => { if (code) flash((await copyText(code)) ? 'Code copied: paste it into the email' : `Copy failed. The code is ${code}`); }, title: 'Opens a draft in your browser. Nothing is sent until you press Send there.' }, 'Open in Gmail'),
    h('button', { class: 'btn', onclick: async (e) => { e.target.textContent = (await copyText(text)) ? 'Copied' : 'Copy failed'; } }, 'Copy message'),
    h('button', { class: 'btn', title: 'Their own page with the download and the steps. It lets nobody else in.', onclick: async (e) => { e.target.textContent = (await copyText(link)) ? 'Copied' : 'Copy failed'; } }, 'Copy link'),
    h('span', { class: 'grow', style: 'font-size:12px;color:var(--text-3)' }, note),
    h('button', { class: 'btn ghost', onclick: done }, 'Done')));
let lastInvite = null; // its code is shown only once: it stays on the page, whatever redraws it, until Done
async function clientsPanel() {
  const data = await call('clients:list');
  const out = h('div', { class: 'test-out' });
  const name = h('input', { type: 'text', class: 'input', placeholder: 'Name' });
  const email = h('input', { type: 'email', class: 'input', placeholder: 'name@client.com' });
  const orgs = [...new Set(data.orgs.map((o) => o.name))];   // companies already invited (the list lives in the database, not in the app)
  const company = h('input', { type: 'text', class: 'input', placeholder: 'Company', list: 'client-orgs' });
  const showInvite = (r, who) => {
    lastInvite = { r, who };
    const text = inviteText({ name: who.name, email: r.email, code: r.code });
    out.replaceChildren(inviteBox(r.email, text, inviteLink('client', who.name), 'Open in Gmail also copies the code: paste it where the email says, then press Send. The code is shown only now.', () => { lastInvite = null; out.replaceChildren(); }, r.code));
  };
  if (lastInvite) showInvite(lastInvite.r, lastInvite.who);
  const byOrg = new Map();
  for (const u of data.users) { if (!byOrg.has(u.org_key)) byOrg.set(u.org_key, []); byOrg.get(u.org_key).push(u); }
  const orgName = (k) => data.orgs.find((o) => o.key === k)?.name || k;
  return h('div', { class: 'panel' }, h('h3', {}, 'Clients'),
    h('p', { class: 'hint' }, 'Cue for clients is a note taker for people at your clients. They record their own calls and get notes; they only ever see their own calls. Everything they record shows up for the team in the Clients space.'),
    h('datalist', { id: 'client-orgs' }, orgs.map((o) => h('option', { value: o }))),
    h('form', { class: 'invite-row', onsubmit: async (e) => {
      e.preventDefault();
      if (!email.value.trim() || !company.value.trim()) { out.textContent = 'Add an email and a company.'; return; }
      const who = { name: name.value.trim(), email: email.value.trim(), orgKey: orgKeyOf(company.value), orgName: company.value.trim() };
      const r = await sendOnce(e.submitter, 'clients:invite', who);
      if (!r.ok) { out.textContent = r.error; return; }
      e.submitter.disabled = false;
      showInvite(r, who); name.value = ''; email.value = '';
    } }, name, email, company, h('button', { class: 'btn', type: 'submit' }, 'Invite')),
    out,
    byOrg.size ? adminTable(['Person', 'Company', 'Last sign-in', ''], [...byOrg.values()].flat().map((u) => h('tr', {},
      personCell(u), h('td', {}, orgName(u.org_key)), h('td', { class: 'dim' }, agoText(u.last_sign_in_at, 'Hasn’t signed in yet')),
      h('td', { class: 'row-btns' }, viewAsButton({ id: u.id, name: u.name || u.email, email: u.email, role: 'client', org: orgName(u.org_key) }),
        moreButton(`More for ${u.name || u.email}`, (btn) => [
          ['Copy invite link', async () => flash((await copyText(inviteLink('client', u.name))) ? 'Invite link copied. They also need their code' : `Copy failed. The link is ${inviteLink('client', u.name)}`)],
          ['New code', async () => { const r = await sendOnce(btn, 'clients:invite', { name: u.name, email: u.email, orgKey: u.org_key, orgName: orgName(u.org_key) }); btn.disabled = false; if (r.ok) showInvite(r, u); else out.textContent = r.error; out.scrollIntoView({ block: 'nearest' }); }],
          'line',
          ['Remove', async () => { if (await askFirst({ title: `Remove ${u.email}?`, words: "They're signed out and can't sign in again. Their recorded calls stay with the team.", confirm: 'Remove', danger: true })) await sendAndRedraw(btn, 'clients:remove', u.email); }, true],
        ]))))) : null);
}

// Admin → Install guide: who can open cue.synapsemfg.com/download.
async function guidePanel() {
  const st = await call('guide:code');
  const out = h('div', { class: 'test-out' });
  const input = h('input', { type: 'text', class: 'input', placeholder: st.set ? 'A code is set. Type a new one to change it' : 'e.g. synapse-clients-2026', autocomplete: 'off', style: 'flex:1' });
  return h('div', { class: 'panel' }, h('h3', {}, 'Install guide'),
    h('div', { class: 'hint', style: 'margin-bottom:10px' }, 'cue.synapsemfg.com/download has the downloads and a step-by-step install guide (including the “Open Anyway” / “Run anyway” warnings). The team signs in to Cue with Google. Clients open the guide with this code; it only opens the guide, not Cue itself.'),
    h('div', { class: 'row', style: 'gap:8px;margin-bottom:8px' }, input,
      h('button', { class: 'btn primary', onclick: async () => { if (!input.value.trim()) return; const r = await call('guide:code', input.value.trim()); out.textContent = r.ok ? `Saved. Clients use: ${input.value.trim()}` : r.error; if (r.ok) input.value = ''; } }, 'Save code'),
      st.set ? h('button', { class: 'link-btn danger', onclick: async () => { if (!await askFirst({ title: 'Turn off client access to the install guide?', confirm: 'Turn off', danger: true })) return; const r = await call('guide:code', ''); say(out, r.ok ? 'Client access turned off.' : r.error, r.ok); } }, 'Turn off') : null),
    h('div', { class: 'row', style: 'gap:8px' }, h('span', { class: 'grow', style: 'font-size:13px;color:var(--text-3)' }, st.set ? 'Client access is on.' : 'No client code yet: only the team can open it.'),
      h('button', { class: 'link-btn', onclick: async () => { out.textContent = (await copyText('https://cue.synapsemfg.com/download')) ? 'Link copied.' : 'Copy failed. The link is https://cue.synapsemfg.com/download'; } }, 'Copy link')),
    out);
}

async function devicesPanel() {
  const [list] = await Promise.all([call('computers:list'), readSignInWays(() => {})]);
  if (!list?.length) throw new Error(NOT_LOADED); // this computer is always on the list
  setWaiting(list);
  const approve = (d) => (e) => sendAndRedraw(e.currentTarget, 'computers:set', { id: d.id, status: 'approved' });
  const nextOnes = teamGoogle ? ' After this, a new computer or browser of theirs waits for your approval, also with Google.' : '';
  const revoke = (d, word, words) => async (e) => {
    const btn = e.currentTarget;
    if (await askFirst({ title: `${word} ${d.name}?`, words, confirm: word, danger: true })) await sendAndRedraw(btn, 'computers:set', { id: d.id, status: 'revoked' });
  };
  const rename = (d) => async (e) => {
    const btn = e.currentTarget;
    const n = await askFirst({ title: 'Name for this computer', confirm: 'Rename', input: d.name });
    if (n && n.trim() && n !== d.name) await sendAndRedraw(btn, 'computers:rename', { id: d.id, name: n.trim() });
  };
  // The desktop Cue tells the team database it is running every 5 minutes (since this version; browsers never do): 15 minutes of nothing = closed or asleep.
  const stopped = (d) => d.status === 'approved' && d.platform !== 'Web' && !d.thisDevice && Date.now() - d.lastSeen > 15 * 60_000;
  const pending = list.filter((d) => d.status === 'pending');
  return h('div', { class: 'panel' },
    pending.length ? h('div', { class: 'part' }, h('div', { class: 'section-head' }, h('h3', {}, 'Waiting for approval'), h('span', { class: 'chip warn' }, pending.length)),
      pending.map((d) => setRow(d.email || d.owner, [d.email ? d.owner : null, d.name, `first seen ${agoText(d.createdAt || d.lastSeen)}`].filter(Boolean).join(' · '), h('div', { class: 'row' },
        h('button', { class: 'btn ghost', onclick: revoke(d, 'Deny', `It will be signed out right away, and can’t open Cue until you approve it.${nextOnes}`) }, 'Deny'),
        h('button', { class: 'btn', onclick: approve(d) }, 'Approve'))))) : null,
    h('div', { class: 'part' }, h('h3', {}, 'Devices'),
      h('p', { class: 'hint' }, teamGoogle
        ? 'A teammate who signs in with Google can use Cue on that computer right away. Revoking a computer signs it out right away, including its Claude connector, and that person’s next computers wait here for your approval. To keep a person out, remove them under People.'
        : 'Cue only opens on computers and browsers you approve. Revoking one signs it out right away, including its Claude connector.'),
      adminTable(['Device', 'Person', 'Status', 'Last seen', ''], list.filter((d) => d.status !== 'pending').map((d) => h('tr', {},
        h('td', {}, h('span', { class: 'dev-cell' }, h('span', { class: 'ico', title: d.platform, html: d.platform === 'Web' ? ICON.globe : ICON.laptop }), h('span', { title: d.name }, d.name, d.thisDevice ? h('small', {}, 'this computer') : null))),
        h('td', { title: d.email }, d.owner),
        h('td', {}, h('span', { class: 'dev-cell' }, d.status === 'approved' ? h('span', { class: 'chip live' }, 'Approved') : h('span', { class: 'chip bad' }, 'Revoked'),
          stopped(d) ? h('span', { class: 'chip bad', title: 'Cue has not checked in for over 15 minutes: it is closed, or the computer is asleep or off.' }, 'Not running') : null)),
        h('td', { class: 'dim' }, agoText(d.lastSeen)),
        h('td', { class: 'row-btns' }, h('button', { class: 'icon-btn', title: 'Rename', 'aria-label': `Rename ${d.name}`, html: ICON.pen, onclick: rename(d) }),
          d.status === 'revoked' ? h('button', { class: 'btn ghost', onclick: approve(d) }, 'Re-approve')
            : d.thisDevice ? null : h('button', { class: 'btn ghost', onclick: revoke(d, 'Revoke', `It will be signed out right away, including its Claude connector.${nextOnes}`) }, 'Revoke')))), 'dev-table')));
}

// How the live coach judges talk time (team-wide; Claude can change it too).
async function coachingPanel() {
  const c = await call('coaching:get');
  const msg = h('span', { class: 'saved' });
  let left = {}; // every field changed since the last save
  const send = debounce(async () => { const patch = left; left = {}; const r = await call('coaching:save', patch); msg.textContent = r.ok ? 'Saved' : r.error; setTimeout(() => { msg.textContent = ''; }, 1500); }, 500);
  const save = (patch) => { left = { ...left, ...patch, ...(patch.talk_targets ? { talk_targets: { ...left.talk_targets, ...patch.talk_targets } } : {}) }; send(); };
  const within = (e, min, max) => Math.max(min, Math.min(max, Number(e.target.value) || 0));
  const num = (val, min, max, onSet) => h('input', { type: 'number', class: 'input coach-num', value: val, min, max, oninput: (e) => onSet(within(e, min, max)), onchange: (e) => { e.target.value = within(e, min, max); } });
  const stages = [['opening', 'Opening'], ['discovery', 'Discovery'], ['pitch', 'Pitch'], ['objection', 'Objection'], ['close', 'Close'], ['wrap_up', 'Wrap-up']];
  return h('div', { class: 'panel' }, h('div', { class: 'section-head' }, h('h3', {}, 'Coaching'), msg),
    h('p', { class: 'hint' }, 'The coach works out which stage the call is in and nudges toward your talk share for that stage, plus monologues, cutting in, questions and pace.'),
    h('div', { class: 'coach-grid' }, stages.map(([id, label]) => h('label', { class: 'coach-cell' }, h('span', {}, label), h('span', { class: 'coach-pct' }, num(c.talk_targets[id], 10, 90, (v) => save({ talk_targets: { [id]: v } })), '%')))),
    h('div', { class: 'coach-grid two' },
      h('label', { class: 'coach-cell' }, h('span', {}, 'Longest monologue'), h('span', { class: 'coach-pct' }, num(c.monologue_seconds, 20, 300, (v) => save({ monologue_seconds: v })), 's')),
      h('label', { class: 'coach-cell' }, h('span', {}, 'In discovery'), h('span', { class: 'coach-pct' }, num(c.discovery_monologue_seconds, 15, 300, (v) => save({ discovery_monologue_seconds: v })), 's')),
      h('label', { class: 'coach-cell' }, h('span', {}, 'Fastest pace'), h('span', { class: 'coach-pct' }, num(c.pace_wpm, 120, 260, (v) => save({ pace_wpm: v })), 'wpm')),
      h('label', { class: 'coach-cell' }, h('span', {}, 'Time between tips'), h('span', { class: 'coach-pct' }, num(c.nudge_cooldown_seconds, 30, 600, (v) => save({ nudge_cooldown_seconds: v })), 's'))),
    h('label', { class: 'toggle' },
      h('input', { type: 'checkbox', checked: c.prospect_research !== false, onchange: (e) => save({ prospect_research: e.target.checked }) }),
      h('span', { class: 'tx' }, h('b', {}, 'Research the prospect before coaching calls'),
        h('span', {}, 'A few minutes before the call, Cue reads their website, their brief and the team’s past calls with them. The call stays the preset’s: Cue words each beat for them, sets aside beats that clearly don’t fit, and may add one or two beats for that call only. The rep can bring a beat back or set one aside.'))));
}

async function shareDomainPanel() {
  const base = await call('share:base');
  const input = h('input', { type: 'text', class: 'input', value: base, spellcheck: 'false', style: 'flex:1' });
  const msg = h('span', { class: 'saved' });
  return h('div', { class: 'panel' }, h('h3', {}, 'Share links'),
    h('p', { class: 'hint' }, 'Links look like this address + /notes/<long id>. Change it to https://ops.synapsemfg.com once the ops dashboard forwards /notes. Existing links switch over too.'),
    h('div', { class: 'row' }, input, h('button', { class: 'btn', onclick: async () => {
      const r = await call('share:setBase', input.value);
      msg.textContent = r.ok ? 'Saved' : r.error; if (r.ok) input.value = r.base;
    } }, 'Save'), msg));
}

// Name, and the email under it, in Admin's tables.
const personCell = (p, you) => h('td', {}, h('span', { class: 'person-cell' }, h('b', {}, p.name || p.email, you ? h('span', {}, ' (you)') : null), p.name ? h('small', {}, p.email) : null));
async function adminPanel() {
  const [members, devices] = await Promise.all([call('team:list'), call('computers:list').catch(() => []), readSignInWays(() => {})]);
  if (!members?.length) throw new Error(NOT_LOADED); // the admin is always on the list
  const lastSeen = (m) => Math.max(0, ...(devices || []).filter((d) => d.email && d.email.toLowerCase() === m.email.toLowerCase()).map((d) => d.lastSeen || 0));
  const err = h('div', { class: 'form-error' });
  const name = h('input', { type: 'text', placeholder: 'Name', class: 'input' });
  const email = h('input', { type: 'text', placeholder: 'name@synapsemfg.com', class: 'input', spellcheck: 'false' });
  const role = h('select', { class: 'input' }, h('option', { value: 'member' }, 'Member'), h('option', { value: 'admin' }, 'Admin'));
  const pin = h('input', { id: 'team-pin', type: 'password', inputmode: 'numeric', placeholder: 'New PIN', class: 'input pin-input', maxlength: '12' });
  const pinMsg = h('span', { class: 'saved' });
  const invited = teamInvite && members.find((m) => m.email.toLowerCase() === teamInvite);
  return h('div', { class: 'panel' }, h('h3', {}, 'Team'),
    h('p', { class: 'hint' }, 'Invite a teammate by email. They sign in with that Google account and see every team call that isn’t private. For somebody at a client, use Clients below.'),
    h('form', { class: 'row add-member', onsubmit: async (e) => {
      e.preventDefault(); err.textContent = '';
      if (!name.value.trim() || !/^\S+@\S+\.\S+$/.test(email.value.trim())) { err.textContent = 'Enter a name and an email.'; return; }
      const to = email.value.trim().toLowerCase();
      // Already on the list: setMember would write over their name and role.
      const there = members.find((m) => m.email.toLowerCase() === to);
      if (there) { err.textContent = `${there.name || to} is already on the list. To invite them again, use the three dots next to their name.`; return; }
      const r = await sendOnce(e.submitter, 'team:setMember', { email: to, name: name.value.trim(), role: role.value });
      if (!r.ok) { err.textContent = r.error; return; }
      teamInvite = to;
      document.activeElement.blur(); // a part somebody types in is not drawn again
      renderView();
    } }, name, email, role, h('button', { class: 'btn', type: 'submit' }, 'Invite')),
    err,
    invited ? inviteBox(invited.email, teamInviteText(invited), teamLink(invited), 'They’re on the list. Press Send in Gmail to tell them.', () => { teamInvite = null; renderView(); }) : null,
    adminTable(['Person', 'Role', 'Last active', ''], members.map((m) => {
      const you = m.email === authState.user?.email;
      return h('tr', {}, personCell(m, you), h('td', {}, h('span', { class: 'chip' }, m.role === 'admin' ? 'Admin' : 'Member')),
        h('td', { class: 'dim' }, m.joinedAt ? agoText(lastSeen(m), 'Signed in') : 'Not signed in yet'),
        h('td', { class: 'row-btns' }, viewAsButton({ id: m.id, name: m.name, email: m.email, role: m.role }),
          you ? null : moreButton(`More for ${m.name || m.email}`, (btn) => [['Email invite', () => { teamInvite = m.email.toLowerCase(); renderView(); }], ['Copy invite link', async () => flash((await copyText(teamLink(m))) ? 'Invite link copied' : `Copy failed. The link is ${teamLink(m)}`)], 'line', ['Remove', async () => {
            if (await askFirst({ title: `Remove ${m.name || m.email} from the team?`, words: 'Their calls stay; they lose access.', confirm: 'Remove', danger: true })) await sendAndRedraw(btn, 'team:removeMember', m.email);
          }, true]])));
    })),
    waitingLine(),
    teamGoogle && !teamPin ? null : h('form', { class: 'row pin-row', onsubmit: async (e) => {
      e.preventDefault();
      if (!/^\d{6,12}$/.test(pin.value)) { pinMsg.textContent = 'Use 6 to 12 digits.'; return; }
      const btn = e.submitter;
      if (!await askFirst({ title: 'Change the team PIN?', words: teamGoogle ? 'Everyone else is signed out. They sign back in with Google, or with the new PIN on an older version of Cue. Tell the team first.' : 'Everyone else is signed out and signs back in with the new PIN. Tell the team first.', confirm: 'Change PIN' })) return;
      const r = await sendOnce(btn, 'team:setPin', pin.value);
      btn.disabled = false;
      say(pinMsg, r.ok ? 'PIN changed. Tell the team.' : r.error, r.ok); pin.value = '';
    } }, h('label', { class: 'lbl', for: 'team-pin' }, teamGoogle ? 'Team PIN (older versions of Cue)' : 'Team PIN'), pin, h('button', { class: 'btn', type: 'submit' }, 'Change PIN'), pinMsg));
}
let teamInvite = null; // the teammate whose invite is on the page, until Done

// ---------------------------------------------------------------------------
// Folders (sidebar tree + folder page), Granola style
// ---------------------------------------------------------------------------

let foldersCache = [];
let spacesCache = [];
let addingFolder = null;      // {parent: folderId|null, space: 'mine'|'team'|spaceId} while typing a new name
let addingSpace = false;
let renamingFolder = null;    // folder id being renamed inline
let renamingSpace = null;
let menuFor = null;           // 'f:<id>' or 's:<id>' whose ⋯ menu is open
let dragging = null;          // {kind: 'folder'|'call', id}
const collapsed = new Set((() => { try { return JSON.parse(localStorage.getItem('cue-folders-collapsed') || '[]'); } catch { return []; } })());
const saveCollapsed = () => { try { localStorage.setItem('cue-folders-collapsed', JSON.stringify([...collapsed])); } catch {} };

const descendants = (id) => { const out = []; const walk = (x) => { for (const k of foldersCache.filter((f) => f.parentId === x)) { out.push(k.id); walk(k.id); } }; walk(id); return out; };
const folderPath = (id) => { const parts = []; let f = foldersCache.find((x) => x.id === id); while (f) { parts.unshift(f.name); f = foldersCache.find((x) => x.id === f.parentId); } return parts.join(' › '); };
// Which space a folder lives in: private folders are "My notes".
const spaceOf = (f) => (f.private ? 'mine' : f.spaceId && spacesCache.some((s) => s.id === f.spaceId) ? f.spaceId : 'team');
const topFolders = (space) => foldersCache.filter((f) => spaceOf(f) === space && (!f.parentId || !foldersCache.some((p) => p.id === f.parentId)));

function folderIcon(f, size = 16) {
  return cueIcon(f.icon, size) || h('span', { class: 'folder-ico', html: ICON.folder });
}

// Notion-style icon picker (icon-picker.js), anchored to the clicked icon.
const saveFolderIcon = (f) => (icon) => call('folders:update', { id: f.id, patch: { icon } }).then(() => { renderFolders(); if (route.view === 'folder' && route.id === f.id) renderFolder(f.id); });
const saveSpaceIcon = (sp) => (icon) => call('spaces:update', { id: sp.id, patch: { icon } }).then(() => { renderFolders(); if (route.view === 'space' && route.id === sp.id) renderSpace(sp.id); });
function pickIconFor(key, value, save) {
  const anchor = document.querySelector(`[data-icon-for="${key}"]`);
  if (anchor) openIconPicker(anchor, { value, onPick: save });
}

const menuItem = (label, fn, danger) => h('button', { class: danger ? 'danger' : '', type: 'button', onclick: (e) => { e.stopPropagation(); menuFor = null; fn(); e.currentTarget.closest('.folder-wrap > .pop')?.remove(); } }, label);

const deleteFolderQuestion = (f) => ({ title: `Delete the folder "${f.name}"?`, words: 'Its calls stay in All calls, and folders inside it move up.', confirm: 'Delete', danger: true });
function folderMenu(f) {
  return h('div', { class: 'pop menu-pop', onclick: (e) => e.stopPropagation() },
    menuItem('Rename', () => { renamingFolder = f.id; renderFolders(); }),
    menuItem('Change icon', () => { pickIconFor(`f:${f.id}`, f.icon, saveFolderIcon(f)); renderFolders(); }),
    menuItem('New folder inside', () => newFolder(spaceOf(f), f.id)),
    f.parentId ? menuItem('Move out of its folder', async () => { const r = await call('folders:update', { id: f.id, patch: { parentId: null } }); if (!r.ok) flashError(r.error); renderFolders(); }) : null,
    spaceOf(f) !== 'mine' ? menuItem('Move to My notes (private)', async () => { const r = await call('folders:toSpace', { id: f.id, target: 'mine' }); if (!r.ok) flashError(r.error); renderFolders(); }) : null,
    spaceOf(f) !== 'team' ? menuItem('Move to Team', async () => { const r = await call('folders:toSpace', { id: f.id, target: 'team' }); if (!r.ok) flashError(r.error); renderFolders(); }) : null,
    ...spacesCache.filter((sp) => spaceOf(f) !== sp.id).map((sp) => menuItem(`Move to ${sp.name}`, async () => { const r = await call('folders:toSpace', { id: f.id, target: sp.id }); if (!r.ok) flashError(r.error); renderFolders(); })),
    h('hr'),
    menuItem('Delete', async () => {
      if (!await askFirst(deleteFolderQuestion(f))) return;
      const r = await call('folders:delete', f.id); if (r?.ok === false) return flashError(r.error);
      if (route.view === 'folder' && route.id === f.id) go({ view: 'home' }); else renderFolders();
    }, true));
}

// A new folder's name is typed in the side menu, so everything above that place opens, and on a phone the menu itself.
function newFolder(space, parent = null) {
  addingFolder = { parent, space };
  for (let id = parent; id; id = foldersCache.find((x) => x.id === id)?.parentId) collapsed.delete(id);
  collapsed.delete(`s:${space}`); collapsed.delete('spaces'); saveCollapsed();
  if (WEB && matchMedia('(max-width: 820px)').matches) showSideMenu(true);
  renderFolders();
}
function spaceMenu(sp) {
  const custom = sp.id !== 'mine' && sp.id !== 'team';
  return h('div', { class: 'pop menu-pop', onclick: (e) => e.stopPropagation() },
    menuItem('New folder', () => newFolder(sp.id)),
    custom ? menuItem('Rename', () => { renamingSpace = sp.id; renderFolders(); }) : null,
    custom ? menuItem('Change icon', () => { pickIconFor(`s:${sp.id}`, sp.icon, saveSpaceIcon(sp)); renderFolders(); }) : null,
    custom ? h('hr') : null,
    custom ? menuItem('Delete space', async () => {
      if (!await askFirst({ title: `Delete the space "${sp.name}"?`, words: 'Its folders move to Team.', confirm: 'Delete', danger: true })) return;
      const r = await call('spaces:delete', sp.id); if (r?.ok === false) return flashError(r.error);
      if (route.view === 'space' && route.id === sp.id) go({ view: 'home' }); else renderFolders();
    }, true) : null);
}

// Drop targets.
async function dropOnFolder(targetId) {
  const d = dragging; dragging = null;
  if (!d) return;
  if (d.kind === 'call') {
    for (const cid of d.ids || [d.id]) { const r = await call('calls:move', { id: cid, folderId: targetId }); if (!r.ok) { flashError(r.error); break; } }
    clearSelection();
  } else if (d.kind === 'folder') {
    if (d.id === targetId || descendants(d.id).includes(targetId)) return;
    const target = foldersCache.find((x) => x.id === targetId);
    const moving = foldersCache.find((x) => x.id === d.id);
    if (target && moving && spaceOf(target) !== spaceOf(moving)) {
      const r1 = await call('folders:toSpace', { id: d.id, target: spaceOf(target) });
      if (!r1.ok) { flashError(r1.error); return; }
    }
    const r = await call('folders:update', { id: d.id, patch: { parentId: targetId } });
    if (!r.ok) flashError(r.error);
    collapsed.delete(targetId); saveCollapsed();
  }
  renderFolders(); renderList();
  if (route.view === 'folder') renderFolder(route.id);
}

async function dropOnSpace(space) {
  const d = dragging; dragging = null;
  if (!d) return;
  if (d.kind === 'folder') {
    const r = await call('folders:toSpace', { id: d.id, target: space });
    if (!r.ok) flashError(r.error);
  } else if (d.kind === 'call' && (space === 'mine' || space === 'team')) {
    for (const cid of d.ids || [d.id]) { const r = await call('calls:visibility', { id: cid, visibility: space === 'mine' ? 'private' : 'team' }); if (!r.ok) { flashError(r.error); break; } }
    clearSelection();
  }
  collapsed.delete(`s:${space}`); saveCollapsed();
  renderFolders(); renderList();
}

function dropZone(el, onDrop, accepts = () => true) {
  el.addEventListener('dragover', (e) => { if (!dragging || !accepts(dragging)) return; e.preventDefault(); el.classList.add('drop'); });
  el.addEventListener('dragleave', () => el.classList.remove('drop'));
  el.addEventListener('drop', (e) => { if (!dragging) return; e.preventDefault(); el.classList.remove('drop'); onDrop(); });
}

function makeDraggable(el, kind, id) {
  el.setAttribute('draggable', 'true');
  el.addEventListener('dragstart', (e) => {
    const ids = kind === 'call' ? dragIds(id) : [id];
    dragging = { kind, id, ids };
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id);
    if (kind === 'call') dragBadge(e, ids.length);
    el.classList.add('dragging');
  });
  el.addEventListener('dragend', () => { el.classList.remove('dragging'); setTimeout(() => { dragging = null; }, 0); });
}

function inlineRename(value, onDone) {
  const input = h('input', { class: 'rename', value, onclick: (e) => e.stopPropagation(),
    onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { e.target.value = value; e.target.blur(); } },
    onblur: (e) => onDone(e.target.value.trim()) });
  setTimeout(() => { input.focus(); input.select(); }, 10);
  return input;
}

// The arrow at the end of a row that has rows under it: folds them, and remembers it.
const fold = (key) => { collapsed.has(key) ? collapsed.delete(key) : collapsed.add(key); saveCollapsed(); renderFolders(); };
const foldArrow = (key, name) => h('button', { class: `chev ${collapsed.has(key) ? '' : 'open'}`, type: 'button', 'aria-expanded': String(!collapsed.has(key)), 'aria-label': `Show what is in ${name}`, html: ICON.chev, onclick: (e) => { e.stopPropagation(); fold(key); } });

// A row's name. A click anywhere on the row opens it; with the keyboard that is Enter on its name.
const rowName = (key, name, on) => h('span', { class: 'grow', role: 'link', tabindex: '0', 'data-row': key, 'aria-current': on ? 'page' : null,
  onkeydown: (e) => { if (e.key === 'Enter') e.currentTarget.click(); } }, name);

function folderRow(f, depth) {
  const children = foldersCache.filter((x) => x.parentId === f.id);
  const open = !collapsed.has(f.id);
  const on = (route.view === 'folder' && route.id === f.id) || openFolder() === f.id;
  const label = renamingFolder === f.id
    ? inlineRename(f.name, async (v) => { renamingFolder = null; if (v && v !== f.name) await call('folders:update', { id: f.id, patch: { name: v } }); renderFolders(); if (route.view === 'folder' && route.id === f.id) renderFolder(f.id); })
    : rowName(`f:${f.id}`, f.name, on);
  const row = h('div', { class: `folder-row ${on ? 'on' : ''}`, style: `padding-left:${8 + depth * 12}px`, onclick: () => go({ view: 'folder', id: f.id }),
    ondblclick: (e) => { e.stopPropagation(); renamingFolder = f.id; renderFolders(); } },
    h('button', { class: 'icon-btn-f', type: 'button', title: 'Change icon', 'data-icon-for': `f:${f.id}`, onclick: (e) => { e.stopPropagation(); if (menuFor) { menuFor = null; renderFolders(); } openIconPicker(e.currentTarget, { value: f.icon, onPick: saveFolderIcon(f) }); } }, folderIcon(f)),
    label,
    f.count ? h('span', { class: 'n' }, f.count) : null,
    h('button', { class: 'dots', type: 'button', title: 'More', 'aria-label': `More for ${f.name}`, html: ICON.dots, onclick: (e) => { e.stopPropagation(); closeIconPicker(); menuFor = menuFor === `f:${f.id}` ? null : `f:${f.id}`; renderFolders(); } }),
    children.length ? foldArrow(f.id, f.name) : null);
  if (renamingFolder !== f.id) makeDraggable(row, 'folder', f.id);
  dropZone(row, () => dropOnFolder(f.id), (d) => !(d.kind === 'folder' && (d.id === f.id || descendants(d.id).includes(f.id))));
  const out = [h('div', { class: 'folder-wrap' }, row,
    menuFor === `f:${f.id}` ? folderMenu(f) : null,)];
  if (open) for (const c of children) out.push(...folderRow(c, depth + 1));
  if (addingFolder && addingFolder.parent === f.id) out.push(newFolderInput(addingFolder, depth + 1));
  return out;
}

function newFolderInput(spec, depth) {
  const input = h('input', { class: 'input', placeholder: 'Folder name' });
  const form = h('form', { class: 'folder-add', style: `padding-left:${8 + depth * 12}px`, onsubmit: async (e) => {
    e.preventDefault();
    if (addingFolder !== spec) return; // pressed twice: the first one is being made
    const v = input.value.trim();
    addingFolder = null;
    if (v) { const r = await call('folders:create', { name: v, parentId: spec.parent || null, space: spec.space }); if (r.ok) { await renderFolders(); go({ view: 'folder', id: r.id }); return; } flashError(r.error); }
    renderFolders();
  } }, input);
  input.addEventListener('blur', () => { if (!input.value.trim()) { addingFolder = null; renderFolders(); } });
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { addingFolder = null; renderFolders(); } });
  setTimeout(() => input.focus(), 10);
  return form;
}

function spaceRow(sp) {
  const key = `s:${sp.id}`;
  const folders = topFolders(sp.id);
  const open = !collapsed.has(key);
  const on = route.view === 'space' && route.id === sp.id;
  const icon = sp.id === 'mine' ? h('span', { class: 'space-ico lock-ico', html: ICON.lock })
    : sp.id === 'team' ? h('span', { class: 'space-ico', html: ICON.team })
    : sp.id === 'clients' ? h('span', { class: 'space-ico', html: ICON.companyTab })
    : h('button', { class: 'icon-btn-f', type: 'button', title: 'Change icon', 'data-icon-for': key, onclick: (e) => { e.stopPropagation(); if (menuFor) { menuFor = null; renderFolders(); } openIconPicker(e.currentTarget, { value: sp.icon, onPick: saveSpaceIcon(sp) }); } },
      cueIcon(sp.icon, 16) || h('span', { class: 'space-letter' }, (sp.name || '?')[0].toUpperCase()));
  const label = renamingSpace === sp.id
    ? inlineRename(sp.name, async (v) => { renamingSpace = null; if (v && v !== sp.name) await call('spaces:update', { id: sp.id, patch: { name: v } }); renderFolders(); })
    : rowName(key, sp.name, on);
  const row = h('div', { class: `folder-row space-row ${on ? 'on' : ''}`, onclick: () => go({ view: 'space', id: sp.id }) },
    icon, label,
    sp.id === 'clients' ? null : h('button', { class: 'dots', type: 'button', title: 'More', 'aria-label': `More for ${sp.name}`, html: ICON.dots, onclick: (e) => { e.stopPropagation(); closeIconPicker(); menuFor = menuFor === key ? null : key; renderFolders(); } }),
    folders.length || (addingFolder && addingFolder.space === sp.id && !addingFolder.parent) ? foldArrow(key, sp.name) : null);
  if (sp.id !== 'clients') dropZone(row, () => dropOnSpace(sp.id), (d) => d.kind === 'folder' || sp.id === 'mine' || sp.id === 'team');
  const out = [h('div', { class: 'folder-wrap' }, row,
    menuFor === key ? spaceMenu(sp) : null,)];
  if (open) {
    for (const f of folders) out.push(...folderRow(f, 1));
    if (addingFolder && addingFolder.space === sp.id && !addingFolder.parent) out.push(newFolderInput(addingFolder, 1));
  }
  return out;
}

async function renderFolders() {
  [foldersCache, spacesCache] = !authState.user || isClientUser() ? [[], []] : await Promise.all([call('folders:list'), call('spaces:list')]);
  drawFolders();
}
let shownRow = '';
function drawFolders() {
  const el = document.getElementById('folders');
  if (!authState.user || isClientUser()) { el.replaceChildren(); return; }
  const spaces = [{ id: 'mine', name: 'My notes' }, { id: 'team', name: 'Team' }, ...spacesCache, { id: 'clients', name: 'Clients' }];
  const folded = collapsed.has('spaces');
  const newSpace = addingSpace ? h('form', { class: 'folder-add', onsubmit: async (e) => {
    e.preventDefault();
    if (!addingSpace) return; // pressed twice: the first one is being made
    const v = e.target.querySelector('input').value.trim();
    addingSpace = false;
    if (v) { const r = await call('spaces:create', { name: v }); if (!r.ok) flashError(r.error); }
    renderFolders();
  } }, h('input', { class: 'input', placeholder: 'Space name, e.g. Sales & Operations', onblur: (e) => { if (!e.target.value.trim()) { addingSpace = false; renderFolders(); } } })) : null;
  const held = document.activeElement.matches('[data-row]:focus-visible') && document.activeElement.dataset.row; // the keyboard stays on its row
  const bins = h('div', { class: 'bins' }, binRow('archive', 'Archive', 'archive'), binRow('trash', 'Trash', 'trash'));
  // Folded, the part still shows the row you have open.
  el.replaceChildren(
    h('div', { class: 'side-label row-label', onclick: () => fold('spaces') }, h('span', { class: 'grow' }, 'Spaces'),
      h('button', { class: 'mini-btn', title: 'New space', 'aria-label': 'New space', html: ICON.plus, onclick: (e) => { e.stopPropagation(); addingSpace = true; renderFolders(); } }),
      foldArrow('spaces', 'Spaces')),
    ...spaces.flatMap(spaceRow).filter((row) => !folded || row.querySelector('.on')), newSpace,
    h('div', { class: 'side-gap' }), bins);
  if (held) [...el.querySelectorAll('[data-row]')].find((x) => x.dataset.row === held)?.focus({ preventScroll: true });
  if (newSpace) setTimeout(() => newSpace.querySelector('input').focus(), 10);
  // A row you just opened, or a row's open menu, is brought into view; after that the list stays where you leave it.
  const on = el.querySelector('.folder-row.on');
  const key = on ? `${route.view} ${route.id}` : '';
  const seen = el.querySelector('.menu-pop') || (key !== shownRow && on);
  if (seen) {
    const row = seen.getBoundingClientRect(), box = el.getBoundingClientRect();
    const bottom = bins.contains(seen) ? box.bottom : bins.getBoundingClientRect().top; // Archive and Trash stand over the end of the list
    if (row.bottom > bottom) el.scrollTop += row.bottom - bottom + 12; else if (row.top < box.top) el.scrollTop -= box.top - row.top;
  }
  shownRow = key;
}
document.addEventListener('click', () => { if (menuFor) { menuFor = null; renderFolders(); } });
// Escape closes the menu only, not what is under it, and goes back to the button that opened it.
document.addEventListener('keydown', (e) => {
  const menu = menuFor && e.key === 'Escape' && document.querySelector('#folders .menu-pop');
  if (!menu) return;
  e.stopPropagation();
  menu.parentElement.querySelector('.dots').focus(); // before the menu goes: the dots only show while it is open or they have the focus
  menuFor = null; menu.remove();
}, true);

// ---- What wins -------------------------------------------------------------------------
// Won sales calls next to lost ones, per preset: which beats, objections and habits
// actually go with closing. Outcomes come from Salesforce on their own.

function outcomePicker(c) {
  if (!authState.user || c.mode === 'notes' && !c.outcome) return null;
  const wrap = h('span', { class: 'oc-pick', title: c.outcomeSource === 'manual' ? 'Set by hand' : c.outcomeSource === 'salesforce' ? 'From Salesforce (click to change)' : 'Did this deal close?' });
  const draw = (cur) => wrap.replaceChildren(...[['won', 'Won'], ['lost', 'Lost'], ['open', 'Open']].map(([v, label]) => h('button', { class: `oc-btn ${cur === v ? `on ${v}` : ''}`, onclick: async () => {
    const next = cur === v ? null : v;
    const r = await call('calls:outcome', { ids: [c.id], outcome: next });
    if (!r.ok) return flashError(r.error);
    c.outcome = next; draw(next);
  } }, label)));
  draw(c.outcome);
  return wrap;
}

let winsPreset = null;
async function renderWins() {
  const head = [pageHead('What wins'),
    h('p', { class: 'sub' }, `Won sales calls next to lost ones: which habits actually go with closing. Outcomes come from Salesforce by themselves${WEB ? '' : ', every 6 hours'}, and client calls (reviews, onboarding) are left out.`)];
  showLoading('Loading What wins…', head);
  const w = await call('wins:get').catch(() => null);
  if (route.view !== 'wins') return;
  if (!w) { $view.replaceChildren(...head, errorState('What wins didn’t load', NOT_LOADED, renderWins)); return; }
  if (!w.presets.length) { $view.replaceChildren(h('h1', { class: 'page' }, 'What wins'), h('p', { class: 'sub' }, 'Make a coaching preset first.')); return; }
  if (!winsPreset || !w.presets.some((p) => p.id === winsPreset)) winsPreset = w.presets[0].id;
  const p = w.presets.find((x) => x.id === winsPreset);
  const st = w.stats[p.id] || { won: 0, lost: 0, beats: [], objections: [] };
  const hs = w.habits || { won: 0, lost: 0, habits: [], dream: {}, talk: {}, signer: {} };
  const enough = hs.won >= w.minEach && hs.lost >= w.minEach;
  const pct = (r) => (r && r.n ? `${r.k}/${r.n}` : '–');
  const cell = (r, kind) => h('td', {}, h('span', { class: 'wt-cell' }, h('span', { class: `wb ${kind}` }, h('i', { style: `width:${r && r.n ? Math.round((100 * r.k) / r.n) : 0}%` })), h('span', {}, h('span', { class: 'wt-word' }, `${kind} `), pct(r))));
  const tag = (gap, nOk) => (!nOk || gap == null ? null : gap >= 30 ? h('span', { class: 'w-tag good' }, 'Goes with wins') : gap <= -20 ? h('span', { class: 'w-tag bad' }, 'Goes with losses') : Math.abs(gap) < 10 ? h('span', { class: 'w-tag' }, 'No difference') : null);
  const counted = w.rows.filter((r) => (r.outcome === 'won' || r.outcome === 'lost') && r.kind === 'sales');
  const open = w.rows.filter((r) => r.outcome === 'open' && r.kind === 'sales').length;
  const table = (names, rows) => h('table', { class: 'ent-table wins-table' }, h('thead', {}, h('tr', {}, names.map((n) => h('th', { scope: 'col' }, n)))), h('tbody', {}, rows));
  const habits = (name, list) => (list.length ? table([name, 'Won calls', 'Lost calls', 'What it goes with'], [...list].sort((a, b) => (b.gap ?? -999) - (a.gap ?? -999)).map((b) => h('tr', {},
    h('td', {}, b.label), cell(b.won, 'won'), cell(b.lost, 'lost'), h('td', {}, tag(b.gap, b.won.n >= 2 && b.lost.n >= 2))))) : h('p', { class: 'placeholder' }, 'Nothing to compare yet.'));
  const part = (title, small, right, ...kids) => h('section', { class: 'wins-part' }, h('div', { class: 'section-head' }, h('h2', {}, title, small ? h('small', {}, small) : null), right), kids);
  const onWon = (lost, unit = '') => `on won calls${lost == null ? '' : `, vs ${lost}${unit} on lost`}`;
  const { sync } = w;
  const admin = !WEB && viewer()?.role === 'admin';
  $view.replaceChildren(
    pageHead('What wins', h('span', { class: 'saved', title: sync.at ? `Updated from Salesforce ${agoText(sync.at)}` : null }, sync.running ? null : sync.at ? `Updated ${agoText(sync.at)}` : 'Not updated yet'),
      admin && !sync.running ? h('button', { class: 'icon-btn', title: 'Update from Salesforce now', 'aria-label': 'Update from Salesforce now', html: ICON.refresh, onclick: async (e) => { e.currentTarget.disabled = true; await call('wins:sync'); setTimeout(renderWins, 300); } }) : null),
    head[1],
    sync.running ? h('div', { class: 'banner' }, h('span', { class: 'grow' }, `Updating from Salesforce… ${sync.analyzed ? `${sync.analyzed} calls read so far, ` : ''}numbers fill in as calls are read`),
      admin ? h('button', { class: 'btn', title: 'Stop this update and start again (calls already read are kept)', onclick: async (e) => { e.target.disabled = true; e.target.textContent = 'Restarting…'; await call('wins:restart'); setTimeout(renderWins, 500); } }, 'Restart') : null)
      : sync.error ? h('div', { class: 'banner bad' }, `Last update failed: ${sync.error}`) : null,
    h('div', { class: 'wins-sum' },
      h('div', { class: 'ws lead' }, h('span', { class: 'ws-l' }, 'Sales calls'),
        h('b', {}, String(hs.won), h('span', { class: 'ws-u' }, ' won'), h('span', { class: 'ws-sep' }, ' · '), String(hs.lost), h('span', { class: 'ws-u' }, ' lost')),
        h('span', {}, `${open} still open`)),
      h('div', { class: 'ws' }, h('span', { class: 'ws-l' }, 'Outcome selling'), h('b', {}, hs.dream?.won ?? '–'), h('span', {}, onWon(hs.dream?.lost))),
      h('div', { class: 'ws' }, h('span', { class: 'ws-l' }, 'Rep talk share'), h('b', {}, hs.talk?.won != null ? `${hs.talk.won}%` : '–'), h('span', {}, onWon(hs.talk?.lost, '%'))),
      h('div', { class: 'ws' }, h('span', { class: 'ws-l' }, 'Signer on the call'), h('b', {}, pct(hs.signer?.won)), h('span', {}, onWon(hs.signer?.lost?.n ? pct(hs.signer.lost) : null)))),
    !enough ? h('div', { class: 'banner warn' }, `Early signal: ${hs.won} won and ${hs.lost} lost sales calls so far. Treat these as hints; they sharpen as deals close.`) : null,
    part('Habits', 'every offer', null, habits('Habit', hs.habits || [])),
    part('Beats', w.presets.length > 1 ? null : p.name,
      w.presets.length > 1 ? h('div', { class: 'tabs-row' }, w.presets.map((x) => h('button', { class: `chip-btn ${x.id === p.id ? 'on' : ''}`, 'aria-pressed': String(x.id === p.id), onclick: () => { winsPreset = x.id; renderWins(); } }, x.name))) : null,
      st.won + st.lost ? habits('Beat', st.beats) : h('div', { class: 'placeholder' }, 'Compared once won and lost calls have been made with this preset in Cue (its beats only make sense for its offer). The live card starts using them at 3 of each.')),
    st.won + st.lost && st.objections.length ? part('Objections', p.name, null, table(['Objection', 'Came up on won calls', 'Came up on lost calls', 'Answered well'], st.objections.map((o) => h('tr', {},
      h('td', {}, o.title), cell(o.won, 'won'), cell(o.lost, 'lost'), h('td', { class: 'wt-note' }, h('span', { class: 'wt-word' }, 'answered well: '), `won ${pct(o.answeredWon)} · lost ${pct(o.answeredLost)}`))))) : null,
    part('Calls counted', String(counted.length), null,
      counted.length ? h('div', { class: 'folder-list' }, counted.map((r) => h('button', { class: 'folder-call', onclick: () => go({ view: 'call', id: r.id }) },
        h('b', {}, r.title || 'Untitled call'), h('span', { class: `oc-pill ${r.outcome}` }, r.outcome === 'won' ? 'Won' : 'Lost'),
        h('small', { class: 'grow' }, [r.owner, r.source === 'manual' ? 'set by hand' : 'from Salesforce'].filter(Boolean).join(' · ')), h('span', { class: 'ci-time' }, dayLabel(r.startedAt)))))
        : h('div', { class: 'placeholder' }, sync.running ? 'Reading the calls… this takes a few minutes the first time.' : 'No won or lost sales calls read yet.')));
}

// Archive and Trash, under the spaces. Drop calls on them, too.
function binRow(view, label, icon) {
  const row = h('div', { class: `folder-row bin-row ${route.view === view ? 'on' : ''}`, onclick: () => go({ view }) },
    h('span', { class: 'space-ico', html: ICON[icon] }), rowName(view, label, route.view === view));
  dropZone(row, () => {
    const d = dragging; dragging = null;
    if (d?.kind === 'call') view === 'trash' ? trashCalls(d.ids) : archiveCalls(d.ids, true);
  }, (d) => d.kind === 'call');
  return h('div', { class: 'folder-wrap' }, row);
}

async function renderArchive() {
  const fresh = pageTicket();
  const head = [pageHead('Archive'), // the bar of picked calls goes on its line
    h('p', { class: 'sub' }, 'Calls you archived. They’re out of Home and the folders but still show up in search and for Claude. Open a call and press the box button to bring it back.')];
  showLoading('Loading the archive…', head, true);
  const calls = await call('calls:archived').catch(() => null);
  if (!fresh()) return;
  $view.replaceChildren(...head, !calls ? errorState('The archive didn’t load', NOT_LOADED, renderArchive)
    : calls.length ? h('div', { class: 'folder-list' }, callRows(calls)) : empty(ICON.archive, 'Nothing archived', 'Open a call and press the box button to archive it.'));
}

async function renderTrash() {
  const fresh = pageTicket();
  const admin = viewer()?.role === 'admin';
  const about = h('p', { class: 'sub' }, `Deleted calls stay here for 30 days, then they’re removed for good. Nobody else sees them${admin ? ' (as the admin you see everyone’s)' : ''}.`);
  showLoading('Loading the Trash…', [pageHead('Trash'), about], true);
  const list = await call('trash:list').catch(() => null);
  if (!fresh()) return;
  if (!list) { $view.replaceChildren(pageHead('Trash'), about, errorState('The Trash didn’t load', NOT_LOADED, renderTrash)); return; }
  const days = (t) => Math.max(0, Math.ceil((t - Date.now()) / 86_400_000));
  const rows = list.map((m) => h('div', { class: 'call-item trash-row' },
    callAvatar(m, callWho(m)),
    h('span', { class: 'ci-main' },
      h('span', { class: 'ci-title' }, m.title || 'Untitled call'),
      h('span', { class: 'ci-sub' }, [`${dayLabel(m.startedAt)} ${timeOf(m.startedAt)}`, m.owner, `deleted ${agoText(m.deletedAt)}${m.deletedBy ? ` by ${m.deletedBy.split(' ')[0]}` : ''}`].filter(Boolean).join(' · '))),
    h('span', { class: 'ci-time' }, `${days(m.purgeAt)} day${days(m.purgeAt) === 1 ? '' : 's'} left`),
    h('span', { class: 'row-actions' },
      rowButton('Restore', 'unarchive', async () => { const r = await call('trash:restore', [m.id]); if (!r.ok) return flashError(r.error); flash('Restored'); if (route.view === 'trash') renderTrash(); renderList(); renderFolders(); }),
      rowButton('Delete forever', 'trash', async () => {
        if (!await askFirst({ title: `Delete “${m.title || 'this call'}” for good?`, words: 'Its notes and transcript can’t be brought back.', confirm: 'Delete forever', danger: true })) return;
        const r = await call('trash:purge', [m.id]); if (!r.ok) return flashError(r.error); if (route.view === 'trash') renderTrash();
      }))));
  $view.replaceChildren(
    pageHead('Trash',
      list.length ? h('button', { class: 'btn sm danger-btn', onclick: async () => {
        if (!await askFirst({ title: `Delete all ${list.length} call${list.length === 1 ? '' : 's'} in here for good?`, words: 'This can’t be undone.', confirm: 'Empty Trash', danger: true })) return;
        const r = await call('trash:purge', null); if (!r.ok) return flashError(r.error); flash('Trash emptied'); if (route.view === 'trash') renderTrash();
      } }, 'Empty Trash') : null),
    about,
    list.length ? h('div', { class: 'folder-list' }, rows) : empty(ICON.trash, 'Trash is empty', 'Deleted calls wait here for 30 days.'));
}

// The "…" of a folder's page: which folder it sits in, and deleting it.
function folderMore(f, remove) {
  const blocked = new Set([f.id, ...descendants(f.id)]);
  const places = [['', 'Top level'], ...foldersCache.filter((x) => !blocked.has(x.id)).map((x) => [x.id, folderPath(x.id)])];
  const pop = h('div', { class: 'pop menu-pop right tpl-pop', onclick: (e) => e.stopPropagation() });
  const show = (...items) => {
    pop.replaceChildren(...items);
    if (items.length) wrap.append(pop); else pop.remove();
    btn.setAttribute('aria-expanded', String(!!items.length));
  };
  const move = async (parentId) => { show(); const r = await call('folders:update', { id: f.id, patch: { parentId: parentId || null } }); if (!r.ok) flashError(r.error); renderFolders(); if (route.view === 'folder' && route.id === f.id) renderFolder(f.id); };
  const btn = iconBtn('dots', 'More', (e) => {
    e.stopPropagation();
    if (pop.isConnected) return show();
    show(
      h('button', { type: 'button', onclick: () => {
        show(h('div', { class: 'menu-head' }, 'Move inside'), ...places.map(([id, name]) => h('button', { type: 'button', class: id === (f.parentId || '') ? 'on' : '', onclick: () => move(id) }, name.split(' › ').flatMap((part, i) => (i ? [ico('chev'), part] : [part])))));
        pop.querySelector('button').focus();
      } }, 'Move inside…'),
      h('hr'),
      h('button', { type: 'button', class: 'danger', onclick: () => { remove(); show(); } }, 'Delete folder'));
    document.addEventListener('click', () => show(), { once: true });
  });
  btn.setAttribute('aria-expanded', 'false');
  const wrap = h('span', { class: 'more-wrap', onkeydown: (e) => { if (e.key !== 'Escape' || !pop.isConnected) return; e.stopPropagation(); show(); btn.focus(); } }, btn);
  return wrap;
}

async function renderFolder(id) {
  const fresh = pageTicket();
  if (!foldersCache.some((x) => x.id === id)) { showLoading('Loading the folder…'); foldersCache = await call('folders:list'); }
  if (!fresh()) return;
  const f = foldersCache.find((x) => x.id === id);
  if (!f) return go({ view: 'home' });
  const saveName = debounce(async (v) => { const r = await call('folders:update', { id, patch: { name: v } }); if (r?.ok === false) flashError(r.error); else renderFolders(); }, 500);
  const space = spaceOf(f);
  const place = foldersCache.some((x) => x.id === f.parentId) ? folderPath(f.parentId) : space === 'mine' ? 'My notes' : spacesCache.find((s) => s.id === space)?.name || 'Team';
  const about = h('p', { class: 'hint' }, `In ${place}`);
  const head = [
    h('div', { class: 'page-head folder-head' },
      h('button', { class: 'big-icon', type: 'button', title: 'Change icon', 'aria-label': 'Change icon', onclick: (e) => { e.stopPropagation(); openIconPicker(e.currentTarget, { value: f.icon, onPick: saveFolderIcon(f) }); } }, cueIcon(f.icon, 32) || h('span', { class: 'folder-ico big', html: ICON.folder })),
      h('div', { class: 'grow' }, titleBox('Folder name', f.name, saveName), about),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', title: f.private ? 'Only you can see this folder' : 'Your team can see this folder', onclick: async () => {
          const r = await call('folders:visibility', { id, visibility: f.private ? 'team' : 'private' });
          if (!r.ok) { flashError(r.error); return; }
          await renderFolders(); renderFolder(id);
        } }, ico(f.private ? 'lock' : 'team'), f.private ? 'Only me' : 'Shared with team'),
        h('button', { class: 'btn', onclick: () => newFolder(space, id) }, 'New sub-folder'),
        folderMore(f, async () => {
          if (!await askFirst(deleteFolderQuestion(f))) return;
          const r = await call('folders:delete', id); if (r?.ok === false) return flashError(r.error);
          await renderFolders(); if (route.view === 'folder' && route.id === id) go({ view: 'home' });
        })))];
  showLoading('Loading the folder…', head, true);
  const meetings = await call('folders:meetings', id).catch(() => null);
  await loadCompanyNames();
  if (!fresh()) return;
  if (!meetings) { $view.replaceChildren(...head, errorState('This folder didn’t load', NOT_LOADED, () => renderFolder(id))); return; }
  about.textContent = `${meetings.length} call${meetings.length === 1 ? '' : 's'} in ${place}`;
  $view.replaceChildren(...head,
    meetings.length ? h('div', { class: 'folder-list' }, callRows(meetings)) : empty(ICON.folder, 'No calls in this folder', 'Open a call and pick this folder at the top.'),
    // Ask about every call in this folder (and the folders inside it), like Granola's folder chat.
    meetings.length && authState.user && !isClientUser() && !viewAs ? h('div', { class: 'ask-dock' }, askPanel({ folderId: id, folderName: f.name })) : null,
  );
}

// The folder picker and privacy toggle shown on a call.
function folderPicker(c) {
  if (!authState.user || !foldersCache.length) return null;
  const opts = foldersCache.slice().sort((a, b) => folderPath(a.id).localeCompare(folderPath(b.id)))
    .map((f) => h('option', { value: f.id, selected: f.id === c.folderId }, `${folderPath(f.id)}${f.private ? ' (private)' : ''}`));
  return h('select', { class: 'chip-select', title: 'Move to folder', onchange: async (e) => {
    const r = await call('calls:move', { id: c.id, folderId: e.target.value || null });
    if (!r.ok) flashError(r.error);
    renderFolders(); renderCall(c.id);
  } }, h('option', { value: '' }, 'No folder'), opts);
}

function privacyToggle(c) {
  if (!authState.user || c.mine === false) return null;
  const priv = c.visibility === 'private';
  return h('button', { class: `chip-btn ${priv ? 'on' : ''}`, title: priv ? 'Only you can see this call' : 'Your team can see this call', onclick: async () => {
    const r = await call('calls:visibility', { id: c.id, visibility: priv ? 'team' : 'private' });
    if (!r.ok) { flashError(r.error); return; }
    renderCall(c.id); renderList();
  } }, h('span', { html: priv ? ICON.lock : ICON.team }), priv ? 'Only me' : 'Team');
}

// Share link: anyone with it can read the notes and transcript until its time is up (72 hours
// after it was last copied) or it's turned off.
// One click makes the link, or starts the time of the one there is again, and copies it.
async function copyShareLink(id) {
  let share = await call('share:create', id).catch((e) => ({ error: e.message }));
  if (!share?.ok) {
    const now = await call('share:get', id).catch(() => null); // looking at Cue as someone else: only reading works
    if (!now) { flashError(share?.error); return null; }
    share = now;
  }
  share.copied = await copyText(share.url);
  return share;
}

const shareEnds = (share) => (share.expiresAt ? new Date(share.expiresAt).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const shareCopied = (share) => `Share link copied${share.expiresAt ? `. It works until ${shareEnds(share)}` : ''}`;

// A small note at the bottom of the window ("Link copied"), with Undo when given. One at a time.
function flash(text, undo, failed) {
  document.querySelectorAll('.flash').forEach((x) => x.remove());
  const el = h('div', { class: 'flash', role: failed ? 'alert' : 'status' }, h('span', {}, text),
    undo ? h('button', { class: 'flash-undo', onclick: async () => { el.remove(); await undo(); } }, 'Undo') : null);
  document.body.append(el);
  const ms = undo || failed ? 6000 : 3500;
  setTimeout(() => el.classList.add('out'), ms);
  setTimeout(() => el.remove(), ms + 400);
}
const flashError = (text) => flash(text || 'That didn’t work. Try again.', null, true);
// How it went, beside its button; at the bottom when the page was redrawn in the meantime.
const say = (el, text, ok) => { if (el.isConnected) el.textContent = text; else if (ok) flash(text); else flashError(text); };

// ---- Archive and Trash ----------------------------------------------------------

function afterCallsMoved(ids) {
  clearSelection();
  renderList(); renderFolders();
  if ((route.view === 'call' || route.view === 'monitor') && ids.includes(route.id)) goBack(); else renderView();
}
async function trashCalls(ids) {
  ids = [].concat(ids);
  const r = await call('calls:delete', ids);
  if (r && r.ok === false) { flashError(r.error); return; }
  afterCallsMoved(ids);
  flash(ids.length === 1 ? 'Moved to Trash' : `${ids.length} calls moved to Trash`, async () => { const back = await call('trash:restore', ids); if (back?.ok === false) flashError(back.error); renderList(); renderFolders(); renderView(); });
}
async function archiveCalls(ids, on = true) {
  ids = [].concat(ids);
  const r = await call('calls:archive', { ids, on });
  if (!r.ok) { flashError(r.error); return; }
  afterCallsMoved(on ? ids : []);
  flash(on ? (ids.length === 1 ? 'Archived' : `${ids.length} calls archived`) : 'Back in your notes', async () => { const back = await call('calls:archive', { ids, on: !on }); if (back?.ok === false) flashError(back.error); renderList(); renderFolders(); renderView(); });
}
// The calls an action applies to: the whole selection if this call is part of it.
const actionIds = (id) => (selectedCalls.has(id) && selectedCalls.size > 1 ? [...selectedCalls] : [id]);

// Right-click menu, drawn by Cue so it looks the same on Mac, Windows and web. An item is [label, what it does, red], or 'line'.
function contextMenu(e, items) {
  e.preventDefault();
  const from = document.activeElement;
  document.querySelectorAll('.ctx-menu').forEach((x) => x.remove());
  const menu = h('div', { class: 'pop menu-pop ctx-menu' }, items.filter(Boolean).map((it) => (it === 'line' ? h('hr')
    : h('button', { class: it[2] ? 'danger' : '', onclick: () => { close(); it[1](); } }, it[0]))));
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(e.clientX, innerWidth - r.width - 8)}px`;
  menu.style.top = `${Math.min(e.clientY, innerHeight - r.height - 8)}px`;
  const outside = (ev) => { if (!menu.contains(ev.target)) close(); };
  const escape = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } };
  function close() { if (menu.contains(document.activeElement)) from.focus({ preventScroll: true }); menu.remove(); removeEventListener('mousedown', outside, true); removeEventListener('keydown', escape, true); }
  setTimeout(() => { addEventListener('mousedown', outside, true); addEventListener('keydown', escape, true); });
}

function callContextMenu(e, c) {
  if (!authState.user || isClientUser()) return;
  const done = !isLiveNow(c);
  const ids = actionIds(c.id);
  const many = ids.length > 1 ? ` ${ids.length} calls` : '';
  contextMenu(e, [
    many ? null : ['Open', () => go(c.status === 'live' && c.mine === false ? { view: 'monitor', id: c.id } : { view: 'call', id: c.id })],
    done && !many ? ['Copy share link', async () => { const s = await copyShareLink(c.id); if (s) flash(s.copied ? shareCopied(s) : 'Link made, but copying failed. Use Share to see it.'); }] : null,
    done && !many ? 'line' : null,
    done ? (c.archivedAt ? [`Unarchive${many}`, () => archiveCalls(ids, false)] : [`Archive${many}`, () => archiveCalls(ids, true)]) : null,
    done ? [`Delete${many}`, () => trashCalls(ids), true] : null,
  ]);
}

// Shown on a call row while the mouse is over it.
const rowButton = (title, icon, fn) => h('button', { class: 'ra-btn', title, 'aria-label': title, html: ICON[icon],
  onmousedown: (e) => e.stopPropagation(),
  onclick: (e) => { e.stopPropagation(); e.preventDefault(); fn(e); } });
function rowActions(c) {
  if (!authState.user || isClientUser() || isLiveNow(c)) return null;
  return h('span', { class: 'row-actions' },
    rowButton('Copy share link', 'link', async (e) => { const b = e.currentTarget; b.classList.add('busy'); const s = await copyShareLink(c.id); b.classList.remove('busy'); if (s) flash(s.copied ? shareCopied(s) : 'Link made, but copying failed. Use Share to see it.'); }),
    c.archivedAt ? rowButton('Unarchive', 'unarchive', () => archiveCalls(actionIds(c.id), false)) : rowButton('Archive', 'archive', () => archiveCalls(actionIds(c.id), true)),
    rowButton('Delete', 'trash', () => trashCalls(actionIds(c.id))));
}

function shareButton(c) {
  if (!authState.user || c.status === 'live' || c.status === 'writing') return null;
  const box = h('div', { class: 'share-box', hidden: true });
  const label = h('span', {}, 'Share');
  const btn = h('button', { class: 'chip-btn share-chip', title: 'Copy a link anyone can open', onclick: async () => {
    const was = label.textContent;
    label.textContent = 'Copying…';
    const share = await copyShareLink(c.id);
    label.textContent = share ? 'Shared' : was;
    if (share) btn.classList.add('on');
    if (!share) return;
    fill(share);
    box.hidden = false;
    flash(share.copied ? shareCopied(share) : 'Copying failed. The link is below.', null, !share.copied);
  } }, h('span', { html: ICON.link }), label);
  const copy = async (url, el) => { el.textContent = (await copyText(url)) ? 'Copied' : 'Copy failed'; setTimeout(() => { el.textContent = 'Copy link'; }, 1500); };
  function fill(share) {
    box.replaceChildren(
      h('input', { class: 'input share-url', readonly: true, value: share.url, onclick: (e) => e.target.select() }),
      h('button', { class: 'btn copy-btn', onclick: (e) => copy(share.url, e.target) }, 'Copy link'),
      h('button', { class: 'link-btn danger', onclick: async () => {
        if (!await askFirst({ title: 'Turn this link off?', words: 'Anyone who has it will stop being able to open it.', confirm: 'Turn off', danger: true })) return;
        const r = await call('share:remove', c.id);
        if (!r.ok) { flashError(r.error); return; }
        box.hidden = true;
        label.textContent = 'Share'; btn.classList.remove('on'); btn.title = 'Copy a link anyone can open';
        flash('Link turned off');
      } }, 'Turn off'),
      h('button', { class: 'link-btn', onclick: () => { box.hidden = true; } }, 'Hide'),
      h('div', { class: 'share-note' }, `${share.copied ? 'Link copied.' : 'The link is not copied yet: press Copy link.'} Opened ${share.views || 0} time${share.views === 1 ? '' : 's'}. Anyone with it can read the notes (including lines you typed) and the transcript until ${share.expiresAt ? `${shareEnds(share)}, or until you turn it off. Pressing Share again gives it another 72 hours` : 'you turn it off'}. Emails never show; edit the notes first if something shouldn't be seen.`));
  }
  // Already shared: say so on the button.
  call('share:get', c.id).then((share) => { if (share) { btn.classList.add('on'); label.textContent = 'Shared'; btn.title = `Copy the link (opened ${share.views || 0} time${share.views === 1 ? '' : 's'})`; } }).catch(() => {});
  return [btn, box];
}

// One click: Google's own sign-in opens in the browser and Cue waits for it. Clicking again
// opens it again (the first tab may have been closed). Returns what went wrong, or null.
let calendarTry = 0;
async function connectMyCalendar(btn) {
  const mine = ++calendarTry;
  btn.textContent = 'Finish in your browser…';
  const r = await call('mycal:connect').catch((e) => ({ ok: false, error: e.message }));
  if (mine !== calendarTry) return null; // clicked again since: that one answers
  btn.textContent = r.ok ? 'Connected' : 'Try again';
  return r.ok ? null : r.error;
}

// Home, above the meetings: the list is old, how old, and the one thing that fixes it.
function staleCalendar(cal) {
  if (!cal?.stale) return null;
  const text = h('span', { class: 'grow' }, `Last updated ${agoText(cal.updatedAt)}. ${cal.mine?.error || 'Newer meetings may be missing.'}`);
  return h('div', { class: 'nudge-bar' }, text,
    cal.canConnect && (!cal.mine || cal.mine.error) ? h('button', { class: 'btn primary', onclick: async (e) => { const err = await connectMyCalendar(e.target); if (err) text.textContent = err; } }, cal.mine ? 'Connect again' : 'Connect my calendar') : null);
}

// A one-line reminder on Home until your calendar is connected.
async function calendarNudge() {
  if (!authState.user || localStorage.getItem('cue-cal-nudge-off')) return null;
  const cal = await call('calendar:status');
  if (cal.configured) return null;
  const text = h('span', { class: 'grow' }, 'Connect your calendar so calls get their real titles and attendees.');
  const bar = h('div', { class: 'nudge-bar' }, text,
    h('button', { class: 'btn primary', onclick: async (e) => {
      if (cal.canConnect) { const err = await connectMyCalendar(e.target); if (err) text.textContent = err; return; }
      await call('calendar:connect'); go({ view: 'settings' });
    } }, 'Connect'),
    h('button', { class: 'link-btn', onclick: () => { localStorage.setItem('cue-cal-nudge-off', '1'); bar.remove(); } }, 'Not now'));
  return bar;
}

window.cue.on('folders:changed', async () => {
  await renderFolders(); // first: the page reads its name from that list
  if (route.view === 'folder' && !document.activeElement.matches('.title-input')) renderFolder(route.id); // not under somebody typing the name
});
