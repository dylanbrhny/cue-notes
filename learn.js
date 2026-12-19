// Learn: the daily drill session, the course map with levels, streak and XP, and the admin
// drill library. The main process schedules every answer (src/shared/learn.js). This page shows
// the drills, marks the ones it can check itself and sends each answer with call('learn:answer')
// without waiting for the reply, so the session never stops for the network.

const learnLevelNames = ['New', 'Learning', 'Practised', 'Solid', 'Proven on calls'];
const learnGradeNames = ['Again', 'Hard', 'Good', 'Easy'];
const learnWhoNames = { prospect: 'Prospect', rep: 'Rep', coach: 'Coach' };
const learnKindNames = { card: 'Card', choice: 'Choice', rewrite: 'Rewrite', order: 'Order', math: 'Math' };
const learnHalfDay = 36 * 60 * 60 * 1000;

let learnHome = null;    // last learn:home, reused for the streak and today's numbers while the next one loads
let learnSession = null; // the session on screen: drills, position, answers, outbox
const learnUnsent = new Set(); // sessions (on screen or left) that still hold unsent answers
let learnKeys = null;    // the keydown listener of the session, removed when the page is left
let learnLib = null;     // admin drill library: drills, filters and the open editor
let learnNames = {};     // skill id → name, learned from the drills the page has seen

// Every call the page makes. A throw (no cloud, a blocked channel) comes back as { ok: false }.
const learnCall = (ch, arg) => Promise.resolve()
  .then(() => call(ch, arg))
  .then((r) => r ?? { ok: false, error: 'No answer from Cue.' }, (e) => ({ ok: false, error: String(e?.message || e) }));

// learn:drills may come back as a list or as { drills }.
const learnListOf = (r) => (Array.isArray(r) ? r : Array.isArray(r?.drills) ? r.drills : null);

// Grading the page does itself. These mirror gradeChoice, gradeOrder, gradeMath and gradeRewrite
// in src/shared/learn.js (the main process checks again when the answer arrives).
const learnGradeChoice = (picked, answer) => (Number(picked) === Number(answer) ? 2 : 0);
function learnGradeOrder(mine, right) {
  if (!right || !right.length || !mine || mine.length !== right.length) return 0;
  return mine.every((x, i) => x === right[i]) ? 2 : 0;
}
// Within 1% of the answer (exact when the answer is 0). "$12,500" and "4x" are read as numbers.
function learnGradeMath(value, answer) {
  const text = String(value == null ? '' : value).replace(/[$,\sx]/gi, '');
  if (text === '') return 0;
  const v = Number(text);
  if (!Number.isFinite(v) || !Number.isFinite(Number(answer))) return 0;
  const tol = Math.max(Math.abs(Number(answer)) * 0.01, 1e-9);
  return Math.abs(v - Number(answer)) <= tol ? 2 : 0;
}
function learnGradeRewrite(ticked, total) {
  const t = Number(total) || 0;
  const n = Number(ticked) || 0;
  if (t <= 0) return 0;
  if (n >= t) return 2;
  if (n * 2 >= t) return 1;
  return 0;
}
const learnParse = (value) => {
  const text = String(value == null ? '' : value).replace(/[$,\sx]/gi, '');
  if (text === '') return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
};

const learnLevelWord = (n) => learnLevelNames[Math.min(4, Math.max(0, Number(n) || 0))];

// Five dots. The fifth lights only at "Proven on calls", so four dots mean solid.
function learnPips(n, small) {
  const lv = Math.min(4, Math.max(0, Number(n) || 0));
  const lit = lv === 4 ? 5 : lv;
  return h('span', { class: `learn-pips${small ? ' sm' : ''}`, title: learnLevelWord(lv), 'aria-label': learnLevelWord(lv) },
    [0, 1, 2, 3, 4].map((i) => h('i', { class: i < lit ? 'on' : '' })));
}

function learnBar(done, of) {
  const pct = of > 0 ? Math.min(100, Math.round((100 * done) / of)) : 0;
  return h('span', { class: `wb learn-bar${pct === 100 ? ' full' : ''}` }, h('i', { style: `width:${pct}%` }));
}

const learnTile = (num, label) => h('div', { class: 'ws' }, h('b', {}, num), h('span', {}, label));

const learnSectionHead = (title) => h('div', { class: 'section-head' }, h('h2', {}, title));

// The course, as the home page returns it: units with their skill ids.
// Skill names come from learn:home when it sends them, else from the drills seen so far.
function learnIndex(course) {
  const units = (Array.isArray(course) ? course : []).map((u) => ({
    id: u.id,
    name: u.name || u.id,
    skills: (u.skills || []).map((s) => (typeof s === 'string' ? s : s.id)),
  }));
  const map = {};
  for (const u of units) for (const id of u.skills) map[id] = { unit: u.id, unitName: u.name };
  return { units, map };
}
const learnSkillName = (id) => learnNames[id] || String(id).replace(/[-_]+/g, ' ');

// Shown in place of the page when Learn can't open: the reason, and what the user can do.
function learnNotReady(r) {
  const reason = r && r.reason;
  const again = () => go({ view: 'learn' });
  $view.replaceChildren(h('h1', { class: 'page' }, 'Learn'),
    reason === 'client' ? empty(ICON.learn, 'Learn is for the sales team')
      : reason === 'signedout' ? empty(ICON.learn, 'Sign in to use Learn', 'Your drills, streak and progress are saved to your Cue account.',
        h('button', { class: 'btn primary', onclick: () => { sessionStorage.removeItem('cue-offline'); renderSignIn(); } }, 'Sign in'))
        : reason === 'setup' ? errorState('Learn isn’t switched on for the team yet', 'For an admin: the Learn database update has not been run yet.', again)
          : errorState('Learn didn’t load', NOT_LOADED, again));
}

function learnMessage(text) {
  $view.replaceChildren(h('h1', { class: 'page' }, 'Learn'), h('p', { class: 'sub' }, text));
}

async function renderLearn(id) {
  const fresh = pageTicket();
  learnStopKeys();
  learnSession = null;
  if (viewAs) return learnMessage('Not available while viewing as someone.');
  if (id === 'session' || id === 'review' || String(id || '').startsWith('unit:')) return learnStart(fresh, id);
  $view.replaceChildren(pageLoading('Loading…', h('h1', { class: 'page' }, id === 'library' ? 'Drill library' : 'Learn')));
  if (id === 'library') return learnLibraryView(fresh);
  return learnHomeView(fresh);
}

// ---- Home ------------------------------------------------------------------------------------

async function learnHomeView(fresh) {
  const r = await learnCall('learn:home');
  if (!fresh()) return;
  if (r.ready !== true) return learnNotReady(r);
  learnHome = r;
  if (r.names && typeof r.names === 'object') Object.assign(learnNames, r.names);
  const t = r.today || {};
  const goal = t.goal || 15;
  const due = r.due || 0;
  const idx = learnIndex(r.course);
  const levels = r.levels || {};
  const skillLv = levels.skills || {};
  const unitLv = levels.units || {};
  const counts = r.counts || {};
  const practise = (unit) => h('button', { class: 'btn', onclick: () => go({ view: 'learn', id: `unit:${unit}` }) }, 'Practise');

  const sum = h('div', { class: 'learn-sum' },
    learnTile(`${r.streak || 0} ${r.streak === 1 ? 'day' : 'days'}`, 'streak'),
    h('div', { class: 'ws' }, h('b', {}, t.goalMet ? `${t.answers || 0}` : `${t.answers || 0} / ${goal}`), h('span', {}, t.goalMet ? 'answers today · goal met' : 'answers today'), learnBar(t.answers || 0, goal)),
    learnTile(`${r.xpWeek || 0}`, 'XP this week'),
    h('div', { class: 'ws' }, h('b', {}, `${due}`), h('span', {}, 'cards due now'), due > 0 ? h('button', { class: 'link-btn', onclick: () => go({ view: 'learn', id: 'review' }) }, 'Review due cards') : null));

  const actions = h('div', { class: 'row learn-actions' },
    r.me && r.me.admin ? h('button', { class: 'btn', title: `${r.total || 0} stored · ${counts.runtime || 0} built from the preset`, onclick: () => go({ view: 'learn', id: 'library' }) }, 'Drill library') : null,
    h('button', { class: 'btn primary', onclick: () => go({ view: 'learn', id: 'session' }) }, 'Start today’s session'));

  // The focus habit and the weak spots, from the rep's own calls first.
  const real = [];
  if (r.focus) {
    const u = idx.map[r.focus.skill];
    real.push(h('div', { class: 'learn-focus' },
      h('div', { class: 'grow' }, h('b', {}, `${r.focus.streak ? 'Keep doing' : 'Focus habit'}: ${r.focus.label}`), h('span', {}, `${r.focus.streak ? `${r.focus.streak} of ${r.focus.need} counted calls in a row. ` : ''}Drill it here, then use it on the next call.`), (r.focus.keep || []).map((k) => h('span', {}, `Keep doing: ${k.label} (${k.streak} of ${r.focus.need})`))),
      u ? practise(u.unit) : null));
  }
  const weakRow = (w) => {
    const u = idx.map[w.skill];
    return h('div', { class: 'learn-weak' },
      h('div', { class: 'grow' }, h('b', {}, w.name || learnSkillName(w.skill)), h('span', {}, w.note || '')),
      u ? practise(u.unit) : null);
  };
  const focusSkill = r.focus ? r.focus.skill : null;
  const weak = (r.weak || []).filter((w) => w.skill !== focusSkill);
  real.push(...weak.filter((w) => w.source !== 'team').map(weakRow));
  const teamWeak = weak.filter((w) => w.source === 'team').map(weakRow);

  const team = r.me && r.me.admin && Array.isArray(r.team) && r.team.length ? learnTeamTable(r.team, idx) : null;

  const course = idx.units.map((u) => h('div', { class: 'learn-unit' },
    h('div', { class: 'learn-unit-head' },
      h('div', { class: 'grow' }, h('b', {}, u.name), h('span', { class: 'learn-level' }, learnLevelWord(unitLv[u.id]))),
      learnPips(unitLv[u.id]),
      practise(u.id)),
    u.skills.map((id) => h('div', { class: 'learn-skill' },
      h('span', { class: 'grow' }, learnSkillName(id)),
      h('span', { class: 'learn-level' }, learnLevelWord(skillLv[id])),
      learnPips(skillLv[id], true)))));

  $view.replaceChildren(
    pageHead('Learn', actions),
    h('p', { class: 'sub' }, `About five minutes, 12 drills on closing, from the team’s own calls and the coaching checklist${r.presetName ? ` · ${r.presetName}` : ''}.`),
    sum,
    real.length ? learnSectionHead('On your real calls') : null,
    real,
    teamWeak.length ? learnSectionHead('Weak spots across the team') : null,
    teamWeak,
    team ? learnSectionHead('Team') : null,
    team,
    learnSectionHead('Course'),
    r.total === 0 ? h('p', { class: 'learn-note' }, 'The drill library is empty, so the sessions use the preset alone.') : null,
    course);
}

// A day without a time ('2026-12-19'), read as a day on this computer's clock.
function learnDay(day) {
  const t = day ? new Date(`${day}T00:00`) : null;
  return t && t.getTime() === new Date().setHours(0, 0, 0, 0) ? 'Today' : agoText(t?.getTime(), 'Not yet', false);
}

function learnTeamTable(team, idx) {
  const head = h('div', { class: 'learn-tr learn-th' },
    h('span', { class: 'grow' }, 'Name'),
    h('span', { class: 'learn-n' }, 'Streak'),
    h('span', { class: 'learn-n' }, 'Answers'),
    h('span', { class: 'learn-n' }, 'XP'),
    h('span', { class: 'learn-n learn-day' }, 'Last active'),
    h('span', { class: 'learn-units-cell' }, idx.units.map((u, i) => h('span', { class: 'learn-unit-col', title: u.name }, String(i + 1)))));
  const rows = team.map((m) => h('div', { class: 'learn-tr' },
    h('span', { class: 'grow', title: m.name }, m.name || 'Someone'),
    h('span', { class: 'learn-n' }, `${m.streak || 0}`),
    h('span', { class: 'learn-n' }, `${m.answersWeek || 0}`),
    h('span', { class: 'learn-n' }, `${m.xpWeek || 0}`),
    h('span', { class: 'learn-n learn-day' }, learnDay(m.lastDay)),
    h('span', { class: 'learn-units-cell' }, idx.units.map((u) => learnPips((m.units || {})[u.id], true)))));
  // The numbers in the unit columns, named once under the table.
  const legend = h('p', { class: 'learn-note' }, 'Answers and XP are this week’s. Units: ', idx.units.map((u, i) => `${i + 1} ${u.name}`).join(' · '));
  return h('div', {}, h('div', { class: 'learn-table' }, head, rows), legend);
}

// ---- Session ---------------------------------------------------------------------------------

// A session route: today's drills, one unit's drills, or the due cards.
async function learnStart(fresh, id) {
  learnSession = null;
  let opts = {};
  if (id === 'review') opts = { review: true, size: learnHome && learnHome.due ? Math.min(30, learnHome.due) : 12 };
  else if (String(id).startsWith('unit:')) opts = { unit: String(id).slice(5) };
  $view.replaceChildren(pageLoading('Setting up today’s drills…'));
  const r = await learnCall('learn:session', opts);
  if (!fresh()) return;
  if (r.ready === false || !Array.isArray(r.drills)) return learnNotReady(r);
  for (const d of r.drills) if (d.skill && d.skillName) learnNames[d.skill] = d.skillName;
  if (!r.drills.length) {
    const copy = id === 'review'
      ? ['No cards are due', 'Nothing is due right now. Start today’s session to keep going.']
      : String(id).startsWith('unit:')
        ? ['Nothing to practise yet', 'This unit has no drills yet. Pick another unit, or start today’s session.']
        : ['No drills for today', 'The library and the preset have nothing to set today. Pick a unit to practise.'];
    $view.replaceChildren(
      h('h1', { class: 'page' }, copy[0]),
      h('p', { class: 'sub' }, copy[1]),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => go({ view: 'learn' }) }, 'Back to Learn')));
    return;
  }
  learnSession = {
    route: id, queue: r.drills.slice(), pos: 0, total: r.drills.length,
    answers: 0, right: 0, xp: 0, goalMet: false, results: [],
    outbox: [], busy: null, warn: '', ended: false,
    today: (learnHome && learnHome.today) || null, streak: (learnHome && learnHome.streak) || 0,
    ui: null,
  };
  learnSession.ui = learnUi(learnSession.queue[0]);
  learnBindKeys();
  learnShow();
}

// Per-drill state: what has been revealed, picked, compared, checked or typed.
function learnUi(d) {
  const b = d.body || {};
  return {
    revealed: false, picked: null, compared: false, checks: (b.checks || []).map(() => false), value: '',
    order: d.kind === 'order' ? (b.items || []).map((x) => x.id) : [],
    start: d.kind === 'order' ? (b.items || []).map((x) => x.id) : [], sel: 0, checked: false, correct: false,
    hint: '', done: false,
  };
}

function learnShow() {
  const S = learnSession;
  if (!S) return;
  if (S.pos >= S.queue.length) return learnEnd();
  const d = S.queue[S.pos];
  const u = S.ui;
  const top = h('div', { class: 'learn-top' },
    h('span', { class: 'learn-count' }, `${Math.min(S.answers + 1, S.total)} of ${S.total}`),
    learnBar(S.answers, S.total),
    h('button', { class: 'link-btn', onclick: () => learnQuit() }, 'Quit'));
  $view.replaceChildren(h('div', { class: 'learn-session' },
    top,
    S.warn ? h('div', { class: 'banner warn learn-warn' }, S.warn) : null,
    h('div', { class: 'learn-meta' }, `${learnSkillName(d.skill)} · ${d.unitName || ''}`, d.isNew ? ' · new' : ''),
    h('div', { class: 'learn-drill', 'data-kind': d.kind }, [learnQuote(d.body || {}), learnBody(S, d)].flat(Infinity)),
    h('div', { class: 'learn-keys' }, learnKeysHint(d, u).split(/[[\]]/).map((x, i) => (i % 2 ? h('span', { class: 'kbd' }, x) : x)))));
}

// The keys that work right now; each one in brackets is drawn as a key.
function learnKeysHint(d, u) {
  const next = '[Space] or [Enter] for next · [Esc] quits';
  if (d.kind === 'card') return u.revealed ? '[1] to [4] grade it · [Esc] quits' : '[Space] shows the answer · [Esc] quits';
  if (d.kind === 'choice') return u.done ? next : '[A] to [D] or [1] to [4] pick · [Esc] quits';
  if (d.kind === 'rewrite') return u.compared ? next : `[${onMac() ? 'Cmd' : 'Ctrl'}] [Enter] compares · [Esc] quits`;
  if (d.kind === 'order') return u.checked ? next : '[↑] [↓] select · [Alt] [↑] [↓] move · [Enter] checks · [Esc] quits';
  return u.checked ? next : '[Enter] checks · [Esc] quits';
}

// The transcript excerpt, set apart: prospect, rep and coach lines look different, with the source under them.
function learnQuote(b) {
  const lines = Array.isArray(b.quote) ? b.quote : [];
  const src = b.source;
  if (!lines.length && !src) return null;
  // Coaching is not a real call: say so, and print no call outcome for it.
  const coachOnly = lines.length > 0 && lines.every((q) => q.who === 'coach');
  const label = coachOnly ? 'From coaching' : (lines.length ? 'From a real call' : 'Source');
  const outcome = src && src.outcome && !coachOnly ? `Outcome: ${String(src.outcome).charAt(0).toUpperCase()}${String(src.outcome).slice(1)}` : null;
  const parts = src ? [label, src.title, src.date, outcome].filter(Boolean) : [];
  return h('div', { class: 'learn-quote' },
    lines.length ? h('div', { class: 'learn-lines' }, lines.map((q) => h('div', { class: `learn-line ${q.who}` },
      h('span', { class: 'learn-who' }, learnWhoNames[q.who] || q.who),
      h('span', { class: 'learn-said' }, q.text)))) : null,
    parts.length ? h('div', { class: 'learn-source' }, parts.map((p) => h('span', { class: p === outcome ? 'learn-outcome' : 'learn-src-part' }, p))) : null);
}

// A [placeholder] in drill text (for example [price]) is a blank the rep fills in, so it reads as a quiet
// chip rather than a typo. Max 40 characters inside, no nested brackets. Quotes are never chipped.
const learnSlotRe = /\[([^\[\]]{1,40})\]/g;
function learnText(s) {
  const text = s == null ? '' : String(s);
  const out = [];
  let last = 0;
  for (const m of text.matchAll(learnSlotRe)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(h('span', { class: 'learn-slot' }, m[0]));
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function learnBody(S, d) {
  const b = d.body || {};
  const u = S.ui;
  if (d.kind === 'card') return learnCardBody(d, b, u);
  if (d.kind === 'choice') return learnChoiceBody(b, u);
  if (d.kind === 'rewrite') return learnRewriteBody(b, u);
  if (d.kind === 'order') return learnOrderBody(b, u);
  if (d.kind === 'math') return learnMathBody(b, u);
  // A drill this page doesn't know is skipped, not shown broken.
  return [h('p', { class: 'learn-note' }, 'This drill can’t be shown here.'),
    h('div', { class: 'row learn-actions' }, h('button', { class: 'btn primary', onclick: () => learnAdvance(S) }, 'Next'))];
}

function learnCardBody(d, b, u) {
  if (!u.revealed) return [
    h('div', { class: 'learn-prompt' }, learnText(b.front)),
    h('div', { class: 'row learn-actions' },
      h('button', { class: 'btn primary', onclick: () => learnReveal() }, 'Show answer'))];
  return [
    h('div', { class: 'learn-prompt' }, learnText(b.front)),
    h('div', { class: 'learn-back' }, (b.back || []).map((l) => h('p', {}, learnText(l)))),
    b.why ? h('div', { class: 'learn-why' }, learnText(b.why)) : null,
    h('div', { class: 'learn-grades' }, [0, 1, 2, 3].map((g) => h('button', { class: `learn-grade${g === 0 ? ' again' : ''}`, onclick: () => learnGradeCard(g) },
      h('b', {}, learnGradeNames[g]),
      h('small', {}, (d.next || {})[g] || '')))),
  ];
}

function learnChoiceBody(b, u) {
  const opts = b.options || [];
  const answer = Number(b.answer);
  // The text says the result too, so the feedback does not rely on colour. Options are shuffled at
  // runtime, so the letter comes from the options as shown.
  const right = u.picked === answer;
  return [
    h('div', { class: 'learn-prompt' }, learnText(b.prompt)),
    h('div', { class: 'learn-options' }, opts.map((text, i) => {
      let cls = '';
      if (u.picked != null) {
        if (i === Number(b.answer)) cls = 'right';
        else if (i === u.picked) cls = 'wrong';
      }
      return h('button', { class: `learn-opt ${cls}`, disabled: u.picked != null, onclick: () => learnPick(i) },
        h('span', { class: 'learn-letter' }, 'ABCD'[i]),
        h('span', { class: 'learn-opt-text' }, learnText(text)));
    })),
    u.picked != null ? h('div', { class: `learn-result ${right ? 'right' : 'wrong'}`, role: 'status' },
      right ? 'Correct.' : `Not quite. The best answer is ${'ABCD'[answer]}.`) : null,
    u.done && b.why ? h('div', { class: 'learn-why' }, learnText(b.why)) : null,
    u.done ? h('div', { class: 'row learn-actions' }, h('button', { class: 'btn primary', onclick: () => learnNext() }, 'Next')) : null,
  ];
}

function learnRewriteBody(b, u) {
  const total = (b.checks || []).length;
  // The count is updated in place when a box is ticked. A re-render would drop focus, and the next Space would grade the drill.
  const count = h('span', { class: 'learn-note' }, `${u.checks.filter(Boolean).length} of ${total} ticked`);
  return [
    h('div', { class: 'learn-prompt' }, learnText(b.prompt)),
    b.weak ? h('div', { class: 'learn-weak-line' }, h('span', { class: 'learn-who' }, 'Weak line'), h('span', { class: 'learn-said' }, learnText(b.weak))) : null,
    u.compared ? null : [
      h('textarea', { class: 'learn-write', rows: '4', placeholder: 'Write the line you would say', 'aria-label': 'Your line', autofocus: true, value: u.value, oninput: (e) => { u.value = e.target.value; } }),
      h('div', { class: 'row learn-actions' },
        h('button', { class: 'btn primary', onclick: () => learnCompare() }, 'Compare')),
    ],
    u.compared ? [
      // The rep's own line stays on screen next to the model, so the self-check has something to compare against.
      h('div', { class: 'learn-model-label' }, 'Your line'),
      h('div', { class: 'learn-model' }, h('p', {}, u.value.trim() || '(nothing typed)')),
      h('div', { class: 'learn-model-label' }, 'A strong version'),
      h('div', { class: 'learn-model' }, (b.model || []).map((l) => h('p', {}, learnText(l)))),
      h('div', { class: 'learn-model-label' }, 'Tick what your line did'),
      h('div', { class: 'learn-checks' }, (b.checks || []).map((c, i) => h('label', { class: 'learn-check' },
        h('input', { type: 'checkbox', checked: u.checks[i], onchange: (e) => {
          u.checks[i] = e.target.checked;
          count.textContent = `${u.checks.filter(Boolean).length} of ${total} ticked`;
        } }),
        h('span', {}, learnText(c))))),
      h('div', { class: 'row learn-actions' },
        h('button', { class: 'btn primary', onclick: () => learnRewriteNext() }, 'Next'),
        total ? count : null),
    ] : null,
  ];
}

function learnOrderBody(b, u) {
  const labels = new Map((b.items || []).map((x) => [x.id, x.label]));
  const last = u.order.length - 1;
  return [
    h('div', { class: 'learn-prompt' }, learnText(b.prompt)),
    h('ol', { class: 'learn-order' }, u.order.map((id, i) => {
      const mark = u.checked ? (id === (b.answer || [])[i] ? ' right' : ' wrong') : '';
      return h('li', { class: `learn-order-row${i === u.sel && !u.checked ? ' sel' : ''}${mark}`, onclick: () => { if (!u.checked) { u.sel = i; learnShow(); } } },
        h('span', { class: 'learn-num' }, String(i + 1)),
        h('span', { class: 'grow' }, learnText(labels.get(id) || id)),
        u.checked ? null : h('button', { class: 'link-btn', disabled: i === 0, onclick: (e) => { e.stopPropagation(); learnMove(i, -1); } }, 'Up'),
        u.checked ? null : h('button', { class: 'link-btn', disabled: i === last, onclick: (e) => { e.stopPropagation(); learnMove(i, 1); } }, 'Down'));
    })),
    u.hint ? h('div', { class: 'learn-note' }, u.hint) : null,
    u.checked ? [
      h('div', { class: 'learn-model-label' }, 'The right order'),
      h('ol', { class: 'learn-steps' }, (b.answer || []).map((id) => h('li', {}, learnText(labels.get(id) || id)))),
      h('div', { class: 'row learn-actions' }, h('button', { class: 'btn primary', onclick: () => learnNext() }, 'Next')),
    ] : h('div', { class: 'row learn-actions' }, h('button', { class: 'btn primary', onclick: () => learnCheckOrder() }, 'Check')),
  ];
}

function learnNum(v, unit) {
  const s = (Math.round(Number(v) * 100) / 100).toLocaleString([], { maximumFractionDigits: 2 });
  return unit === '$' ? `$${s}` : unit === 'x' ? `${s}x` : s;
}

function learnMathBody(b, u) {
  const input = h('input', { type: 'number', step: 'any', class: 'input learn-num-in', value: u.value, disabled: u.checked, 'aria-label': 'Your answer', autofocus: true,
    oninput: (e) => { u.value = e.target.value; } });
  return [
    h('div', { class: 'learn-prompt' }, learnText(b.prompt)),
    h('div', { class: 'learn-math' },
      b.unit === '$' ? h('span', { class: 'learn-unit-tag' }, '$') : null,
      input,
      b.unit === 'x' ? h('span', { class: 'learn-unit-tag' }, 'x') : null),
    u.hint ? h('div', { class: 'learn-note' }, u.hint) : null,
    u.checked
      ? [
        h('div', { class: `learn-result ${u.correct ? 'right' : 'wrong'}` }, u.correct ? 'Right.' : `Not quite. The answer is ${learnNum(b.answer, b.unit)}.`),
        h('ol', { class: 'learn-steps' }, (b.steps || []).map((s) => h('li', {}, learnText(s)))),
        h('div', { class: 'row learn-actions' }, h('button', { class: 'btn primary', onclick: () => learnNext() }, 'Next')),
      ]
      : h('div', { class: 'row learn-actions' }, h('button', { class: 'btn primary', onclick: () => learnCheckMath() }, 'Check')),
  ];
}

// ---- Answers ---------------------------------------------------------------------------------

// Records one grade for the drill on screen. Again comes back later in the same session, once.
function learnRecord(S, d, grade) {
  if (S.ui.done) return false;
  S.ui.done = true;
  S.answers += 1;
  if (grade >= 2) S.right += 1;
  if (grade === 0 && !d.retry) {
    S.queue.splice(Math.min(S.pos + 4, S.queue.length), 0, { ...d, retry: true });
    S.total += 1;
  }
  learnQueue(S, { key: d.key, grade, kind: d.kind, skill: d.skill });
  return true;
}

function learnAdvance(S) {
  S.pos += 1;
  S.ui = S.pos < S.queue.length ? learnUi(S.queue[S.pos]) : null;
  learnShow();
}

function learnReveal() {
  const S = learnSession;
  if (!S || S.ended || S.ui.revealed) return;
  S.ui.revealed = true;
  learnShow();
}

function learnGradeCard(g) {
  const S = learnSession;
  if (!S || S.ended) return;
  const d = S.queue[S.pos];
  if (!d || d.kind !== 'card' || !S.ui.revealed) return;
  if (learnRecord(S, d, g)) learnAdvance(S);
}

function learnPick(i) {
  const S = learnSession;
  if (!S || S.ended) return;
  const d = S.queue[S.pos];
  if (!d || d.kind !== 'choice' || S.ui.done) return;
  S.ui.picked = i;
  learnRecord(S, d, learnGradeChoice(i, d.body.answer));
  learnShow();
}

function learnCompare() {
  const S = learnSession;
  if (!S || S.ended) return;
  const d = S.queue[S.pos];
  if (!d || d.kind !== 'rewrite' || S.ui.compared) return;
  S.ui.compared = true;
  learnShow();
}

function learnRewriteNext() {
  const S = learnSession;
  if (!S || S.ended) return;
  const d = S.queue[S.pos];
  if (!d || d.kind !== 'rewrite' || !S.ui.compared) return;
  const grade = learnGradeRewrite(S.ui.checks.filter(Boolean).length, S.ui.checks.length);
  if (learnRecord(S, d, grade)) learnAdvance(S);
}

function learnMove(i, dir) {
  const S = learnSession;
  if (!S || S.ui.checked) return;
  const o = S.ui.order;
  const j = i + dir;
  if (j < 0 || j >= o.length) return;
  [o[i], o[j]] = [o[j], o[i]];
  S.ui.sel = j;
  S.ui.hint = '';
  learnShow();
}

function learnCheckOrder() {
  const S = learnSession;
  if (!S || S.ended) return;
  const d = S.queue[S.pos];
  if (!d || d.kind !== 'order' || S.ui.checked) return;
  // An order nobody moved is the shuffled start, which is never the right order: say so rather than grade a guess.
  if (S.ui.order.every((id, i) => id === S.ui.start[i])) {
    S.ui.hint = 'Move an item first, then check.';
    return learnShow();
  }
  S.ui.checked = true;
  learnRecord(S, d, learnGradeOrder(S.ui.order, (d.body.answer || []).slice()));
  learnShow();
}

function learnCheckMath() {
  const S = learnSession;
  if (!S || S.ended) return;
  const d = S.queue[S.pos];
  if (!d || d.kind !== 'math' || S.ui.checked) return;
  const n = learnParse(S.ui.value);
  if (n == null) {
    S.ui.hint = 'Type a number first.';
    return learnShow();
  }
  S.ui.checked = true;
  S.ui.correct = learnGradeMath(S.ui.value, d.body.answer) === 2;
  learnRecord(S, d, S.ui.correct ? 2 : 0);
  learnShow();
}

// Next, after a drill has been answered and shown.
function learnNext() {
  const S = learnSession;
  if (!S || S.ended || !S.ui || !S.ui.done) return;
  learnAdvance(S);
}

// Space and Enter: the one primary step of the drill on screen.
function learnPrimary() {
  const S = learnSession;
  if (!S || S.ended || S.pos >= S.queue.length) return;
  const d = S.queue[S.pos];
  const u = S.ui;
  if (d.kind === 'card') return learnReveal();
  if (d.kind === 'choice') return u.done && learnNext();
  if (d.kind === 'rewrite') return u.compared ? learnRewriteNext() : learnCompare();
  if (d.kind === 'order') return u.checked ? learnNext() : learnCheckOrder();
  if (d.kind === 'math') return u.checked ? learnNext() : learnCheckMath();
  return learnNext();
}

// ---- Outbox: answers are sent in order, a failed one is retried with the next answer ----------

// The answer id is made here, once; every retry of this outbox item sends the same one.
function learnQueue(S, payload) {
  // uid: whose answer this is. The app refuses to save it under any other account.
  S.outbox.push({ ...payload, answer_id: crypto.randomUUID(), uid: (authState.user && authState.user.id) || null });
  learnUnsent.add(S);
  learnFlush(S);
}

function learnFlush(S) {
  if (S.busy) return;
  S.busy = (async () => {
    while (S.outbox.length) {
      const r = await learnCall('learn:answer', S.outbox[0]);
      if (r.ok !== true) {
        // The app refused this payload for good (drop): keeping it would block every later answer.
        if (r.drop) { S.outbox.shift(); learnLost(S); continue; }
        learnWarn(S); learnRetryLater(S); return;
      }
      S.outbox.shift();
      S.tries = 0;
      learnApplied(S, r);
    }
    // Everything is saved now, so a banner from an earlier failure is no longer true. A lost answer stays reported.
    if (S.warn && !S.lost) { S.warn = ''; if (learnSession === S) $view.querySelector('.learn-warn')?.remove(); }
  })().finally(() => { S.busy = null; if (!S.outbox.length) learnUnsent.delete(S); });
}

// A failed send is tried again by itself (5 seconds, then longer, a minute at most), so the answers
// still go out when the rep stops answering or leaves the page. Quit empties the outbox, which ends it.
function learnRetryLater(S) {
  if (S.retry || (S.tries || 0) >= 60) return; // about an hour of trying, then only the next answer sends it
  S.tries = (S.tries || 0) + 1;
  S.retry = setTimeout(() => { S.retry = null; if (S.outbox.length) learnFlush(S); }, Math.min(60000, 5000 * S.tries));
}

// The account changed (sign out, or someone else signed in): answers still unsent belong to the
// account that left, so they are dropped with their timers and never reach the next account.
function learnReset() {
  for (const S of learnUnsent) { S.outbox = []; clearTimeout(S.retry); S.retry = null; }
  learnUnsent.clear();
  learnStopKeys();
  learnSession = null;
}

// A dropped answer is not saved and never will be, so the page says so and keeps saying so.
function learnLost(S) {
  S.lost = true;
  S.warn = 'An answer could not be saved and is not counted.';
  if (learnSession === S) { $view.querySelector('.learn-warn')?.remove(); learnShowWarn(S); }
}

function learnApplied(S, r) {
  if (r.today) { S.today = r.today; if (learnHome) learnHome.today = r.today; }
  if (r.streak != null) { S.streak = r.streak; if (learnHome) learnHome.streak = r.streak; }
  S.xp += Number(r.xp) || 0;
  if (r.goalJustMet) S.goalMet = true;
  const t = new Date(r.progress && r.progress.dueAt).getTime();
  S.results.push({ dueAt: Number.isFinite(t) ? t : 0 });
}

// One banner per session. The session goes on; the page doesn't redraw, so a typed line survives.
function learnWarn(S) {
  if (S.warn) return;
  S.warn = S.ended
    ? 'Some answers didn’t save, so they are not counted in your progress yet.'
    : 'Couldn’t save an answer just now. The session goes on, and Cue keeps trying to send it.';
  if (learnSession === S) learnShowWarn(S);
}

// The banner on whatever page the session is showing (the drill or the end screen).
function learnShowWarn(S) {
  const box = $view.querySelector('.learn-session');
  if (!box || !S.warn || box.querySelector('.learn-warn')) return;
  box.prepend(h('div', { class: 'banner warn learn-warn' }, S.warn,
    S.ended ? h('button', { class: 'link-btn', onclick: () => learnFlush(S) }, ' Try again') : null));
}

// ---- Keys ------------------------------------------------------------------------------------

function learnOnPage() {
  return !!learnSession && route.view === 'learn' && route.id === learnSession.route && !!$view.querySelector('.learn-session');
}

function learnBindKeys() {
  learnStopKeys();
  learnKeys = learnKey;
  document.addEventListener('keydown', learnKeys);
}

// go() has no leave hook, so a listener left behind removes itself on the next key and does nothing.
function learnStopKeys() {
  if (learnKeys) document.removeEventListener('keydown', learnKeys);
  learnKeys = null;
}

function learnKey(e) {
  if (!learnOnPage()) return learnStopKeys();
  const S = learnSession;
  if (e.isComposing) return;
  const el = e.target;
  const tag = el && el.tagName;
  const typing = tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable || (tag === 'INPUT' && !['checkbox', 'radio', 'button'].includes(el.type));
  const mod = e.metaKey || e.ctrlKey;
  if (typing) {
    // Esc leaves the field and keeps what was typed; a second Esc on the page quits.
    if (e.key === 'Escape') { e.preventDefault(); return el.blur(); }
    // Typing keeps its keys. Enter acts in a number box; Cmd or Ctrl with Enter acts anywhere.
    if (e.key === 'Enter' && !e.repeat && (mod || tag === 'INPUT')) { e.preventDefault(); learnPrimary(); }
    return;
  }
  if (e.repeat) return;
  if (e.key === 'Enter' && mod) { e.preventDefault(); return learnPrimary(); }
  // Other shortcuts (Cmd+C, Cmd+1) and the buttons' own Enter and Space are left alone.
  if (e.key === 'Escape') { e.preventDefault(); return learnQuit(); }
  if (e.metaKey || e.ctrlKey) return;
  // Buttons keep their own Enter and Space. A checkbox keeps Space (it toggles); Enter moves the drill on.
  if (tag === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) return;
  if (tag === 'INPUT' && el.type === 'checkbox' && e.key === ' ') return;
  // Space does not check an order (a stray Space would grade it while it is still being put in order). Enter does.
  if (e.key === ' ' && S.queue[S.pos] && S.queue[S.pos].kind === 'order' && S.ui && !S.ui.checked) { e.preventDefault(); return; }
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); return learnPrimary(); }
  const d = S.queue[S.pos];
  const u = S.ui;
  if (!d || !u) return;
  if (d.kind === 'order' && !u.checked && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault();
    const dir = e.key === 'ArrowUp' ? -1 : 1;
    if (e.altKey) return learnMove(u.sel, dir);
    u.sel = Math.max(0, Math.min(u.order.length - 1, u.sel + dir));
    return learnShow();
  }
  if (e.altKey) return;
  if (/^[1-4]$/.test(e.key)) {
    const n = Number(e.key);
    if (d.kind === 'card' && u.revealed) { e.preventDefault(); return learnGradeCard(n - 1); }
    if (d.kind === 'choice' && !u.done && n <= (d.body.options || []).length) { e.preventDefault(); return learnPick(n - 1); }
    return;
  }
  if (d.kind === 'choice' && !u.done && /^[a-d]$/i.test(e.key)) {
    const i = 'abcd'.indexOf(e.key.toLowerCase());
    if (i < (d.body.options || []).length) { e.preventDefault(); learnPick(i); }
  }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') e.preventDefault();
}

// Esc quits. The confirm only comes up once an answer has been given, and the queue of
// unsent answers is dropped with the session.
async function learnQuit() {
  const S = learnSession;
  const unsaved = S ? S.outbox.length : 0;
  if (unsaved) {
    if (!await askFirst({ title: 'Quit anyway?', words: `${unsaved} ${unsaved === 1 ? 'answer has' : 'answers have'} not saved and will be lost.`, confirm: 'Quit', danger: true })) return;
  } else if (S && !S.ended && S.answers > 0 && !await askFirst({ title: 'Quit this session?', words: 'Answers you gave are kept.', confirm: 'Quit' })) return;
  if (learnSession !== S) return;
  if (S) { S.outbox = []; clearTimeout(S.retry); S.retry = null; learnUnsent.delete(S); }
  learnSession = null;
  learnStopKeys();
  go({ view: 'learn' });
}

function learnDone() {
  learnSession = null;
  learnStopKeys();
  go({ view: 'learn' });
}

// The end screen: what was answered, what comes back, and the goal.
function learnEnd() {
  const S = learnSession;
  S.ended = true;
  S.ui = null;
  const acc = S.answers ? Math.round((100 * S.right) / S.answers) : 0;
  const now = Date.now();
  const soon = S.results.filter((x) => x.dueAt && x.dueAt - now < learnHalfDay).length;
  const later = S.results.filter((x) => x.dueAt && x.dueAt - now >= learnHalfDay).length;
  const goal = (S.today && S.today.goal) || 15;
  const answersToday = S.today && S.today.answers != null ? S.today.answers : S.answers;
  $view.replaceChildren(h('div', { class: 'learn-session' },
    h('h1', { class: 'page' }, 'Session done'),
    h('p', { class: 'sub' }, S.answers ? `${S.answers} answers · ${acc}% right` : 'Nothing answered this time.'),
    h('div', { class: 'learn-sum' },
      learnTile(`${S.answers}`, 'answers'),
      learnTile(`${acc}%`, 'right'),
      learnTile(`${S.xp}`, 'XP earned'),
      learnTile(`${S.streak || 0} ${S.streak === 1 ? 'day' : 'days'}`, 'streak')),
    h('div', { class: 'learn-goal' },
      h('span', { class: 'grow' }, S.goalMet || answersToday >= goal ? `Daily goal met · ${answersToday} answers today` : `Today: ${answersToday} of ${goal} answers`),
      learnBar(answersToday, goal)),
    learnSectionHead('Coming back'),
    h('div', { class: 'learn-back-list' },
      soon || later ? null : h('p', {}, 'Nothing scheduled yet.'),
      soon ? h('p', {}, `${soon} ${soon === 1 ? 'card' : 'cards'} come back within a day.`) : null,
      later ? h('p', {}, `${later} ${later === 1 ? 'card' : 'cards'} come back in a few days.`) : null),
    h('div', { class: 'row learn-actions' },
      h('button', { class: 'btn primary', onclick: () => go({ view: 'learn', id: S.route }) }, 'Go again'),
      h('button', { class: 'btn', onclick: () => learnDone() }, 'Done'))));
  if (S.warn) learnShowWarn(S);
  if (S.outbox.length) learnFlush(S);
  // Focus moves after this key has finished, so the Enter that ended the session cannot also press the button.
  setTimeout(() => $view.querySelector('.learn-actions .btn.primary')?.focus(), 0);
}

// ---- Admin: the drill library -----------------------------------------------------------------

async function learnLibraryView(fresh) {
  const [home, r] = await Promise.all([learnCall('learn:home'), learnCall('learn:drills')]);
  if (!fresh()) return;
  if (home.ready !== true) return learnNotReady(home);
  if (!(home.me && home.me.admin)) return learnMessage('Only admins manage the drill library.');
  const list = r.error ? null : learnListOf(r);
  if (!list) {
    $view.replaceChildren(
      h('button', { class: 'link-btn back', onclick: () => go({ view: 'learn' }) }, ico('left'), 'Learn'),
      h('h1', { class: 'page' }, 'Drill library'),
      errorState('The drill library didn’t load', r.error || NOT_LOADED, renderView));
    return;
  }
  if (home.names && typeof home.names === 'object') Object.assign(learnNames, home.names);
  learnLib = { drills: list, runtime: (home.counts || {}).runtime || 0, idx: learnIndex(home.course), filter: { unit: '', kind: '', active: 'active', text: '' }, form: null, msg: null, view: null };
  learnLibDraw();
}

// Everything in the library view is redrawn from learnLib. The page is left alone when the
// route has moved on, so a slow save never paints over another page.
function learnLibDraw() {
  if (route.view !== 'learn' || route.id !== 'library') return;
  const L = learnLib;
  if (!L) return;
  const f = L.filter;
  const msg = L.msg ? learnLibMsg(L.msg) : null;
  const head = (...right) => [
    h('button', { class: 'link-btn back', onclick: () => go({ view: 'learn' }) }, ico('left'), 'Learn'),
    pageHead('Drill library', ...right),
    h('p', { class: 'sub' }, `The drills the team practises. Changes reach everyone the next time they start a session. The ${L.runtime} drills built from the coaching preset are not listed here.`),
    msg,
  ];
  if (L.form) {
    $view.replaceChildren(...head(), learnEditor(L));
    return;
  }
  const fileInput = h('input', { type: 'file', accept: '.json,application/json', class: 'learn-hide', onchange: (e) => learnImport(e.target) });
  const tools = [fileInput,
    h('button', { class: 'btn', onclick: () => fileInput.click() }, 'Import file…'),
    h('button', { class: 'btn primary', onclick: () => { L.form = learnFormFor(null, L); L.msg = null; learnLibDraw(); } }, 'Add a drill')];
  const sel = (value, opts, onchange) => h('select', { class: 'input learn-filter', onchange: (e) => onchange(e.target.value) },
    opts.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
  const filters = h('div', { class: 'row learn-filters' },
    searchField('Search text, source or ref', { value: f.text, oninput: (e) => { f.text = e.target.value; learnLibList(L); } }),
    sel(f.unit, [['', 'All units'], ...L.idx.units.map((u) => [u.id, u.name])], (v) => { f.unit = v; learnLibDraw(); }),
    sel(f.kind, [['', 'All kinds'], ['card', 'Cards'], ['choice', 'Choice'], ['rewrite', 'Rewrite']], (v) => { f.kind = v; learnLibDraw(); }),
    sel(f.active, [['active', 'Active'], ['inactive', 'Inactive'], ['all', 'All']], (v) => { f.active = v; learnLibDraw(); }));
  const note = h('p', { class: 'learn-note' });
  const list = h('div', { class: 'learn-lib-list' });
  L.view = { note, list };
  $view.replaceChildren(...head(...tools), filters, note, list);
  learnLibList(L);
}

// The drills that pass the filters. The text search matches the front or prompt, the source title, the ref and the skill.
function learnLibShown(L) {
  const f = L.filter;
  const q = String(f.text || '').trim().toLowerCase();
  return L.drills.filter((d) => (!f.unit || (L.idx.map[d.skill] || {}).unit === f.unit)
    && (!f.kind || d.kind === f.kind)
    && (f.active === 'all' || (f.active === 'active') === (d.active !== false))
    && (!q || learnLibSearchText(d).includes(q)));
}
function learnLibSearchText(d) {
  const b = d.body || {};
  const src = b.source || {};
  return [d.kind === 'card' ? b.front : b.prompt, src.title, b.ref, learnSkillName(d.skill)].filter(Boolean).join(' ').toLowerCase();
}
// Redraws only the count and the rows, so the search box keeps its focus while typing.
function learnLibList(L) {
  const v = L.view;
  if (!v || !v.list || !v.list.isConnected) return;
  const shown = learnLibShown(L);
  v.note.textContent = `${shown.length} shown · ${L.drills.length} stored`;
  v.list.replaceChildren(...(shown.length
    ? shown.map((d) => learnLibRow(L, d))
    : [h('div', { class: 'placeholder' }, L.drills.length ? 'No drills match these filters.' : 'No drills yet. Add one, or import a file.')]));
}

function learnLibMsg(m) {
  if (m.error) return h('div', { class: 'banner warn' }, m.error);
  return h('div', { class: 'learn-msg' },
    m.ok ? h('div', { class: 'banner' }, m.ok) : null,
    m.rejected && m.rejected.length ? h('div', { class: 'learn-rejected' }, m.rejected.map((x) => h('div', {}, `Drill ${Number(x.index) + 1}: ${[].concat(x.errors || []).join(' ')}`))) : null);
}

function learnLibRow(L, d) {
  const title = d.kind === 'card' ? (d.body || {}).front : (d.body || {}).prompt;
  const u = L.idx.map[d.skill];
  const ref = (d.body || {}).ref;
  const parts = [ref ? `Ref ${ref}` : null, learnSkillName(d.skill), u ? u.unitName : null, d.active === false ? 'inactive' : null].filter(Boolean);
  return h('div', { class: `learn-lib-row${d.active === false ? ' off' : ''}` },
    h('span', { class: 'chip' }, learnKindNames[d.kind] || d.kind),
    h('div', { class: 'grow' }, h('b', {}, title || '(no text)'), h('span', {}, parts.join(' · '))),
    h('div', { class: 'row learn-row-actions' },
      h('button', { class: 'link-btn', onclick: () => { L.form = learnFormFor(d, L); L.msg = null; learnLibDraw(); } }, 'Edit'),
      h('button', { class: 'link-btn', onclick: () => learnSaveDrill(d, { active: d.active === false }) }, d.active === false ? 'Activate' : 'Deactivate'),
      h('button', { class: 'link-btn danger', onclick: () => learnDeleteDrill(d) }, 'Delete')));
}

// The editor's fields, kept as plain text in L.form until Save.
function learnFormFor(d, L) {
  const b = (d && d.body) || {};
  const src = b.source || {};
  const lines = (a) => (Array.isArray(a) ? a.join('\n') : '');
  const skills = L.idx.units.flatMap((u) => u.skills);
  return {
    id: d ? d.id : null,
    kind: d ? d.kind : 'card',
    skill: d ? d.skill : (skills[0] || ''),
    active: d ? d.active !== false : true,
    front: b.front || '', back: lines(b.back), why: b.why || '',
    prompt: b.prompt || '', weak: b.weak || '', options: lines(b.options),
    answer: b.answer != null ? String(Number(b.answer) + 1) : '1',
    model: lines(b.model), checks: lines(b.checks),
    quote: Array.isArray(b.quote) ? b.quote.map((q) => `${q.who}: ${q.text}`).join('\n') : '',
    srcTitle: src.title || '', srcDate: src.date || '', srcOutcome: src.outcome || '',
  };
}

function learnEditor(L) {
  const f = L.form;
  const area = (label, key, rows, hint) => field(label, h('textarea', { rows: String(rows), value: f[key], oninput: (e) => { f[key] = e.target.value; } }), hint);
  const text = (label, key, hint) => field(label, h('input', { type: 'text', value: f[key], oninput: (e) => { f[key] = e.target.value; } }), hint);
  const skills = L.idx.units.flatMap((u) => u.skills.map((id) => [id, `${u.name} · ${learnSkillName(id)}`]));
  const kindSel = h('select', { class: 'input', onchange: (e) => { f.kind = e.target.value; learnLibDraw(); } },
    [['card', 'Card: flip and grade'], ['choice', 'Choice: pick the answer'], ['rewrite', 'Rewrite: write a better line']]
      .map(([v, t]) => h('option', { value: v, selected: v === f.kind }, t)));
  const skillSel = h('select', { class: 'input', onchange: (e) => { f.skill = e.target.value; } },
    skills.map(([v, t]) => h('option', { value: v, selected: v === f.skill }, t)));
  const outSel = h('select', { class: 'input', onchange: (e) => { f.srcOutcome = e.target.value; } },
    [['', 'Not known'], ['won', 'Won'], ['lost', 'Lost'], ['open', 'Open']].map(([v, t]) => h('option', { value: v, selected: v === f.srcOutcome }, t)));
  const kindFields = f.kind === 'card'
    ? [text('Front', 'front', 'The objection or question, one line.'), area('Back', 'back', 4, 'The answer, one line per row.'), area('Why it works', 'why', 2, 'Optional.')]
    : f.kind === 'choice'
      ? [text('Prompt', 'prompt'), area('Options', 'options', 4, 'One per line, two to four.'), text('Right answer (1 to 4)', 'answer', 'The number of the right option.'), area('Why', 'why', 2, 'Shown after the answer.')]
      : [text('Prompt', 'prompt'), text('Weak line', 'weak', 'Optional. The line a rep would say today.'), area('Model line', 'model', 3, 'A strong version, one line per row.'), area('Checks', 'checks', 3, 'Two to four things a good line does, one per line.')];
  const actions = h('div', { class: 'row learn-actions' },
    h('button', { class: 'btn primary', onclick: () => learnSaveForm(L) }, 'Save drill'),
    h('button', { class: 'btn ghost', onclick: () => { L.form = null; L.msg = null; learnLibDraw(); } }, 'Cancel'));
  return h('div', { class: 'panel learn-form' },
    field('Kind', kindSel),
    field('Skill', skillSel),
    ...kindFields,
    area('Real call excerpt', 'quote', 4, 'Optional. One line per speaker turn: prospect: …, rep: … or coach: …'),
    text('Source title', 'srcTitle', 'Optional. The call the excerpt is from.'),
    text('Source date', 'srcDate', 'Optional.'),
    field('Outcome', outSel),
    h('label', { class: 'learn-check' },
      h('input', { type: 'checkbox', checked: f.active, onchange: (e) => { f.active = e.target.checked; } }),
      h('span', {}, 'Active: this drill can come up in sessions')),
    actions);
}

// The drill body as the database stores it. Lines are trimmed and empty ones dropped.
function learnBuildBody(f) {
  const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const quote = [];
  for (const l of lines(f.quote)) {
    const m = l.match(/^(prospect|rep|coach)\s*:\s*(.+)$/i);
    if (!m) return { error: `A quote line needs “prospect:”, “rep:” or “coach:” first: ${l}` };
    quote.push({ who: m[1].toLowerCase(), text: m[2].trim() });
  }
  const b = {};
  if (f.kind === 'card') {
    Object.assign(b, { front: f.front.trim(), back: lines(f.back) });
    if (f.why.trim()) b.why = f.why.trim();
  } else if (f.kind === 'choice') {
    Object.assign(b, { prompt: f.prompt.trim(), options: lines(f.options), answer: Number(f.answer) - 1 });
    if (f.why.trim()) b.why = f.why.trim();
  } else {
    Object.assign(b, { prompt: f.prompt.trim(), model: lines(f.model), checks: lines(f.checks) });
    if (f.weak.trim()) b.weak = f.weak.trim();
  }
  if (quote.length) b.quote = quote;
  if (f.srcTitle.trim()) b.source = { title: f.srcTitle.trim(), date: f.srcDate.trim() || undefined, outcome: f.srcOutcome || null };
  return { body: b };
}

async function learnSaveForm(L) {
  // One save at a time: a second click before the first returns would insert the same new drill twice.
  if (L.saving) return;
  L.saving = true;
  try {
    const f = L.form;
    const built = learnBuildBody(f);
    if (built.error) { L.msg = { error: built.error }; return learnLibDraw(); }
    const drill = { kind: f.kind, skill: f.skill, body: built.body, active: f.active };
    if (f.id) drill.id = f.id;
    const r = await learnCall('learn:drill:save', { drill });
    if (route.id !== 'library' || L !== learnLib) return;
    if (r.ok === false || r.error) {
      L.msg = { error: r.error || [].concat(r.errors || []).join(' ') || 'The drill wasn’t saved.' };
      return learnLibDraw();
    }
    L.form = null;
    L.msg = { ok: 'Saved.' };
    await learnLibReload(L);
  } finally { L.saving = false; }
}

// Turns a row's active flag on or off, keeping the rest of the drill as it is.
async function learnSaveDrill(d, change) {
  const L = learnLib;
  const r = await learnCall('learn:drill:save', { drill: { id: d.id, kind: d.kind, skill: d.skill, body: d.body, active: change.active } });
  if (route.id !== 'library' || L !== learnLib) return;
  L.msg = r.ok === false || r.error ? { error: r.error || 'The drill wasn’t changed.' } : null;
  await learnLibReload(L);
}

async function learnDeleteDrill(d) {
  if (!await askFirst({ title: 'Delete this drill?', words: 'It can’t be undone.', confirm: 'Delete', danger: true })) return;
  const L = learnLib;
  const r = await learnCall('learn:drill:delete', { id: d.id });
  if (route.id !== 'library' || L !== learnLib) return;
  L.msg = r.ok === false || r.error ? { error: r.error || 'The drill wasn’t deleted.' } : { ok: 'Deleted.' };
  await learnLibReload(L);
}

async function learnLibReload(L) {
  const r = await learnCall('learn:drills');
  if (route.id !== 'library' || L !== learnLib) return;
  const list = learnListOf(r);
  if (list) L.drills = list;
  else L.msg = { error: r.error || 'The drill library can’t load right now.' };
  learnLibDraw();
}

// Reads a JSON file of drills and sends it to the database. The rejected ones are listed by number.
async function learnImport(input) {
  const L = learnLib;
  const file = input.files && input.files[0];
  if (!file || !L) return;
  let list = null;
  try {
    const data = JSON.parse(await file.text());
    list = Array.isArray(data) ? data : data && data.drills;
  } catch (e) {
    L.msg = { error: 'That file isn’t valid JSON.' };
    return learnLibDraw();
  }
  if (!Array.isArray(list)) {
    L.msg = { error: 'The file needs a list of drills.' };
    return learnLibDraw();
  }
  const r = await learnCall('learn:import', { drills: list });
  if (route.id !== 'library' || L !== learnLib) return;
  L.msg = r.ok === false || r.error
    ? { error: r.error || 'The import didn’t finish.' }
    : { ok: `Added ${r.added || 0}, updated ${r.updated || 0}.`, rejected: r.rejected || [] };
  await learnLibReload(L);
}
