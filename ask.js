// Ask Cue: chat with the team's meetings. A full page laid out like the Master Inbox's Ask AI,
// with saved chats like ChatGPT (the newest under the box, All chats with search and delete),
// and a box docked at the bottom of each call and folder (those chats stay in memory, per
// call or folder). Each question sends the last turns along, so follow-ups work. Answers
// stream in: the steps Cue takes ("Searching calls…"), then the answer as it is written.

const askThreads = new Map(); // docked chats: scope (call id, folder:<id>) -> [{ role, text, used, pending, error, wait }]
const askClosed = new Set();   // docked chats the user closed (scope), so a repaint keeps them closed
const askDrafts = new Map();   // what's typed and not asked yet, by box ('page' or a docked chat's scope), kept when it is drawn again
let askRoute = null;           // the route the page was last drawn for: a new visit puts the cursor in the box

// ---- saved chats ---------------------------------------------------------------------------
// The Ask Cue page's chats live in this computer's (or browser's) localStorage, under the
// signed-in person's id: someone else signing in here never sees them. Newest first.
// A chat: { id, title, createdAt, updatedAt, messages: [{ role, text, used?, steps?, model?, error?, stopped? }] }.
// Answers still being written are never saved; the question is, and the answer is saved
// into the chat it was asked in when it lands, wherever the page is by then.
const ASK_KEEP = 200;
// About 3 MB of the browser's ~5 MB per site: the web app keeps its sign-in and settings in
// the same storage, and everyone who signs in on this computer has their own list.
const ASK_BYTES = 1_500_000;
let askStore = null;          // { owner, chats } for whoever is signed in now
let askOpenId = null;         // the chat on the page (null: the empty page)
let askAll = false;           // the All chats list is showing
let askFilter = '';           // All chats' search box
const askSeeded = new Set();  // demo: owners whose sample chats were put back this session
const askGone = new Set();    // chats deleted here, so another tab's copy of the list can't bring them back

// Someone else signed in, or nobody is: forget what's in memory (the answers can quote calls
// only the last person could see), and stop answers still being written. Saved chats stay
// saved, under their owner.
function askReset() {
  for (const m of askLive.values()) askStop(m);
  askThreads.clear(); askClosed.clear(); askDrafts.clear(); askStore = null; askOpenId = null; askAll = false; askFilter = '';
}

const askKey = (owner) => `cue-ask-chats:${owner}`;
const askId = () => { try { return crypto.randomUUID(); } catch { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`; } };
// The chat's name: its first question, on one line, cut at a word near 60 characters.
function askTitle(q) {
  const t = String(q || '').replace(/\s+/g, ' ').trim();
  if (t.length <= 60) return t || 'New chat';
  const cut = t.slice(0, 60);
  const at = cut.lastIndexOf(' ');
  return `${(at > 30 ? cut.slice(0, at) : cut).replace(/[\s,.;:!?-]+$/, '')}…`;
}
// Today: the time. Before: the day ("Nov 24"), with the year when it isn't this one.
function askDay(ms) {
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}

// What is saved for one message / chat: plain fields only (no pending answers, no live state).
function askSaved(m) {
  return { role: m.role, text: String(m.text || ''), ...(m.used?.length ? { used: m.used.slice(0, 40).map((u) => ({ id: String(u.id), title: String(u.title || ''), ...(u.at ? { at: u.at } : {}) })) } : {}), ...(m.steps?.length ? { steps: m.steps.slice(0, 20).map((t) => String(t).slice(0, 140)) } : {}), ...(m.model ? { model: String(m.model).slice(0, 60) } : {}), ...(m.error ? { error: true } : {}), ...(m.stopped ? { stopped: true } : {}) };
}
function askSavedChat(c) {
  return { id: c.id, title: c.title, createdAt: c.createdAt, updatedAt: c.updatedAt, messages: c.messages.filter((m) => !m.pending).map(askSaved) };
}
// A chat read back from storage, checked field by field (it is only ever shown as text or
// through the markdown cleaner, but a damaged entry should not break the page).
function askClean(c) {
  if (!c || typeof c !== 'object' || typeof c.id !== 'string' || !Array.isArray(c.messages)) return null;
  const messages = c.messages.filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string').map((m) => askSaved({
    ...m, used: Array.isArray(m.used) ? m.used.filter((u) => u && typeof u.id === 'string') : null, steps: Array.isArray(m.steps) ? m.steps : null,
  }));
  if (!messages.length) return null;
  // Closed (or reloaded) before its answer came: say so, rather than end on a bare question.
  if (messages[messages.length - 1].role === 'user') messages.push({ role: 'assistant', text: '', stopped: true });
  const now = Date.now();
  const createdAt = Number(c.createdAt) || now;
  return { id: c.id.slice(0, 64), title: typeof c.title === 'string' && c.title.trim() ? c.title.slice(0, 120) : askTitle(messages[0].text), createdAt, updatedAt: Number(c.updatedAt) || createdAt, messages };
}
function askRead(owner) {
  try {
    const v = JSON.parse(localStorage.getItem(askKey(owner)) || '[]');
    return (Array.isArray(v) ? v : []).map(askClean).filter(Boolean).sort((a, b) => b.updatedAt - a.updatedAt);
  } catch { return []; }
}
const askQuota = (e) => !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014);
// Saves the newest 200, within ASK_BYTES (the oldest go first; the newest is always kept).
// When storage is full anyway, older chats go a few at a time until it fits, but what was
// saved before is never replaced by an empty list. Returns the ids saved (null: nothing written).
function askWrite(owner, chats) {
  const list = chats.slice().sort((a, b) => b.updatedAt - a.updatedAt).slice(0, ASK_KEEP).map(askSavedChat).filter((c) => c.messages.length);
  const parts = list.map((c) => JSON.stringify(c));
  let n = parts.length;
  let size = parts.reduce((t, p) => t + p.length + 1, 1);
  while (n > 1 && size > ASK_BYTES) size -= parts[--n].length + 1;
  for (;;) {
    try { localStorage.setItem(askKey(owner), `[${parts.slice(0, n).join(',')}]`); return new Set(list.slice(0, n).map((c) => c.id)); } catch (e) {
      if (!askQuota(e) || n <= 1) return null;
      n = Math.max(1, n - Math.ceil(n / 10));
    }
  }
}
// Sample chats for the demo and screenshots (made-up accounts, nobody real).
function askDemoChats() {
  const now = Date.now();
  const at = (h) => now - h * 3600_000;
  const chat = (id, h, q, a, used) => ({ id, title: askTitle(q), createdAt: at(h + 0.1), updatedAt: at(h), messages: [{ role: 'user', text: q }, { role: 'assistant', text: a, used, steps: used.length ? ['Searching calls…', used.length === 1 ? 'Reading a call…' : `Reading ${used.length} calls…`] : ['Searching calls…'], model: 'claude-sonnet-5-5' }] });
  return [
    chat('demo-waiting', 2, 'Which prospects are waiting on us for a next step?', 'Three are waiting on us:\n\n- **Redline Supplies**: asked for the 5-meeting pack pricing in writing. Due Friday.\n- **Brightwell**: wants two example calls from their industry before they decide.\n- **Summit Platforms**: asked who else signs off; we said we’d send a one-pager for their owner.', [{ id: 'm1', title: 'Synapse Bi-Weekly Review · Redline' }, { id: 'm4', title: '30 Min Meeting Brightwell Notes (Rob Sellers)' }]),
    chat('demo-pricing', 27, 'How are we pitching the 5-meeting pack on calls?', 'Mostly as a low-risk start: **pay for held meetings only**, no retainer. It lands best when the rep ties it to their own numbers (average order and close rate) before naming the price. On two calls the price came before the math, and both prospects pushed back on cost.', [{ id: 'm4', title: '30 Min Meeting Brightwell Notes (Rob Sellers)' }]),
    chat('demo-agency', 75, 'What do prospects say when they have tried an agency before?', 'The same worry comes up each time: they paid a retainer and got meetings with the wrong people. What works best is naming that first, then explaining that we only charge for meetings held with the owner or a buyer.', []),
  ];
}
// The person's chats, read once per sign-in. In the demo they start as the sample chats.
function askChats() {
  const owner = authState.user?.id || null;
  if (!askStore || askStore.owner !== owner) {
    let chats = owner ? askRead(owner) : [];
    if (owner && info.demo && !askSeeded.has(owner)) { askSeeded.add(owner); chats = askDemoChats(); askWrite(owner, chats); }
    for (const c of chats) c.owner = owner;
    askStore = { owner, chats };
  }
  return askStore.chats;
}
// Saves a chat for whoever asked it: the person signed in now, or (when an answer lands after
// someone else signed in) its own owner's list, never the new person's.
function askPersist(chat = null) {
  if (chat?.owner && chat.owner !== askStore?.owner) {
    if (chat.deleted) return;
    askWrite(chat.owner, [chat, ...askRead(chat.owner).filter((c) => c.id !== chat.id)]);
    return;
  }
  if (!askStore?.owner) return;
  // Signed out and back in meanwhile: the list was read again, so this chat replaces its copy.
  const i = chat ? askStore.chats.findIndex((c) => c.id === chat.id) : -1;
  if (i >= 0 && askStore.chats[i] !== chat) { if (askStore.chats[i].deleted) return; askStore.chats[i] = chat; }
  // Chats another tab (of the web app) saved since this one read the list are kept too.
  const have = new Set(askStore.chats.map((c) => c.id));
  for (const c of askRead(askStore.owner)) if (!have.has(c.id) && !askGone.has(c.id)) { c.owner = askStore.owner; askStore.chats.push(c); }
  askStore.chats.sort((a, b) => b.updatedAt - a.updatedAt);
  if (askStore.chats.length > ASK_KEEP) askStore.chats.splice(ASK_KEEP);
  const kept = askWrite(askStore.owner, askStore.chats);
  // What didn't fit goes from the lists too (it would be gone after a restart anyway).
  if (kept) for (let j = askStore.chats.length - 1; j >= 0; j--) if (!kept.has(askStore.chats[j].id) && !askStore.chats[j].messages.some((m) => m.pending)) askStore.chats.splice(j, 1);
}
// Another tab of the web app saved chats: read them again (unless an answer is coming here).
window.addEventListener('storage', (e) => {
  if (!askStore?.owner || e.key !== askKey(askStore.owner)) return;
  if (askStore.chats.some((c) => c.messages.some((m) => m.pending))) return;
  askStore = null;
  if (route.view === 'ask' && !viewAs) { closeQuestion?.(); renderAsk(); } // "Delete this chat?" was about the list just read
});

// ---- asking ----------------------------------------------------------------------------------

// The first page's starters: a short name on the button, the whole question it asks under it.
const ASK_STARTERS = [
  { label: 'Grant’s week', q: 'Summarize Grant’s calls this week' },
  { label: 'Top objections', q: 'What objections come up most, and how is Grant handling them?' },
  { label: 'Waiting on us', q: 'Which prospects are waiting on us for a next step?' },
  { label: 'Client complaints', q: 'What have clients complained about this month?' },
];

// Questions a person keeps, on this computer: shown after the ready-made ones, here and in every docked box.
const savedKey = () => `cue-ask-saved:${authState.user?.id || ''}`;
const savedPrompts = () => { try { const l = JSON.parse(localStorage.getItem(savedKey())); return Array.isArray(l) ? l.filter((x) => typeof x === 'string') : []; } catch { return []; } };
const keepPrompts = (list) => { try { localStorage.setItem(savedKey(), JSON.stringify(list.slice(0, 30))); return true; } catch { return false; } };
const savePromptBtn = (q) => (viewAs ? null : h('button', { type: 'button', class: 'icon-btn askp-save', title: 'Save this question', 'aria-label': 'Save this question', html: ICON.plus, onclick: (e) => {
  if (keepPrompts([q, ...savedPrompts().filter((x) => x !== q)])) { e.currentTarget.remove(); flash('Saved. It is with the suggestions now (type / in a chat to see them).'); } else flashError('Could not save it.');
} }));
const savedPromptChips = (cls, press, redraw) => savedPrompts().map((p) => h('span', { class: 'saved-prompt' },
  h('button', { type: 'button', class: cls, title: p, onclick: () => press(p) }, p.length > 60 ? `${p.slice(0, 58).trimEnd()}…` : p),
  h('button', { type: 'button', class: 'icon-btn', title: 'Remove', 'aria-label': `Remove “${p.slice(0, 40)}”`, html: ICON.x, onclick: () => { keepPrompts(savedPrompts().filter((x) => x !== p)); redraw(); } })));

// The docked box's suggestions, for a folder or a call.
const ASK_PROMPTS = {
  folder: [
    'What do these calls have in common?',
    'Which of these are waiting on us for a next step?',
    'What objections came up across these calls?',
    'Summarize where each account stands',
  ],
  call: [
    'Write the follow-up email',
    'List the action items with owners',
    'How well did we sell the outcome vs features?',
    'What objections came up and how were they handled?',
  ],
};

// Without the coach: what a note is for.
const NOTE_PROMPTS = ['Write the follow-up email', 'List the action items with owners', 'What did we decide?', 'What did they care about most?'];
const promptsFor = (kind) => (kind === 'call' && !coached() ? NOTE_PROMPTS : ASK_PROMPTS[kind]);

const ASK_ICON = {
  send: lineIcon('M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z M21.854 2.147l-10.94 10.939', 'sends'),
  stop: '<svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/></svg>',
  copy: lineIcon('M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2'),
};

// Answers being written, by request id, and the one listener that feeds them: steps go on a
// list, text is the answer so far (a step means the text before it was not the answer).
const askLive = new Map();
let askListening = false;
function askListen() {
  if (askListening) return;
  askListening = true;
  window.cue.on('ask:progress', (ev) => {
    const m = ev && askLive.get(ev.id);
    if (!m || !m.pending) return;
    if (ev.type === 'status') {
      const t = String(ev.text || '').slice(0, 140);
      if (t && m.live.steps.at(-1) !== t) m.live.steps.push(t);
      m.live.text = '';
    } else if (ev.type === 'text') {
      if (ev.turn !== m.live.turn) { m.live.turn = ev.turn; m.live.text = ''; }
      m.live.text += String(ev.delta || '');
    } else return;
    askPing(m);
  });
}
function askPing(m) { for (const fn of [...m.subs]) { try { fn(); } catch (e) { console.error(e); } } }
const askStop = (m) => { if (m?.pending && m.reqId) call('ask:stop', m.reqId).catch(() => {}); };

// Asks Cue one question in a conversation. The question and a pending answer go on the
// thread at once, and the pending answer is returned; its .wait settles once the answer
// (or the error) has filled it in, so a page drawn again meanwhile can wait on it too, and
// its .subs hear about every step and every piece of text while it is written.
// before: what was said up to here goes along (for Retry: up to the question asked again).
function askSend(thread, q, { callId = null, folderId = null, before = thread.length } = {}) {
  const history = thread.slice(0, before).filter((m) => !m.pending && !m.error && String(m.text || '').trim()).map((m) => ({ role: m.role, text: m.text })).slice(-10);
  thread.push({ role: 'user', text: q });
  const pending = { role: 'assistant', pending: true, text: '', reqId: askId(), live: { steps: [], text: '', turn: -1 }, subs: new Set() };
  thread.push(pending);
  askListen();
  askLive.set(pending.reqId, pending);
  let calls = null; // read meanwhile, for the day each source was; an answer never waits for it
  call('calls:list').then((list) => { calls = list; }).catch(() => {});
  pending.wait = (async () => {
    let r;
    // A request that fails outright (rather than an answer saying why) gets the plain message.
    try { r = await call('ask:run', { question: q, history, callId, folderId, reqId: pending.reqId }); } catch { r = { ok: false }; }
    if (calls && r?.used) r.used = r.used.map((u) => ({ ...u, at: calls.find((c) => c.id === u.id)?.startedAt }));
    askLive.delete(pending.reqId);
    pending.pending = false;
    pending.steps = pending.live.steps;
    if (r?.ok && r.stopped) { pending.stopped = true; pending.text = r.text || pending.live.text || ''; pending.used = r.used; pending.model = r.model; }
    else if (r?.ok) { pending.text = r.text || 'No answer.'; pending.used = r.used; pending.model = r.model; }
    else { pending.error = true; pending.text = r?.error || 'Cue couldn’t answer that. Try again.'; }
    askPing(pending);
  })();
  return pending;
}

// ---- the parts: the Ask Cue page and the box on a call or a folder are built from these ------

// The ball that marks Cue's answers. It breathes while one is being written. Inside Ask only.
const askOrb = (busy) => h('span', { class: `askp-orb ${busy ? 'busy' : ''}`, 'aria-hidden': 'true' });
// "claude-haiku-5-5" the way people say it: "Haiku 5.5".
function askModelName(id) {
  const [, name, major, minor] = /^claude-([a-z]+)-(\d+)(?:-(\d)\b)?/.exec(id || '') || [];
  return name ? `${name[0].toUpperCase()}${name.slice(1)} ${major}${minor ? `.${minor}` : ''}` : '';
}
// Redraws at most once a frame while text streams in.
function askFrame(fn) { let raf = 0; return () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; fn(); }); }; }
// Half-written markdown (an answer still coming, or stopped): close an open **bold** or
// `code` so it doesn't show its marks for a moment.
function askPartialMd(text) {
  let t = String(text || '');
  const fences = (t.match(/^```/gm) || []).length;
  if (fences % 2) return `${t}\n\`\`\``;
  const plain = t.replace(/```[\s\S]*?```/g, '');
  if (((plain.match(/`/g) || []).length) % 2) t += '`';
  if (((plain.replace(/`[^`]*`/g, '').match(/\*\*/g) || []).length) % 2) t = `${t.replace(/\s+$/, '')}**`;
  return t;
}

// What Cue did for an answer, closed: "Looked at 4 calls · 2 steps".
function askSteps(m) {
  const steps = m.steps || [];
  if (!steps.length) return null;
  const n = m.used?.length;
  return h('details', { class: 'askp-steps' },
    h('summary', {}, [n ? `Looked at ${n} call${n === 1 ? '' : 's'}` : '', `${steps.length} step${steps.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ')),
    h('ol', {}, steps.map((s) => h('li', {}, s))));
}
// The calls an answer came from, each one a link to the call: four, then "3 more".
function askUsed(used) {
  if (!used?.length) return null;
  const link = (u) => h('a', { href: '#', title: u.title, onclick: (e) => { e.preventDefault(); go({ view: 'call', id: u.id }); } },
    h('span', {}, u.title), u.at ? h('small', {}, agoText(u.at, '', false)) : null);
  const rest = used.slice(4).map(link);
  return h('div', { class: 'askp-used' }, h('span', {}, 'From'), used.slice(0, 4).map(link),
    rest.length ? h('button', { type: 'button', class: 'link-btn', onclick: (e) => { e.currentTarget.replaceWith(...rest); rest[0].focus(); } }, `${rest.length} more`) : null);
}
// Copy an answer: formatted for Slack, Gmail and Docs; clean bulleted text for WhatsApp, texts and .txt.
function askCopyBtn(text) {
  const b = h('button', { type: 'button', class: 'icon-btn', onclick: async () => {
    if (!await copyRich(text)) return flashError('Copy failed. Try again.');
    show('Copied', ICON.check);
    setTimeout(() => show('Copy', ASK_ICON.copy), 1500);
  } });
  const show = (name, icon) => { b.title = name; b.setAttribute('aria-label', name); b.innerHTML = icon; };
  show('Copy', ASK_ICON.copy);
  return b;
}
// Under an answer: Copy, Retry, whether it was stopped, and the model that wrote it.
// An answer that is an email (it has a Subject line) opens in Gmail, ready to look over and send. Nothing is sent from Cue.
function askMailBtn(text, to) {
  const at = /^[^\p{L}\n]*subject[^\p{L}\n]*:[ *_]*(.+)$/imu.exec(text);
  if (!at) return null;
  return h('button', { type: 'button', class: 'btn ghost', title: 'Opens a draft in your browser. Nothing is sent until you press Send there.', onclick: async () => {
    const body = mdToPlain(text.slice(at.index + at[0].length)).trim();
    const q = new URLSearchParams({ view: 'cm', fs: '1', ...(to ? { to } : {}), su: mdToPlain(at[1]).trim() });
    if (encodeURIComponent(body).length < 6000) q.set('body', body);
    else if (await copyText(body)) flash('The email is long, so its text is copied: paste it into the draft');
    window.open(`https://mail.google.com/mail/?${q}`, '_blank', 'noopener');
  } }, 'Open in Gmail');
}
const askTools = (m, retry, mailTo) => h('div', { class: 'askp-tools' },
  !m.error && m.text ? askCopyBtn(m.text) : null,
  !m.error && m.text && mailTo != null ? askMailBtn(m.text, mailTo) : null,
  h('button', { type: 'button', class: 'icon-btn askp-retry', title: 'Retry', 'aria-label': 'Retry', html: ICON.refresh, onclick: () => retry(m) }),
  h('span', { class: 'askp-by' }, [m.stopped && m.text ? 'Stopped' : '', askModelName(m.model)].filter(Boolean).join(' · ')));

// The answer being written: the last steps (the newest one turning), then the text. Drawn once and
// updated in place. Once there is text the steps are one line, as they are in the finished answer,
// so nothing moves when it lands.
function askPending(m) {
  const steps = h('div', { class: 'askp-live' });
  const text = h('div', { class: 'md askp-md streaming' });
  const wait = h('div', { class: 'askp-thinking' }, 'Reading your calls…');
  const main = h('div', { class: 'askp-main' });
  const el = h('div', { class: 'askp-msg ai ask-a' }, askOrb(true), main);
  let shownText = null;
  el.update = () => {
    const writing = !!m.live.text;
    const st = m.live.steps.slice(writing ? -1 : -4);
    steps.replaceChildren(...st.map((s, i) => {
      const now = i === st.length - 1 && !writing;
      return h('div', { class: now ? 'now' : '' }, now ? h('span', { class: 'spin' }) : h('span', { class: 'ico', html: ICON.check }), s);
    }));
    if (writing && shownText !== m.live.text) { text.innerHTML = renderMd(askPartialMd(m.live.text)); shownText = m.live.text; }
    main.replaceChildren(st.length ? steps : null, writing ? text : null, !st.length && !writing ? wait : null);
  };
  el.update();
  return el;
}
const askMsg = (m, retry, mailTo) => (m.role === 'user'
  ? h('div', { class: 'askp-msg me' }, savePromptBtn(m.text), h('div', { class: 'askp-bubble' }, m.text))
  : m.pending ? askPending(m)
  : h('div', { class: 'askp-msg ai ask-a' }, askOrb(),
      h('div', { class: 'askp-main' }, askSteps(m),
        m.error ? h('div', { class: 'askp-error' }, m.text)
          : m.text ? h('div', { class: 'md askp-md', html: renderMd(m.stopped ? askPartialMd(m.text) : m.text) })
          : h('div', { class: 'askp-thinking' }, 'Stopped before an answer.'),
        h('div', { class: 'askp-foot' }, askUsed(m.used), askTools(m, retry, mailTo)))));

// The messages of one chat, in a box that scrolls. retry(message): ask its question again.
function askTalk(retry, mailTo = null) {
  const log = h('div', { class: 'askp-thread' });
  const body = h('div', { class: 'askp-body' }, log);
  // Messages that haven't changed keep their node, so focus or a text selection in an
  // earlier answer survives a new one landing.
  const shown = new WeakMap(); // message -> { key, el }
  // The last question goes to the top, so a long answer reads from its start (a short one just
  // shows the bottom). While an answer streams in, the box follows it this way until the person
  // scrolls. Only their own scrolling stops it (text turning into a step can shrink the page and
  // move the scroll by itself).
  let follow = true;
  const stop = () => { follow = false; };
  body.addEventListener('wheel', stop, { passive: true });
  body.addEventListener('touchmove', stop, { passive: true });
  body.addEventListener('keydown', (e) => { if (/^(PageUp|PageDown|ArrowUp|ArrowDown|Home|End| )$/.test(e.key)) stop(); });
  const place = () => {
    const q = [...log.querySelectorAll('.askp-msg.me')].at(-1);
    if (follow && q) body.scrollTop = q.offsetTop - 16;
  };
  return {
    body,
    follow: () => { follow = true; },
    draw(messages) {
      body.classList.toggle('busy', messages.some((m) => m.pending));
      const els = messages.map((m) => {
        const key = m.role === 'user' ? 'q' : m.pending ? 'wait' : 'answer';
        let s = shown.get(m);
        if (!s || s.key !== key) { s = { key, el: askMsg(m, retry, mailTo) }; shown.set(m, s); } else if (key === 'wait') s.el.update();
        return s.el;
      });
      for (const el of [...log.children]) if (!els.includes(el)) el.remove();
      els.forEach((el, i) => { if (log.children[i] !== el) log.insertBefore(el, log.children[i] || null); });
      if (body.isConnected) place(); else requestAnimationFrame(place);
    },
  };
}
// The question an answer belongs to, for Retry: { q, before }, or null.
function askAgain(thread, m) {
  for (let i = thread.indexOf(m) - 1; i >= 0; i--) if (thread[i].role === 'user') return { q: thread[i].text, before: i };
  return null;
}

// The box you ask in. It grows with what you type. Enter asks, Shift+Enter starts a new line; while
// an answer is being written the arrow is a Stop button, and what you type waits in the box.
// scope: whose words these are, so a page drawn again has them back. running(): the answer on its way.
function askBox(scope, { label, running, ask }) {
  const input = h('textarea', { class: 'askp-input', rows: 1, 'aria-label': label,
    onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!running()) send(); } },
    oninput: () => { askDrafts.set(scope, input.value); fit(); } });
  input.value = askDrafts.get(scope) || '';
  const fit = () => { input.style.height = 'auto'; if (input.scrollHeight) input.style.height = `${Math.min(input.scrollHeight, 220)}px`; };
  function send() {
    const q = input.value.trim();
    if (q) { input.value = ''; askDrafts.delete(scope); fit(); ask(q); }
    input.focus();
  }
  const btn = h('button', { type: 'button', class: 'askp-send', onclick: () => { const m = running(); if (m) askStop(m); else send(); } });
  const el = h('div', { class: 'askp-compose', onmousedown: (e) => { if (!e.target.closest('textarea, button')) { e.preventDefault(); input.focus(); } } }, // a click around the text puts the cursor in it
    input, h('div', { class: 'askp-compose-row' }, btn));
  let stop = null;
  const sync = () => {
    if (stop === !!running()) return;
    stop = !!running();
    btn.innerHTML = stop ? ASK_ICON.stop : ASK_ICON.send;
    btn.append(h('span', { class: 'askp-sr' }, stop ? 'Stop the answer' : 'Ask'));
    btn.title = stop ? 'Stop' : 'Ask (Enter)';
    btn.classList.toggle('stop', stop);
  };
  sync();
  requestAnimationFrame(fit);
  return { el, input, fit, sync };
}

// The Ask box docked at the bottom of a call or a folder (the Ask Cue page is askPage below).
function askPanel({ callId = null, folderId = null, folderName = '', mailTo = null } = {}) {
  const scope = callId || `folder:${folderId}`;
  const about = callId ? 'this call' : folderName || 'this folder';
  if (!askThreads.has(scope)) askThreads.set(scope, []);
  const thread = askThreads.get(scope);
  const running = () => thread.find((m) => m.pending) || null;
  const was = document.activeElement;
  const typing = was?.matches('.askp-input') && was.closest('.ask')?.dataset.scope === scope; // this page is being drawn again under the cursor

  function ask(q, before) {
    if (running()) return;
    askClosed.delete(scope);
    const pending = askSend(thread, q, { callId, folderId, before });
    talk.follow();
    draw();
    watch(pending);
  }
  const talk = askTalk((m) => { const a = askAgain(thread, m); if (a) ask(a.q, a.before); }, mailTo);
  const field = askBox(scope, { label: `Ask about ${about}`, running, ask });
  field.input.placeholder = callId ? 'Ask about this call' : `Ask about the calls in ${about}`;
  const newChat = () => { askStop(running()); thread.length = 0; askClosed.delete(scope); draw(); field.input.focus(); };
  // The ready-made questions, while the cursor is in the box of an empty chat. Pressing one keeps it there.
  // In a chat that has begun, typing / brings them back.
  const chips = h('div', { class: 'ask-chips', onmousedown: (e) => e.preventDefault() });
  const press = (p) => { if (field.input.value === '/') { field.input.value = ''; askDrafts.delete(scope); } ask(p); field.input.focus(); };
  const drawChips = () => {
    chips.hidden = thread.length > 0 && field.input.value !== '/';
    chips.replaceChildren(...promptsFor(callId ? 'call' : 'folder').map((p) => h('button', { type: 'button', class: 'prompt-chip', onclick: () => press(p) }, p)), ...savedPromptChips('prompt-chip', press, drawChips));
  };
  field.input.addEventListener('input', drawChips);

  // The chat opens in its own panel above the box, with a header and a close button.
  // Esc or a click anywhere outside closes it; "Show chat" opens it again.
  const panel = h('div', { class: 'ask-panel', role: 'dialog', 'aria-label': 'Ask Cue' },
    h('div', { class: 'ask-head' },
      h('span', { class: 'ask-title' }, 'Ask Cue', h('span', { class: 'ask-scope' }, `about ${about}`)),
      h('button', { type: 'button', class: 'btn ghost', onclick: newChat }, ico('plus'), 'New chat'),
      h('button', { type: 'button', class: 'icon-btn ask-close', title: 'Close (Esc)', 'aria-label': 'Close chat', html: ICON.x, onclick: () => setOpen(false) })),
    talk.body);
  const reopen = h('div', { class: 'ask-reopen-row' },
    h('button', { type: 'button', class: 'ask-reopen', onclick: () => setOpen(true) }, ico('chat'), 'Show chat'));
  const box = h('div', { class: 'ask', 'data-scope': scope }, panel, reopen, chips, field.el);
  const isOpen = () => thread.length > 0 && !askClosed.has(scope);
  function draw() {
    panel.hidden = !isOpen();
    reopen.hidden = !thread.length || isOpen();
    drawChips();
    talk.draw(thread);
    field.sync();
  }
  function setOpen(on) {
    if (on) { askClosed.delete(scope); talk.follow(); } else askClosed.add(scope);
    draw();
  }
  // Shows an answer as it is written, while this box is still on the page.
  const redraw = askFrame(() => { if (box.isConnected) draw(); });
  function watch(m) {
    const sub = () => { if (box.isConnected) redraw(); else m.subs.delete(sub); };
    m.subs.add(sub);
    m.wait.then(() => { m.subs.delete(sub); if (box.isConnected) draw(); });
  }
  const offPage = () => { if (box.isConnected) return false; document.removeEventListener('mousedown', onDown, true); document.removeEventListener('keydown', onKey); return true; };
  const onDown = (e) => { if (!offPage() && isOpen() && !box.contains(e.target)) setOpen(false); };
  const onKey = (e) => {
    if (offPage() || e.key !== 'Escape' || e.defaultPrevented || !isOpen()) return;
    const a = document.activeElement;
    if (a && a !== document.body && !box.contains(a)) return; // Esc belongs to whatever else has focus
    e.preventDefault(); setOpen(false); a?.blur?.();
  };
  document.addEventListener('mousedown', onDown, true);
  document.addEventListener('keydown', onKey);
  draw();
  // Back on the page while an answer is still coming: wait for it here too.
  if (running()) watch(running());
  if (typing) queueMicrotask(() => { if (box.isConnected) field.input.focus(); });
  return box;
}

// ---------------------------------------------------------------------------
// The Ask Cue page, laid out like the Master Inbox's Ask AI. One of three views: the first
// page (the box, the starters, the recent chats), a chat (a bar with its name, the messages,
// the box at the foot), or All chats (search, open, delete).
// ---------------------------------------------------------------------------

function askPage() {
  const chats = askChats();
  let chat = askOpenId ? chats.find((c) => c.id === askOpenId) || null : null;
  if (!chat) askOpenId = null;
  const pendingIn = (c) => c?.messages.find((m) => m.pending) || null;
  const fresh = askRoute !== route; // opened just now, not drawn again in place
  askRoute = route;
  const wasTyping = !!document.activeElement?.classList?.contains('askp-input');

  const box = askBox('page', { label: 'Ask Cue', running: () => pendingIn(chat), ask });
  const { input } = box;
  const talk = askTalk((m) => { const a = askAgain(chat.messages, m); if (a) ask(a.q, a.before); });

  // New chat and the clock (All chats) stand at the right end of whichever head is showing.
  const newBtn = h('button', { type: 'button', class: 'btn ghost askp-chip', onclick: newChat }, ico('plus'), 'New chat');
  const histBtn = h('button', { type: 'button', class: 'icon-btn askp-hist', title: 'All chats', 'aria-label': 'All chats', html: ICON.clock, onclick: () => showAll(!askAll) });
  const homeHead = pageHead([askOrb(), ' Ask Cue']);
  const allHead = pageHead('All chats');
  const name = h('h1');
  const bar = h('div', { class: 'askp-top' }, name);

  // A starter always starts its own chat (one still being answered carries on).
  const starters = h('div', { class: 'askp-starters' });
  const drawStarters = () => starters.replaceChildren(...ASK_STARTERS.map((s) => h('button', { type: 'button', class: 'askp-chip starter', title: s.q, onclick: () => { chat = null; ask(s.q); } }, s.label)), ...savedPromptChips('askp-chip starter', (p) => { chat = null; ask(p); }, drawStarters));
  drawStarters();
  const note = h('p', { class: 'askp-note' }, 'Cue searches the notes and transcripts and answers with where it found it. Private calls stay private.');
  const recent = h('div', { class: 'askp-recent' });
  const home = h('div', { class: 'askp-home' }, homeHead, starters, note, recent);
  const dock = h('div', { class: 'askp-dock' });
  const status = h('div', { class: 'askp-sr', role: 'status' }); // tells screen readers when an answer lands
  const find = searchField('Search chats', { class: 'askp-search', value: askFilter, oninput: () => { askFilter = search.value; drawRows(); } });
  const search = find.querySelector('input');
  const rows = h('div', { class: 'askp-list' });
  const all = h('div', { class: 'askp-all' }, allHead, find, rows);
  const view = h('div', { class: 'askp-view' });
  const page = h('div', { class: 'askp', onkeydown: onKey }, view, status);

  function ask(q, before) {
    if (pendingIn(chat)) return;
    if (!chat) { const now = Date.now(); chat = { id: askId(), title: askTitle(q), createdAt: now, updatedAt: now, messages: [], owner: askStore.owner }; chats.unshift(chat); }
    askOpenId = chat.id;
    askAll = false;
    chat.updatedAt = Date.now();
    const asked = chat;
    const pending = askSend(asked.messages, q, { before });
    askPersist(asked);
    // Saved into the chat it was asked in when it lands, wherever the page is by then.
    pending.wait.then(() => { asked.updatedAt = Date.now(); askPersist(asked); });
    status.textContent = 'Reading your calls…';
    talk.follow();
    draw();
    input.focus();
    watch(asked, pending);
  }
  // An answer being written: shown as it comes while its chat is on the page, then in full.
  const streamed = askFrame(() => { if (page.isConnected && chat && !askAll) talk.draw(chat.messages); });
  function watch(c, m) {
    const sub = () => { if (!page.isConnected) m.subs.delete(sub); else if (chat === c && !askAll) streamed(); };
    m.subs.add(sub);
    m.wait.then(() => { m.subs.delete(sub); landed(c, m); });
  }
  // An answer (or an error) came in. In the chat on the page: show it. In another chat: only
  // the lists change (its time, its "still answering" mark); the open chat doesn't move.
  function landed(c, m) {
    if (!page.isConnected || c.deleted) return;
    if (chat === c && !askAll) {
      status.textContent = m.error ? m.text : m.stopped ? 'Stopped.' : 'Cue answered.';
      draw();
    } else if (askAll) keepRow(rows, drawRows);
    else if (!chat) keepRow(recent, drawRecent);
  }
  function newChat() { chat = null; askOpenId = null; askAll = false; status.textContent = ''; draw(); input.focus(); }
  function openChat(c) {
    chat = c; askOpenId = c.id; askAll = false;
    status.textContent = pendingIn(c) ? 'Reading your calls…' : '';
    talk.follow();
    draw();
    input.focus();
  }
  function showAll(on) {
    askAll = on;
    draw();
    if (on) search.focus(); else input.focus();
  }
  async function removeChat(c) {
    if (!await askFirst({ title: 'Delete this chat?', words: 'It can’t be undone.', confirm: 'Delete', danger: true })) return;
    const at = [...rows.querySelectorAll('.askp-row')].findIndex((r) => r.dataset.id === c.id);
    c.deleted = true;
    askGone.add(c.id);
    askStop(pendingIn(c));
    const i = chats.indexOf(c);
    if (i >= 0) chats.splice(i, 1);
    askPersist();
    if (chat === c) { chat = null; askOpenId = null; }
    draw();
    // The cursor goes to the row that took its place (or the one above), else the search box.
    const left = rows.querySelectorAll('.askp-row');
    (left[Math.min(Math.max(at, 0), left.length - 1)] || search).focus();
  }
  // A list drawn again in place, keeping the cursor on the row it was on.
  function keepRow(list, redraw) {
    const was = list.contains(document.activeElement) ? document.activeElement.closest('.askp-row')?.dataset.id : null;
    redraw();
    if (was) list.querySelector(`.askp-row[data-id="${CSS.escape(was)}"]`)?.focus();
  }
  function onKey(e) {
    if (e.key !== 'Escape' || e.defaultPrevented || !askAll) return;
    e.preventDefault();
    showAll(false);
  }

  const answering = (c) => (pendingIn(c) ? h('span', { class: 'spin', role: 'img', 'aria-label': 'Still answering' }) : null);
  // Recent chats, under the box on the first page.
  function drawRecent() {
    const list = chats.slice(0, 5);
    recent.hidden = !list.length;
    recent.replaceChildren(
      h('div', { class: 'section-head' }, h('h2', {}, 'Recent chats'), h('button', { type: 'button', class: 'askp-link', onclick: () => showAll(true) }, 'All chats')),
      ...list.map((c) => h('button', { type: 'button', class: 'askp-row', 'data-id': c.id, onclick: () => openChat(c) },
        h('span', { class: 'askp-row-title' }, c.title), answering(c), h('span', { class: 'askp-row-date' }, askDay(c.updatedAt)))));
  }
  // All chats: newest first, the search box matching titles and what was said.
  function drawRows() {
    const f = askFilter.trim().toLowerCase();
    const list = chats.filter((c) => !f || c.title.toLowerCase().includes(f) || c.messages.some((m) => String(m.text || '').toLowerCase().includes(f)));
    if (!list.length) { rows.replaceChildren(f ? empty(ICON.chat, 'No chats match') : empty(ICON.chat, 'No chats yet', 'Ask something and it’s kept here.')); return; }
    rows.replaceChildren(...list.map((c) => h('div', { class: 'askp-row', 'data-id': c.id, role: 'button', tabindex: '0', onclick: () => openChat(c),
      onkeydown: (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); openChat(c); } } },
      h('span', { class: 'askp-row-title' }, c.title), answering(c), h('span', { class: 'askp-row-date' }, askDay(c.updatedAt)),
      h('button', { type: 'button', class: 'askp-ib askp-row-del', title: 'Delete chat', 'aria-label': `Delete chat: ${c.title}`, html: ICON.trash,
        onclick: (e) => { e.stopPropagation(); removeChat(c); } }))));
  }

  let mode = '';
  function draw() {
    const was = mode;
    mode = askAll ? 'all' : chat ? 'chat' : 'home';
    page.classList.toggle('chat', mode === 'chat');
    page.classList.toggle('all', mode === 'all');
    const head = { home: homeHead.lastChild, all: allHead.lastChild, chat: bar }[mode];
    if (histBtn.parentNode !== head) head.append(newBtn, histBtn); // moved only then: a focused button keeps its focus
    newBtn.hidden = mode === 'home';
    histBtn.setAttribute('aria-pressed', String(mode === 'all'));
    input.placeholder = mode === 'chat' ? 'Reply, or ask something else…' : 'Ask anything';
    box.el.classList.toggle('big', mode === 'home');
    const typing = document.activeElement === input;
    // The box is moved only when it isn't there yet, so typing (or an IME) isn't cut off when an answer lands.
    if (mode === 'home') {
      drawRecent();
      if (box.el.parentNode !== home) starters.before(box.el);
      if (home.parentNode !== view) view.replaceChildren(home);
    } else if (mode === 'chat') {
      name.textContent = chat.title;
      if (box.el.parentNode !== dock) dock.replaceChildren(box.el);
      if (bar.parentNode !== view) { view.replaceChildren(bar, talk.body, dock); talk.follow(); }
      talk.draw(chat.messages);
    } else {
      drawRows();
      if (all.parentNode !== view) view.replaceChildren(all);
    }
    if (was && was !== mode) document.getElementById('main').scrollTop = 0;
    if (typing && mode !== 'all' && document.activeElement !== input) input.focus();
    box.fit(); box.sync();
  }

  // Back on the page while an answer is still coming: follow it again and show it when it lands.
  for (const c of chats) { const m = pendingIn(c); if (m) watch(c, m); }
  draw();
  // A new visit puts the cursor in the box, like the inbox (not on touch screens, where it
  // would pop the keyboard up); so does drawing the page again while you were typing.
  requestAnimationFrame(() => {
    if (!page.isConnected) return;
    if (askAll) { if (fresh) search.focus(); return; }
    if (wasTyping || (fresh && !matchMedia('(pointer: coarse)').matches)) input.focus();
  });
  return page;
}

function renderAsk() {
  $view.replaceChildren(...(viewAs
    ? [pageHead([askOrb(), ' Ask Cue']), h('p', { class: 'sub' }, `Ask is off while you’re viewing Cue as ${viewAs.name}: it would answer from your calls, not theirs.`)]
    : [askPage()]));
}
