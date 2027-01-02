// The cue card. Main pushes state; this draws it and reports its height so
// the window hugs the content.
//
// Default view is deliberately tiny: one line with the beat to hit next, right
// above the recording widget. The open card is one click away, the full list one
// more, and an objection opens the card when the prospect raises one.

// Empty pieces (null/false/'') are skipped instead of being printed as text.
{
  const rc = Element.prototype.replaceChildren;
  const ap = Element.prototype.append;
  const clean = (kids) => kids.flat(Infinity).filter((k) => k != null && k !== false && k !== '');
  Element.prototype.replaceChildren = function (...kids) { return rc.apply(this, clean(kids)); };
  Element.prototype.append = function (...kids) { return ap.apply(this, clean(kids)); };
}

const card = document.getElementById('card');
const root = document.getElementById('root');
if (new URLSearchParams(location.search).get('snap')) document.body.classList.add('snap');

let state = { mode: 'idle' };
let prevDone = new Set();
let justDone = null;          // {label, until} shown briefly when a beat ticks
let awakeUntil = 0;
let lastObjectionAt = null;
let selectedPreset = null;
let askHidden = 0;          // that question, closed with Escape (by when it was asked)
let askFocused = 0;         // that question, once its answer button has been given focus
let showList = false;          // full checklist instead of just the next beat
let objMore = false;           // show every line of the objection answer
let showBook = false;          // the objection playbook
let bookOpen = null;           // which playbook entry is open
let showBrief = false;         // the prospect brief, opened from its one-line strip
let showMore = false;          // the notification's preset, brief and meetings
let level = 0;

const ICON = {
  check: '<svg viewBox="0 0 12 12" fill="none"><path d="M2.5 6.2l2.3 2.3 4.7-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  book: '<svg viewBox="0 0 14 14" fill="none"><path d="M2.5 3c1.6-.8 3.2-.8 4.5 0v8.5c-1.3-.8-2.9-.8-4.5 0V3zM7 3c1.3-.8 2.9-.8 4.5 0v8.5c-1.6-.8-3.2-.8-4.5 0" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
  list: '<svg viewBox="0 0 14 14" fill="none"><path d="M3 4h8M3 7h8M3 10h5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  up: '<svg viewBox="0 0 14 14" fill="none"><path d="M3.5 8.5L7 5l3.5 3.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  min: '<svg viewBox="0 0 14 14" fill="none"><path d="M3.5 7h7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  stop: '<svg viewBox="0 0 14 14" fill="none"><rect x="3.5" y="3.5" width="7" height="7" rx="1.6" fill="currentColor"/></svg>',
  x: '<svg viewBox="0 0 14 14" fill="none"><path d="M4 4l6 6M10 4l-6 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  target: '<svg viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="5" stroke="currentColor" stroke-width="1.4"/><circle cx="7" cy="7" r="1.8" fill="currentColor"/></svg>',
  skip: '<svg viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="4.6" stroke="currentColor" stroke-width="1.4"/><path d="M3.8 10.2l6.4-6.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  back: '<svg viewBox="0 0 14 14" fill="none"><path d="M5.5 4L3 6.5 5.5 9M3.3 6.5H8a3 3 0 0 1 0 6H6.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  notes: '<svg viewBox="0 0 14 14" fill="none"><rect x="2.5" y="2" width="9" height="10" rx="2" stroke="currentColor" stroke-width="1.4"/><path d="M5 5.5h4M5 8h4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
};

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v; // CSSOM, allowed under the CSP
    else if (k === 'html') el.innerHTML = v;      // only ever our own static SVG
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}

const call = (ch, arg) => window.cue.invoke(ch, arg);
const ib = (icon, title, onclick) => h('button', { class: 'ib', title, 'aria-label': title, html: ICON[icon], onclick });
const fmt = (ms) => { // 1:05:09 from an hour on
  const s = Math.max(0, Math.floor(ms / 1000)); const m = Math.floor(s / 60); const two = (n) => String(n).padStart(2, '0');
  return `${m < 60 ? m : `${Math.floor(m / 60)}:${two(m % 60)}`}:${two(s % 60)}`;
};

// ---------------------------------------------------------------------------
// Redraw only when something visible changes, and never mid-click.
// ---------------------------------------------------------------------------

let lastKey = '';
let pointerDown = false;
let pendingRender = false;
document.addEventListener('mousedown', () => { pointerDown = true; });
document.addEventListener('mouseup', () => {
  pointerDown = false;
  if (pendingRender) { pendingRender = false; setTimeout(render, 0); }
});

function structureKey() {
  const base = [state.mode, state.collapsed, state.idleOpacity, showList, objMore, !!justDone, showBrief, showMore];
  if (state.mode !== 'live') return JSON.stringify([...base, state.app, state.title, state.presets, state.event && state.event.title, state.meetings, state.dreamScore, state.focus, state.brief, state.suggestedPresetId]);
  const s = state.snapshot;
  return JSON.stringify([...base, state.callMode, state.title, state.warning, state.setupWarning, s.presetName, state.askEnd && state.askEnd.at, state.sharingWhole, state.shareTip,
    s.teamNudge && s.teamNudge.at, s.pitchNudge && s.pitchNudge.at, s.focusNudge && s.focusNudge.at, s.focus && [s.focus.label, s.focus.done, s.focus.skipped, s.focus.streak],
    state.askEvent && state.askEvent.at, s.items.map((i) => [i.id, i.done, i.skipped, i.say]), s.goodNow, s.brief, state.prepping, state.callBrief && [state.callBrief.id, state.callBrief.builtAt, !!state.callBrief.unconfirmed], state.winHint, state.talk && [state.talk.me, state.talk.lately], state.coachNudge && state.coachNudge.at, showBook, bookOpen, s.objection && [s.objection.id, s.objection.at]]);
}

function update() {
  if (structureKey() === lastKey) return;
  if (pointerDown) { pendingRender = true; return; }
  render();
}

let lastPhase = null;
function render() {
  lastKey = structureKey();
  const question = meetingAsk();
  const pill = isLine();
  const phase = state.mode === 'live' && state.askEnd ? 'ask' : state.mode === 'live' ? `live-${state.callMode}-${pill ? 'pill' : 'card'}` : state.mode;
  card.className = ['card', state.mode === 'idle' && 'hidden', pill && 'pill', state.mode === 'prompt' && 'note', (Date.now() < awakeUntil || state.mode !== 'live') && 'awake'].filter(Boolean).join(' ');
  if (phase !== lastPhase) { lastPhase = phase; card.classList.remove('swap'); void card.offsetWidth; card.classList.add('swap'); }
  // Lists that scroll inside the card keep their place when the card is redrawn (talk time
  // changes every few seconds).
  const keep = {};
  for (const c of ['list', 'brief-lines', 'book']) { const el = card.querySelector(`.${c}`); if (el && el.scrollTop) keep[c] = el.scrollTop; }
  // The question's focus stays on the button (or list) it was on; a new question starts on its answer button.
  const onAsk = document.activeElement && document.activeElement.closest('.meet-ask') ? document.activeElement.dataset.k : null;
  const fresh = question && askFocused !== question.at;
  card.replaceChildren(...(views[state.mode] || (() => []))());
  for (const [c, top] of Object.entries(keep)) { const el = card.querySelector(`.${c}`); if (el) el.scrollTop = top; }
  if (question && (fresh || onAsk)) { askFocused = question.at; card.querySelector(`.meet-ask [data-k="${fresh ? 'yes' : onAsk}"]`)?.focus({ preventScroll: true }); }
  requestAnimationFrame(reportSize);
}

// The window hugs the card. line: the one-line card, which always sits on the recording widget.
function reportSize() {
  const r = root.getBoundingClientRect();
  call('overlay:resize', state.mode === 'idle' ? { height: 40 } : { height: r.height, width: r.width, line: isLine() });
}
const isLine = () => state.mode === 'live' && state.callMode !== 'notes' && !!state.collapsed && !state.askEnd && !meetingAsk();

// ---------------------------------------------------------------------------
// Which meeting is this?
// ---------------------------------------------------------------------------
// Cue started this call on a calendar meeting by the clock and heard nobody on its invite. Asked on top of the
// card, so the beats stay in view while the rep decides. Escape puts the question away (the call's page asks again).
const meetingAsk = () => (state.mode === 'live' && !state.askEnd && state.askEvent && state.askEvent.at !== askHidden ? state.askEvent : null);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && meetingAsk()) { askHidden = state.askEvent.at; render(); } });
// With two meetings at one time the call has no company until the rep says which: put away, the question leaves a
// line on the card that brings it back.
const meetingParked = () => (state.mode === 'live' && !state.askEnd && state.askEvent?.clash && state.askEvent.at === askHidden
  ? h('button', { class: 'meet-later', onclick: () => { askHidden = 0; askFocused = 0; render(); } }, h('span', {}, 'Which meeting is this?'), h('span', { class: 'meet-later-go' }, 'Choose'))
  : null);
function meetingQuestion(ask) {
  const opts = ask.options || [];
  const one = opts.length < 2;
  const line = (o) => `${o.title}${o.when ? ` · ${String(o.when).replace(/ /g, '\u00a0')}` : ''}`; // a time is never cut in two
  const title = one ? 'Is this the calendar meeting?' : 'Which meeting is this?';
  const who = one && opts[0] && opts[0].who && opts[0].who.length ? `With ${opts[0].who.join(', ')}. ` : '';
  const answer = (index) => call('call:eventAnswer', { index });
  // Several meetings: one button each, the people first (that is what the rep knows them by), none of them chosen
  // beforehand.
  const choice = (o, i) => h('button', { class: 'meet-opt', 'data-k': `opt${i}`, onclick: () => answer(i) },
    h('span', { class: 'meet-opt-who' }, (o.who || []).join(', ') || o.title),
    h('span', { class: 'meet-opt-what' }, line(o)));
  return h('div', { class: 'meet-ask', role: 'group', 'aria-label': title },
    h('div', { class: 'meet-ask-q' }, title),
    one ? h('div', { class: 'meet-ask-what' }, opts[0] ? line(opts[0]) : '') : null,
    h('div', { class: 'meet-ask-why' }, ask.clash ? 'Two meetings are booked for this time.' : `${who}Nobody on the invite has been named yet.`),
    one ? null : opts.map(choice),
    h('div', { class: 'dlg-row' },
      one ? null : h('button', { class: 'btn-ghost', 'data-k': 'later', onclick: () => { askHidden = ask.at; render(); } }, 'Later'),
      h('button', { class: 'btn-ghost', 'data-k': 'no', onclick: () => answer(null) }, one ? 'No, a different call' : 'None of these'),
      one ? h('button', { class: 'btn-go', 'data-k': 'yes', onclick: () => answer(0) }, 'Yes, it is') : null));
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

const views = {
  idle: () => [],

  // One small notification, top right: the meeting, one quiet line, Start. The preset, the brief and
  // the two-meetings line are behind "More", always in the page so a screen reader finds them.
  prompt: () => {
    if (!selectedPreset) selectedPreset = state.suggestedPresetId || state.defaultPresetId || state.presets?.[0]?.id;
    const chosen = (state.presets || []).find((p) => p.id === selectedPreset);
    const two = state.meetings; // booked for the same time: Cue asks which once the call starts
    const title = two ? 'Two meetings now' : state.event?.title || (chosen?.kind === 'notes' ? 'Take notes?' : 'Call detected');
    const where = state.app ? shortApp(state.app).replace(/^Google /, '') : state.event || two ? 'on your calendar' : '';
    const plain = state.coaching === false; // no coach: one list of templates
    const options = (kind, label) => h('optgroup', { label }, (state.presets || []).filter((p) => (p.kind === 'notes') === (kind === 'notes')).map((p) => h('option', { value: p.id, selected: p.id === selectedPreset }, p.name)));
    return [
      h('div', { class: 'note-row' },
        h('img', { class: 'mark', src: 'assets/logo.svg', alt: '' }),
        h('div', { class: 'note-tx' },
          h('div', { class: 'note-title', title }, title),
          h('div', { class: 'note-sub' }, ['Not recording', where].filter(Boolean).join(' · '))),
        // Not in the meeting yet: open it and record, in one press.
        state.event?.link && !state.app && !two ? h('button', { class: 'btn-ghost', title: 'Opens the meeting and starts recording', onclick: () => { call('shell:open', state.event.link); call('prompt:answer', { start: true, presetId: selectedPreset }); } }, 'Join') : null,
        h('button', { class: 'btn-go', onclick: () => call('prompt:answer', { start: true, presetId: selectedPreset }) }, 'Start'),
        h('button', { class: `ib more-b ${showMore ? 'open' : ''}`, 'data-more': '', title: showMore ? 'Less' : 'More', 'aria-label': plain ? 'Template and details' : 'Preset and details', 'aria-expanded': String(showMore), html: ICON.up, onclick: () => { showMore = !showMore; render(); } }),
        ib('x', 'Not now', () => call('prompt:answer', { start: false }))),
      h('div', { class: 'note-more', hidden: !showMore },
        h('select', { class: 'dlg-select', 'aria-label': plain ? 'Template' : 'Preset', onchange: (e) => { selectedPreset = e.target.value; call('prompt:preset', selectedPreset); render(); } }, plain ? (state.presets || []).map((p) => h('option', { value: p.id, selected: p.id === selectedPreset }, p.name)) : [options('coach', 'Coach me'), options('notes', 'Just take notes')]),
        promptMeetings(two), promptBrief(state.brief),
        state.focus && chosen && (state.focus.presets || []).includes(chosen.id) ? focusLine(state.focus) : null)];
  },

  writing: () => dialog({ title: 'Writing your notes…', spin: true }),

  ready: () => dialog({
    title: 'Notes ready',
    sub: state.callMode !== 'notes' && state.coaching !== false ? `${state.done}/${state.total} beats covered${state.dreamScore != null ? ` · outcome ${state.dreamScore}%` : ''}` : (state.title || null),
    close: () => call('ready:dismiss'),
    primary: ['Open notes', () => { call('overlay:open-main', { view: 'call', id: state.callId }); call('ready:dismiss'); }],
  }),

  live: () => {
    if (state.askEnd) {
      return dialog({
        title: 'Meeting over?',
        sub: state.askEnd.reason,
        primary: ['Write notes', () => call('call:stop')],
        secondary: ['Keep going', () => call('call:keepGoing')],
      });
    }
    const s = state.snapshot;
    const open = s.items.filter((i) => !i.done && !i.skipped);
    if (state.callMode === 'notes') {
      return [h('div', { class: 'pill-in' },
        h('img', { class: 'mark', src: 'assets/logo.svg', alt: '' }),
        statusDot(),
        h('span', { class: 'nx', title: state.title || '' }, state.title || 'Taking notes'),
        h('span', { class: 'time', 'data-elapsed': s.startedAt }, fmt(Date.now() - s.startedAt)),
        ib('notes', 'Open notes', () => call('overlay:open-main', { view: 'live' })),
        ib('stop', 'End and write notes', () => call('call:stop'))),
        meetingAsk() ? meetingQuestion(meetingAsk()) : meetingParked(),
        state.warning ? h('div', { class: 'warn-line', title: state.warning, onclick: () => call('overlay:open-main', { view: 'settings' }) }, state.warning) : null,
        s.teamNudge ? teamNudge(s.teamNudge) : null];
    }
    // One line: the thing that matters most right now. The clock and End are on the widget under it.
    if (isLine()) {
      const good = open.find((i) => i.id === s.goodNow);
      const why = statusWhy();
      const alert = s.objection ? s.objection.title : state.sharingWhole ? 'They may see this card: share a tab' : state.warning || s.focusNudge?.text || s.pitchNudge?.text || state.coachNudge?.text;
      const text = alert || (good || open[0] || {}).label || (s.items.length ? 'Every beat covered' : 'No beats on this preset');
      return [h('button', { class: 'line', title: `${text}\nClick to open the card`, 'aria-label': `${s.done} of ${s.total} beats covered. ${text}. Open the card`, onclick: () => call('overlay:collapse', false) },
        why ? statusDot() : null,
        h('span', { class: 'count' }, `${s.done}/${s.total}`),
        h('span', { class: `nx ${alert ? 'alert' : good ? 'good' : ''}` }, text),
        h('span', { class: 'line-open', html: ICON.up }))];
    }

    const parts = [header(s)];
    if (meetingAsk()) parts.push(meetingQuestion(meetingAsk()));
    else if (meetingParked()) parts.push(meetingParked());
    if (state.sharingWhole) parts.push(h('div', { class: 'share-warn', role: 'alert' }, 'You’re sharing your whole screen, so they may see this card. Share a tab or window instead.'));
    else if (state.shareTip) parts.push(h('div', { class: 'share-tip' }, 'Presenting? Share a tab or window, not your entire screen.'));
    if (state.warning) parts.push(h('div', { class: 'warn-line', title: state.warning, onclick: () => call('overlay:open-main', { view: 'settings' }) }, state.warning));
    if (s.focus && !s.focus.skipped) parts.push(focusLine(s.focus));
    if (state.talk) parts.push(talkBar(state.talk));
    if (state.coachNudge && !s.teamNudge) parts.push(h('div', { class: 'coach', role: 'status' }, h('span', { class: 'grow' }, state.coachNudge.text)));
    if (s.teamNudge) parts.push(teamNudge(s.teamNudge));
    if (showBook) { parts.push(playbook()); return parts; }
    if (s.focusNudge && !s.teamNudge) parts.push(h('div', { class: 'pitch', role: 'status' }, h('span', { class: 'pitch-ico', html: ICON.target }), h('span', { class: 'grow' }, s.focusNudge.text), ib('x', 'Dismiss', () => call('call:dismiss-nudge'))));
    else if (s.pitchNudge && !s.teamNudge) parts.push(h('div', { class: 'pitch', role: 'status' }, h('span', { class: 'pitch-ico', html: ICON.target }), h('span', { class: 'grow' }, s.pitchNudge.text), ib('x', 'Dismiss', () => call('call:dismiss-nudge'))));
    if (s.objection) parts.push(objection(s.objection));
    else if (s.brief || state.prepping || state.callBrief) parts.push(briefStrip(s.brief, state.callBrief, state.prepping));
    if (showList) parts.push(fullList(s));
    else if (!s.objection) parts.push(nextBeat(open));
    return parts;
  },
};

// The one habit carried from the rep's last call: on the card all call, ticked like a beat.
function focusLine(f) {
  const doing = f.streak > 0; // already being done: keep it up until it's 3 in a row
  const title = [doing ? 'You’re already doing this. Three calls in a row and it has stuck.' : 'The one thing to work on from your last call.', ...(f.keep || []).map((k) => `Keep doing: ${k.label} (${k.streak} of 3)`)].join('\n');
  return h('div', { class: `focus-line ${f.done ? 'done' : ''}`, title },
    h('span', { class: 'focus-k' }, f.done ? 'Focus done' : doing ? 'Keep doing' : 'Your focus'),
    h('span', { class: 'focus-t' }, f.label),
    doing ? h('span', { class: 'focus-n' }, `${f.streak} of 3`) : null);
}

// You vs them, by time actually spoken (green when they're doing most of the talking).
function talkBar(t) {
  const share = t.lately != null ? t.lately : t.me;
  const target = t.target || 50;
  // Colour by how far you are over this stage's target, not a fixed number.
  const tone = share > target + 15 ? 'hot' : share > target + 5 ? 'warm' : 'good';
  const who = (state.people || []).length ? (state.people.length === 1 ? state.people[0].split(' ')[0] : `${state.people.length} others`) : 'Them';
  return h('div', { class: `talk ${tone}`, title: `Talk time so far: you ${t.me}%, them ${100 - t.me}%${t.lately != null ? `. Last 3 minutes: you ${t.lately}%` : ''}${t.phase ? `. ${t.phase}: aim for about ${target}%` : ''}` },
    h('span', { class: 'talk-l' }, `You ${share}%`),
    h('span', { class: 'talk-bar' }, h('i', { style: `transform:scaleX(${Math.max(0, Math.min(100, share)) / 100})` }), t.target ? h('b', { class: 'talk-aim', style: `left:${target}%` }) : null),
    h('span', { class: 'talk-r' }, t.phase ? `${t.phase} · aim ${target}%` : `${who} ${100 - share}%`));
}

function playbook() {
  const items = state.playbook || [];
  return h('div', { class: 'book' },
    h('div', { class: 'book-head' }, 'Objection playbook'),
    items.map((o) => h('div', { class: `book-item ${bookOpen === o.id ? 'open' : ''}` },
      h('button', { class: 'book-q', onclick: () => { bookOpen = bookOpen === o.id ? null : o.id; render(); } }, o.title),
      bookOpen === o.id ? h('ul', { class: 'book-a' }, o.response.map((r) => h('li', {}, r))) : null,
      bookOpen === o.id && o.caveat ? h('div', { class: 'book-c' }, o.caveat) : null)));
}

function teamNudge(n) {
  return h('div', { class: 'team', role: 'status' },
    h('div', { class: 'top' }, h('span', { class: 'label' }, n.from), ib('x', 'Dismiss', () => call('call:dismiss-nudge'))),
    h('div', { class: 'msg' }, n.text));
}

function shortApp(a) { return String(a).replace(' (Meet / Cal Video)', ''); }

const statusWhy = () => state.warning || state.setupWarning || ((state.audio || {}).me === 'error' ? 'Microphone problem' : null);
function statusDot() {
  const why = statusWhy();
  return h('span', { class: `status ${why ? 'warn' : ''}`, id: 'status', title: why || 'Listening' });
}

// Writing, notes ready and "Meeting over?" use the same small dialog: Cue mark, title, one line
// of detail, then the buttons: the way out first, the main one last, at the right.
function dialog({ title, sub = null, primary = null, secondary = null, close = null, spin = false }) {
  return [h('div', { class: 'dlg' },
    h('div', { class: 'dlg-head' },
      spin ? h('span', { class: 'spin' }) : h('img', { class: 'mark', src: 'assets/logo.svg', alt: '' }),
      h('span', { class: 'dlg-title', title: title || '' }, title),
      close ? ib('x', 'Close', close) : null),
    sub ? h('div', { class: 'dlg-sub' }, sub) : null,
    primary || secondary ? h('div', { class: 'dlg-row' },
      secondary ? h('button', { class: 'btn-ghost', onclick: secondary[1] }, secondary[0]) : null,
      primary ? h('button', { class: 'btn-go', onclick: primary[1] }, primary[0]) : null) : null)];
}

function header(s) {
  return h('div', { class: 'bar' },
    h('img', { class: 'mark', src: 'assets/logo.svg', alt: '' }),
    statusDot(),
    s.total <= 10
      ? h('span', { class: 'dots', title: `${s.done} of ${s.total} beats covered, in any order${s.skippedCount ? ` (${s.skippedCount} not for this call)` : ''}` }, s.items.filter((i) => !i.skipped).map((_, k) => h('i', { class: k < s.done ? 'on' : '' })))
      : h('span', { class: 'count', style: 'flex:1' }, `${s.done}/${s.total}`),
    h('span', { class: 'time', 'data-elapsed': s.startedAt }, fmt(Date.now() - s.startedAt)),
    ib(showList ? 'up' : 'list', showList ? 'Show fewer beats' : 'Show every beat', () => { showList = !showList; showBook = false; if (showList) showBrief = false; render(); }),
    (state.playbook || []).length ? ib('book', showBook ? 'Close the playbook' : 'Objection playbook', () => { showBook = !showBook; showList = false; render(); }) : null,
    ib('notes', 'Open notes', () => call('overlay:open-main', { view: 'live' })),
    ib('min', 'Shrink', () => call('overlay:collapse', true)),
    ib('stop', 'End call and write notes', () => call('call:stop')),
  );
}

// Beats can land in any order: show what fits right now (if the AI sees a
// good moment) and what's still open, not a "next / then" script.
function nextBeat(open) {
  if (justDone && justDone.until > Date.now()) {
    return h('div', { class: 'next' }, h('div', { class: 'done-flash' }, h('span', { html: ICON.check, style: 'display:inline-grid' }), justDone.label));
  }
  if (!open.length) return h('div', { class: 'next' }, h('div', { class: 'all-done' }, 'Every beat covered'));
  const good = open.find((i) => i.id === state.snapshot.goodNow);
  const rest = open.filter((i) => i !== good);
  const line = (i, main) => h('div', { class: `beat ${main ? '' : 'small'}` },
    h('button', { class: 'tick', title: 'Tick it by hand', 'aria-label': `Tick: ${i.label}`, html: ICON.check, onclick: () => call('call:toggle', i.id) }),
    h('span', { class: 'txt', title: i.say ? `${i.label}\nFor them: ${i.say}` : i.label }, i.label, onlyTag(i), main && i.say ? h('span', { class: 'say' }, i.say) : null),
    skipBtn(i));
  return h('div', { class: 'next' },
    good ? h('div', { class: 'label good' }, 'Good moment to') : h('div', { class: 'label' }, `Still to cover · ${open.length}`),
    good ? line(good, true) : null,
    good && state.winHint ? h('div', { class: 'win-hint' }, state.winHint) : null,
    ...(good ? rest.slice(0, 2) : rest.slice(0, 3)).map((i) => line(i, false)),
    (good ? rest.length > 2 : rest.length > 3) ? h('button', { class: 'then', title: 'Show every beat', onclick: () => { showList = true; showBook = false; showBrief = false; render(); } }, `${rest.length - (good ? 2 : 3)} more`) : null);
}

// A beat the prep added for this call only (the preset doesn't have it): a quiet word after it.
function onlyTag(i) {
  return i.extra ? h('span', { class: 'only', title: 'Added for this prospect. It is not in the preset.' }, 'This call') : null;
}

// "Not for this call": the beat leaves the count (bring it back from the full list).
function skipBtn(i) {
  return h('button', { class: 'skip', title: 'Not for this call (doesn’t count against you)', 'aria-label': `Not for this call: ${i.label}`, html: ICON.skip,
    onclick: (e) => { e.stopPropagation(); call('call:skip', { id: i.id, skip: true }); } });
}

function fullList(s) {
  const open = s.items.filter((i) => !i.done && !i.skipped);
  const done = s.items.filter((i) => i.done && !i.skipped);
  const skipped = s.items.filter((i) => i.skipped);
  const row = (i) => h('li', {
    class: ['row', i.done && 'done', i.id === s.goodNow && 'is-next'].filter(Boolean).join(' '),
    title: i.done ? (i.evidence ? `Covered: "${i.evidence}"` : 'Covered') : `Click to tick by hand${i.say ? `\nFor them: ${i.say}` : ''}`,
    onclick: () => call('call:toggle', i.id),
  }, h('span', { class: 'box', html: ICON.check }), h('span', { class: 't' }, i.label, onlyTag(i), !i.done && i.say ? h('span', { class: 'say' }, i.say) : null), i.done ? null : skipBtn(i));
  return h('ul', { class: 'list' },
    [...open, ...done].map(row),
    skipped.length ? h('li', { class: 'list-head' }, `Not for this call · ${skipped.length}`) : null,
    skipped.map((i) => h('li', { class: 'row skipped', title: `${i.skipReason || 'Not for this call'}${i.skipBy === 'manual' ? '' : ' (Cue’s call: bring it back if it fits)'}` },
      h('span', { class: 't' }, h('span', { class: 'lbl' }, i.label), h('span', { class: 'why' }, i.skipBy === 'manual' ? (i.skipReason ? `You: ${i.skipReason}` : 'You set this aside') : `Cue: ${i.skipReason || 'doesn’t fit this call'}`)),
      h('button', { class: 'bring', title: 'Bring it back', 'aria-label': `Bring back: ${i.label}`, onclick: (e) => { e.stopPropagation(); call('call:skip', { id: i.id, skip: false }); } }, h('span', { html: ICON.back }), 'Bring back'))));
}

// Two meetings at this time, on the notification: both are named, neither is chosen for the rep.
function promptMeetings(list) {
  if (!list) return null;
  return h('div', { class: 'pbrief' },
    h('div', { class: 'pbrief-l' }, 'Two meetings at this time. Cue asks which one after you start.'),
    list.map((m) => h('div', { class: 'pbrief-l' }, [m.title, m.when, ...(m.who || [])].filter(Boolean).join(' · '))));
}

// Who they are, from the prep before the call (their website and our past calls).
// The Salesforce brief (who booked it, their size, what they want, their pain) on the
// notification: a few short lines before the call starts.
function promptBrief(b) {
  if (!b || !(b.lines || []).length) return null;
  return h('div', { class: 'pbrief', title: 'From Salesforce, the booking form and their website. "est." marks an estimate.' },
    b.unconfirmed ? h('span', { class: 'brief-guess' }, 'Not confirmed') : null,
    b.lines.slice(0, 4).map((l) => h('div', { class: 'pbrief-l' }, l)));
}

const estOf = (f) => (f.basis === 'estimate' ? `${f.v} (est.)` : f.v);
// About them: the Salesforce brief (cb) and the beats fitted to them (b, from prep). Either
// can be missing; prepping means the fitting is still running.
function briefStrip(b, cb = null, prepping = false) {
  if (!b && !cb) return h('div', { class: 'brief pending' }, h('span', { class: 'spin-s' }), 'Fitting the beats to this prospect…');
  const x = cb?.brief || {};
  const crm = cb ? [
    ...(cb.lines || []).map((l) => ['', l]),
    ...(x.facts || []).filter((f) => f.k === 'Sells' || f.k === 'Project value').map((f) => ['', `${f.k === 'Sells' ? 'Sells' : 'One project'}: ${estOf(f)}`]),
    x.decider?.v ? ['', `Decides: ${x.decider.v}`] : null,
    ...(x.call?.lines || []).map((l) => ['', `On the call: ${l}`]),
    ...(x.call?.quotes || []).map((q) => ['', `They said: “${q}”`]),
    x.wrote ? ['', `Last wrote: ${x.wrote}`] : null,
    ...(x.history || []).map((l) => ['', `Before: ${l}`]),
    ...(x.watch || []).map((l) => ['heads', l]),
    ...(x.ask || []).map((q) => ['', `Ask: ${q}`]),
    x.math ? ['', `The math: ${x.math}`] : null,
    x.opener ? ['', `Open with: ${x.opener}`] : null,
  ].filter(Boolean) : [];
  const fitted = b ? [...b.lines.map((l) => ['', l]), ...b.headsUp.map((l) => ['heads', l])] : [];
  const first = (cb?.lines || [])[0] || (b && (b.lines[0] || b.headsUp[0])) || '';
  // A brief for a meeting that is only the calendar's guess says so, open or closed.
  const guess = !!cb?.unconfirmed;
  return h('div', { class: `brief ${showBrief ? 'open' : ''} ${guess ? 'guess' : ''}` },
    h('button', { class: 'brief-top', 'aria-expanded': String(showBrief), title: showBrief ? 'Hide' : guess ? 'Not confirmed: the brief for the meeting your calendar shows now' : 'About them, from Salesforce, their website and past calls', onclick: () => { showBrief = !showBrief; if (showBrief) showList = false; render(); } },
      h('span', { class: 'brief-k' }, cb?.company || b?.name || b?.domain || 'About them'),
      h('span', { class: 'brief-one' }, guess ? h('span', { class: 'brief-guess' }, 'Not confirmed') : showBrief ? '' : first),
      h('span', { class: 'brief-chev', html: ICON.up })),
    showBrief ? h('ul', { class: 'brief-lines' },
      guess ? h('li', { class: 'heads' }, 'A guess from your calendar. It isn’t on the call until the meeting is confirmed.') : null,
      [...crm, ...(crm.length && fitted.length ? [['sep', '']] : []), ...fitted].map(([k, l]) => (k === 'sep' ? h('li', { class: 'sep' }) : h('li', { class: k }, l))),
      !b && prepping ? h('li', { class: 'pend' }, h('span', { class: 'spin-s' }), 'Fitting the beats to this prospect…') : null) : null);
}

function objection(o) {
  const lines = o.response || [];
  const shown = objMore ? lines : lines.slice(0, 3);
  return h('div', { class: 'obj', role: 'status' },
    h('div', { class: 'top' },
      h('div', { style: 'flex:1;min-width:0' }, h('div', { class: 'label' }, 'They asked'), h('div', { class: 'q', title: o.quote ? `“${o.quote}”` : '' }, o.title)),
      ib('x', 'Dismiss', () => { objMore = false; call('call:dismiss'); })),
    h('ul', {}, shown.map((line) => h('li', {}, line))),
    lines.length > shown.length ? h('button', { class: 'more', onclick: () => { objMore = true; render(); } }, `${lines.length - shown.length} more`) : null,
    o.caveat ? h('div', { class: 'caveat' }, o.caveat) : null,
    (o.links || []).length ? h('div', { class: 'links' }, o.links.map((l) => h('button', { onclick: () => call('shell:open', l.url) }, l.label || 'Open'))) : null,
  );
}

// ---------------------------------------------------------------------------
// Incoming state
// ---------------------------------------------------------------------------

window.cue.on('overlay:state', (next) => {
  if (next.theme) { // the card follows the app: Light, Dark, or the computer's mode
    const t = next.theme === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : next.theme === 'synapse' ? 'dark' : next.theme;
    if (document.documentElement.dataset.theme !== t) document.documentElement.dataset.theme = t;
  }
  if (next.mode === 'live') {
    const s = next.snapshot;
    const done = new Set(s.items.filter((i) => i.done).map((i) => i.id));
    for (const i of s.items) {
      if (i.done && !prevDone.has(i.id) && prevDone.size + 1 >= done.size) {
        justDone = { label: i.label, until: Date.now() + 1600 };
        awakeUntil = Date.now() + 3500;
        setTimeout(() => { justDone = null; update(); }, 1650);
      }
    }
    prevDone = done;
    const objAt = s.objection ? s.objection.at : null;
    if (objAt != null && objAt !== lastObjectionAt) {
      objMore = false;
      awakeUntil = Date.now() + 9000;
      setTimeout(() => card.classList.toggle('awake', Date.now() < awakeUntil), 9100);
      if (next.collapsed) call('overlay:collapse', { open: true }); // Cue opens it, not the person: not remembered as their choice
    }
    lastObjectionAt = objAt;
    if (s.teamNudge && (!state.snapshot || !state.snapshot.teamNudge || state.snapshot.teamNudge.at !== s.teamNudge.at)) {
      if (next.collapsed) call('overlay:collapse', { open: true }); // Cue opens it, not the person: not remembered as their choice
    }
  } else {
    prevDone = new Set();
    lastObjectionAt = null;
    justDone = null;
    showList = false;
    showBrief = false;
  }
  // The app keeps the preset picked on a notification (prompt:preset) and suggests one for the next meeting, so
  // a notification that is replaced, or gets its meeting's name, never starts with the last one's preset.
  selectedPreset = null;
  if (next.mode !== 'prompt') showMore = false;
  state = next;
  card.classList.toggle('awake', Date.now() < awakeUntil || state.mode !== 'live');
  update();
});

// Audio level: the status dot breathes while someone is talking.
window.cue.on('overlay:levels', (lv) => {
  level = Math.min(1, Math.max(lv.me || 0, lv.them || 0) * 3);
  const dot = document.getElementById('status');
  if (dot && !dot.classList.contains('warn')) dot.style.transform = `scale(${(1 + level * 0.6).toFixed(2)})`;
});

setInterval(() => {
  for (const el of document.querySelectorAll('[data-elapsed]')) el.textContent = fmt(Date.now() - Number(el.dataset.elapsed));
}, 1000);

call('call:state').then((s) => { state = s; render(); });
