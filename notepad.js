// The notepad: one document per call, like Granola. After a call the AI
// writes the notes around what you typed; your lines (typed or edited) show in
// full color and the AI's additions are dimmer. Everything is editable.

const normLine = (s) => String(s || '').toLowerCase().replace(/[`*_#>\[\]()~]/g, ' ').replace(/[^a-z0-9$%.\s]/g, ' ').replace(/\s+/g, ' ').trim();
const words = (s) => normLine(s).split(' ').filter((w) => w.length > 2);

// A block counts as yours if you edited it, or most of one of your typed lines is in it.
function lineIsMine(text, myLines, mineSet) {
  const n = normLine(text);
  if (!n) return false;
  if (mineSet.has(n)) return true;
  const w = new Set(words(text));
  return myLines.some((line) => {
    const lw = words(line);
    if (!lw.length) return false;
    const hit = lw.filter((x) => w.has(x)).length;
    return hit / lw.length >= 0.7 && hit >= Math.min(2, lw.length);
  });
}

// Markdown back out of the edited page (only what the notes use).
const BR = '\u2028';
function htmlToMd(root) {
  const inline = (node) => [...node.childNodes].map((n) => {
    if (n.nodeType === 3) return n.textContent.replace(/ /g, ' ');
    if (n.nodeType !== 1) return '';
    const t = n.tagName;
    const inner = inline(n);
    if (t === 'STRONG' || t === 'B') return inner.trim() ? `**${inner}**` : inner;
    if (t === 'EM' || t === 'I') return inner.trim() ? `*${inner}*` : inner;
    if (t === 'CODE') return `\`${inner}\``;
    if (t === 'DEL' || t === 'S') return inner.trim() ? `~~${inner}~~` : inner;
    if (t === 'INPUT') return n.getAttribute('type') === 'checkbox' ? (n.hasAttribute('checked') ? '[x] ' : '[ ] ') : '';
    if (t === 'A') return `[${inner}](${n.getAttribute('href') || ''})`;
    if (t === 'BR') return BR;
    if (t === 'UL' || t === 'OL') return '';
    return inner;
  }).join('');
  // A line break inside a block (Shift+Enter) is two spaces at the end of the line, which nobody sees where the text is copied to; at the end of a block it is nothing.
  const broken = (text, indent) => text.trim().replace(new RegExp(`[ \\t]*${BR}[ \\t]*`, 'g'), indent == null ? ' ' : `  \n${indent}`);
  const out = [];
  const list = (el, depth) => {
    let i = 1;
    for (const li of el.children) {
      if (li.tagName !== 'LI') continue;
      const text = broken(inline(li).replace(/\n+/g, ' '), '  '.repeat(depth + 1)).replace(/^\[( |x)\]\s+/, '[$1] ');
      if (text) out.push(`${'  '.repeat(depth)}${el.tagName === 'OL' ? `${i++}.` : '-'} ${text}`);
      for (const sub of li.children) if (sub.tagName === 'UL' || sub.tagName === 'OL') list(sub, depth + 1);
    }
  };
  for (const el of root.childNodes) {
    if (el.nodeType === 3 && el.textContent.trim()) out.push('', el.textContent.replace(/\u00a0/g, ' ').trim());
    if (el.nodeType !== 1) continue;
    const t = el.tagName;
    if (/^H[1-6]$/.test(t)) { const text = broken(inline(el)); if (text) out.push('', `${'#'.repeat(Math.max(3, +t[1]))} ${text}`); }
    else if (t === 'UL' || t === 'OL') { out.push(''); list(el, 0); }
    else if (t === 'BLOCKQUOTE') { const text = broken(inline(el)); if (text) out.push(`> ${text}`); }
    else if (t === 'HR') out.push('---');
    else if (t === 'PRE') out.push('', '```', el.textContent.replace(/\n$/, ''), '```');
    else if (t === 'TABLE') {
      // Tables stay tables (they used to come back as one line of text after an edit).
      const rows = [...el.querySelectorAll('tr')].map((tr) => [...tr.children].map((td) => broken(inline(td)).replace(/\|/g, '\\|').replace(/\n+/g, ' ').trim()));
      if (rows.length) {
        const n = Math.max(...rows.map((r) => r.length));
        const line = (r) => `| ${Array.from({ length: n }, (_, i) => r[i] || '').join(' | ')} |`;
        out.push('', line(rows[0]), `| ${Array.from({ length: n }, () => '---').join(' | ')} |`, ...rows.slice(1).map(line));
      }
    }
    else {
      // A list started inside a paragraph can sit in that paragraph.
      let run = [];
      const put = () => { const text = broken(inline({ childNodes: run }), ''); if (text) out.push('', text); run = []; };
      for (const n of el.childNodes) if (n.tagName === 'UL' || n.tagName === 'OL') { put(); out.push(''); list(n, 0); } else run.push(n);
      put();
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// The blocks we colour and track: list items (own text only), paragraphs, headings.
function noteBlocks(root) {
  return [...root.querySelectorAll('li, p, h1, h2, h3, h4, blockquote')].filter((el) => el.tagName !== 'P' || !el.closest('li'));
}
const ownText = (el) => [...el.childNodes].filter((n) => !(n.nodeType === 1 && /^(UL|OL)$/.test(n.tagName))).map((n) => n.textContent).join('');

// Splitting the coaching from the notes, and the notes as text: src/shared/notetext.js (the main process sends the same).
const { splitCoaching, joinNotes, notesParts, noteMarkdown, sendText, sourceLine } = NoteText;

function transcriptText(c, names = { me: 'You', them: 'Them' }) {
  return (c.transcript || []).map((s) => `${typeof s.at === 'number' ? `[${fmtClock(s.at)}] ` : ''}${s.speaker === 'me' ? names.me : s.speaker === 'them' ? names.them : s.speaker}: ${s.text}`).join('\n');
}

// The plain-text half of every copy, for wherever plain text is all that lands: WhatsApp,
// iMessage, SMS, a .txt file, a terminal. No markup characters (no **, *, #, _), because
// those only mean something in some apps and are clutter everywhere else. The shape is
// kept instead: "•" bullets, "◦" for nested ones (indented), numbered lists, headings on
// their own line, a blank line between blocks. Apps that take formatting (Slack, Gmail,
// Docs, Notion, Word) get the HTML half, with real bold and lists.
function plainText(root) {
  const inline = (node) => [...node.childNodes].map((n) => {
    if (n.nodeType === 3) return n.nodeValue.replace(/\s+/g, ' ');
    if (n.nodeType !== 1) return '';
    const t = n.tagName;
    if (t === 'UL' || t === 'OL') return '';
    if (t === 'BR') return '\n';
    if (t === 'INPUT') return n.getAttribute('type') === 'checkbox' ? (n.hasAttribute('checked') || n.checked ? '☑ ' : '☐ ') : '';
    const inner = inline(n);
    if (t === 'A') { const href = n.getAttribute('href') || ''; const s2 = inner.trim(); return /^https?:\/\//.test(href) && s2 && s2 !== href ? `${inner} (${href})` : inner; }
    return inner;
  }).join('');
  const line = (el) => inline(el).replace(/[ \t]*\n[ \t]*/g, '\n').replace(/ {2,}/g, ' ').trim();
  const blocks = [];
  const list = (el, depth, out) => {
    let i = Number(el.getAttribute('start')) || 1;
    for (const li of el.children) {
      if (li.tagName !== 'LI') continue;
      const mark = el.tagName === 'OL' ? `${i++}.` : depth ? '◦' : '•';
      const text = line(li);
      if (text) out.push(`${'    '.repeat(depth)}${mark} ${text.replace(/\n/g, `\n${'    '.repeat(depth)}  `)}`);
      for (const sub of li.children) if (sub.tagName === 'UL' || sub.tagName === 'OL') list(sub, depth + 1, out);
    }
  };
  let run = null;   // loose inline content (a selection can start in the middle of a paragraph)
  const flush = () => { if (run) { const t = line(run); if (t) blocks.push(t); run = null; } };
  const walk = (parent) => {
    for (const el of [...parent.childNodes]) {
      const t = el.nodeType === 1 ? el.tagName : '';
      if (!t || !/^(P|DIV|SECTION|ARTICLE|H[1-6]|UL|OL|LI|BLOCKQUOTE|PRE|TABLE|THEAD|TBODY|TR|HR)$/.test(t)) {
        if (!run) run = document.createElement('span');
        run.append(el.cloneNode(true));
        continue;
      }
      flush();
      if (/^H[1-6]$/.test(t)) { const h2 = el.textContent.replace(/\s+/g, ' ').trim(); if (h2) blocks.push(h2); }
      else if (t === 'UL' || t === 'OL') { const out = []; list(el, 0, out); if (out.length) blocks.push(out.join('\n')); }
      else if (t === 'LI') { const holder = document.createElement('ul'); holder.append(el.cloneNode(true)); const out = []; list(holder, 0, out); if (out.length) blocks.push(out.join('\n')); }
      else if (t === 'BLOCKQUOTE') { const q = plainText(el); if (q) blocks.push(q.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n')); }
      else if (t === 'PRE') blocks.push(el.textContent.replace(/\n$/, ''));
      else if (t === 'TABLE' || t === 'THEAD' || t === 'TBODY' || t === 'TR') {
        const rows = (t === 'TR' ? [el] : [...el.querySelectorAll('tr')]).map((tr) => [...tr.children].map((td) => line(td)).join(' | ')).filter(Boolean);
        if (rows.length) blocks.push(rows.join('\n'));
      } else if (t === 'HR') blocks.push('———');
      else if (t === 'P') { const p2 = line(el); if (p2) blocks.push(p2); }
      else walk(el);   // DIV, SECTION…: look inside
    }
    flush();
  };
  walk(root);
  return blocks.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}
const mdToPlain = (md) => { const d = document.createElement('div'); d.innerHTML = renderMd(md); return plainText(d); };

// Copy as rich text (pastes formatted into Slack, Gmail, Docs, Notion) with clean plain text
// (bullets, no markup) for WhatsApp, texts and .txt files.
async function copyRich(md) {
  const plain = mdToPlain(md);
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([renderMd(md)], { type: 'text/html' }), 'text/plain': new Blob([plain], { type: 'text/plain' }) })]);
    return true;
  } catch {
    try { await navigator.clipboard.writeText(plain); return true; } catch { return false; }
  }
}

// Copying a selection anywhere in Cue (an Ask answer, the notes, a brief): the same clean plain
// text, tidy HTML for apps that take formatting, and the markdown under a Cue-only type so
// pasting back into the notes keeps bullets and bold. Form fields copy as usual.
const CUE_MD_TYPE = 'text/x-cue-markdown';
document.addEventListener('copy', (e) => {
  const sel = window.getSelection();
  const active = document.activeElement;
  if (!e.clipboardData || !sel || sel.isCollapsed || !sel.rangeCount || (active && /^(INPUT|TEXTAREA)$/.test(active.tagName))) return;
  const box = document.createElement('div');
  for (let i = 0; i < sel.rangeCount; i++) {
    const r = sel.getRangeAt(i);
    const frag = r.cloneContents();
    const ca = r.commonAncestorContainer;
    // A selection inside one list loses the list around its items: put it back.
    if (ca.nodeType === 1 && /^(UL|OL)$/.test(ca.tagName)) { const l = document.createElement(ca.tagName); l.append(frag); box.append(l); } else box.append(frag);
  }
  box.querySelectorAll('*').forEach((el) => {
    for (const a of [...el.attributes]) if (!((el.tagName === 'A' && a.name === 'href') || (el.tagName === 'INPUT' && (a.name === 'type' || a.name === 'checked')) || (el.tagName === 'OL' && a.name === 'start'))) el.removeAttribute(a.name);
  });
  box.querySelectorAll('button, svg, .np-tabs, .askp-foot, .askp-steps').forEach((el) => el.remove());
  const text = plainText(box);
  if (!text.trim()) return;
  e.preventDefault();
  e.clipboardData.setData('text/plain', text);
  e.clipboardData.setData('text/html', box.innerHTML);
  // For the markdown, loose text at the top (a selection that starts mid-paragraph) goes in a paragraph.
  const forMd = document.createElement('div');
  let para = null;
  for (const n of [...box.childNodes]) {
    if (n.nodeType === 1 && /^(P|DIV|H[1-6]|UL|OL|BLOCKQUOTE|PRE|TABLE|HR)$/.test(n.tagName)) { para = null; forMd.append(n.cloneNode(true)); continue; }
    if (!para) { para = document.createElement('p'); forMd.append(para); }
    para.append(n.cloneNode(true));
  }
  try { e.clipboardData.setData(CUE_MD_TYPE, htmlToMd(forMd)); } catch {}
});

// Download a text file (the notes as .md) on the desktop and in the browser.
function downloadText(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const fileNameFor = (c) => `${String(c.title || 'Call notes').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Call notes'}.md`;

// Typing "- ", "1. " or "# " at the start of a line makes a list or a heading, like Granola.
function markdownShortcut(editor) {
  const sel = window.getSelection();
  if (!sel || !sel.isCollapsed || !sel.anchorNode || sel.anchorNode.nodeType !== 3) return false;
  const node = sel.anchorNode;
  const block = node.parentElement?.closest('p, div, li, h1, h2, h3, h4');
  if (!block || block === editor || !editor.contains(block) || block.tagName === 'LI' || /^H/.test(block.tagName) || block.firstChild !== node) return false;
  const m = /^(-|\*|1\.|#{1,3}) $/.exec(node.textContent.slice(0, sel.anchorOffset).replace(/\u00a0/g, ' '));
  if (!m) return false;
  node.textContent = node.textContent.slice(sel.anchorOffset);
  if (!block.textContent) block.replaceChildren(document.createElement('br'));
  const range = document.createRange();
  range.setStart(block.firstChild.nodeType === 3 ? block.firstChild : block, 0);
  range.collapse(true);
  sel.removeAllRanges(); sel.addRange(range);
  if (m[1].startsWith('#')) document.execCommand('formatBlock', false, `h${Math.min(4, m[1].length + 2)}`);
  else document.execCommand(m[1] === '1.' ? 'insertOrderedList' : 'insertUnorderedList');
  return true;
}

// ---- notes while they are being written ---------------------------------------------------
// The call's page shows the notes as they come in: each finished line appears under the last.
// Only whole lines are shown (half a line of markdown would flicker), and a coaching call
// shows the part that stays on the Notes tab, so nothing jumps when the notes are done.
function flowText(text, mode, done = false) {
  let t = String(text || '');
  if (!done) { const cut = t.lastIndexOf('\n'); t = cut < 0 ? '' : t.slice(0, cut); }
  return (mode === 'notes' ? t : splitCoaching(t).notes).trim();
}
// Make `live` hold what `fresh` holds, touching only what changed: a line that is already
// there stays as it is (its fade is not started again), a new one is added and marked.
function flowInto(live, fresh, mark) {
  const a = [...live.childNodes];
  const b = [...fresh.childNodes];
  const same = (x, y) => x.nodeType === y.nodeType && x.nodeName === y.nodeName && x.textContent === y.textContent;
  let i = 0;
  while (i < a.length && i < b.length && same(a[i], b[i])) i++;
  // The first that differs, when it is the same kind of block and holds lines itself (a list
  // that got another bullet, a bullet that got bullets under it): go inside, don't redraw it.
  if (i < a.length && i < b.length && a[i].nodeType === 1 && a[i].nodeName === b[i].nodeName && /^(UL|OL|LI|BLOCKQUOTE)$/.test(a[i].nodeName)) { flowInto(a[i], b[i], mark); i++; }
  for (const old of a.slice(i)) old.remove();
  for (const n of b.slice(i)) {
    const el = n.cloneNode(true);
    if (el.nodeType === 1) { if (/^(UL|OL)$/.test(el.nodeName)) [...el.children].forEach(mark); else mark(el); }
    live.append(el);
  }
}
// The view: "Writing notes…" until the first line is in, then the Notes tab filling up.
// view.flow(text, { quiet }) takes the whole text so far; quiet: no fade (lines that were
// already shown before the page was drawn again).
function notesFlowView(mode, label = 'Writing notes') {
  const doc = h('div', { class: 'notepad md np-flow' });
  const wrap = h('div', { class: 'notepad-wrap' }, h('div', { class: 'banner' }, h('span', { class: 'spin' }), `${label}…`));
  let started = false;
  wrap.flow = (text, { quiet = false } = {}) => {
    const md = flowText(text, mode);
    if (!md) { if (started) doc.replaceChildren(); return; }
    if (!started) {
      started = true;
      wrap.replaceChildren(h('div', { class: 'np-tabs' }, h('button', { class: 'on', tabindex: '-1' }, 'Notes'), h('span', { class: 'np-key np-writing' }, h('span', { class: 'spin' }), label)), doc);
    }
    const fresh = document.createElement('div');
    fresh.innerHTML = renderMd(md);
    let n = 0;
    flowInto(doc, fresh, (el) => { if (quiet || !el.classList) return; el.classList.add('np-in'); el.style.animationDelay = `${Math.min(n++, 10) * 45}ms`; });
  };
  return wrap;
}

// at: { view, find } of the same call's notepad before a redraw (wrap.at()), so the tab you were reading stays open.
function notepad(c, { onSaved, extra = null, transcript = null, names, at = null } = {}) {
  const myLines = String(c.myNotes || '').split(/\r?\n/).map((l) => l.replace(/^\s*([-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean);
  const mine = new Set((c.notesMine || []).map(normLine));
  // A meeting a teammate recorded too: the notes made from all the recordings come first, this recording's own beside them.
  const both = c.combined || null;
  let view = at?.view || (both?.notes ? 'combined' : c.aiNotes ? 'notes' : 'mine');
  let find = at?.find || '';
  const wrap = h('div', { class: 'notepad-wrap' });
  const status = h('span', { class: 'np-status', 'aria-live': 'polite' });
  const showSaved = (r) => {
    // calls:update says { ok: false } when the edit didn't save (offline and not on this computer, or no right to edit).
    if (r && r.ok === false) { status.textContent = 'Not saved. Check your connection'; status.classList.add('bad'); } else { status.textContent = ''; status.classList.remove('bad'); }
  };

  let saving = Promise.resolve();
  const save = (patch) => { saving = call('calls:update', { id: c.id, patch }).then(showSaved, () => {}); };
  const saveMine = debounce((v) => save({ myNotes: v }), 400);
  let lastMd = c.aiNotes || '';
  // part: 'notes' or 'coaching', fixed when the editor is made. The other part is kept as it is,
  // so typing in one tab can never drop the other (they're stored as one document). other: that part's text, as it was
  // when the editor was made: split again here, a heading typed or moved in this one would be counted into both.
  const saveDoc = debounce((editor, part, other) => {
    const edited = htmlToMd(editor);
    const md = part === 'coaching' ? joinNotes(other, edited) : joinNotes(edited, other);
    if (md === lastMd) return;
    lastMd = md;
    c.aiNotes = md; // so switching tabs and coming back shows what you wrote
    save({ aiNotes: md, notesMine: [...mine] });
    onSaved && onSaved();
  }, 700);
  const saveBoth = debounce((editor) => {
    const md = htmlToMd(editor);
    if (md === both.notes || !md.trim()) return; // (emptied: the recordings still have their own)
    both.notes = md;
    save({ combinedNotes: md, combinedId: both.id });
    onSaved && onSaved();
  }, 700);
  // Save what's pending before the page changes (a tab, leaving the call).
  const flush = () => { saveDoc.flush(); saveBoth.flush(); saveMine.flush(); return saving; };
  wrap.flush = flush;
  wrap.at = () => ({ view, find });
  wrap.edits = () => [...mine]; // the lines you changed in the AI notes

  function paint(editor) {
    for (const el of noteBlocks(editor)) {
      const text = ownText(el);
      if (!el.dataset.orig) el.dataset.orig = normLine(text);
      el.classList.toggle('mine', /^H/.test(el.tagName) ? false : lineIsMine(text, myLines, mine));
    }
  }

  const copyBtn = () => h('button', { class: 'np-copy', title: view === 'transcript' ? 'Copy the transcript' : view === 'coaching' ? 'Copy the coaching' : 'Copy the notes (pastes formatted into email, Docs or Slack)', onclick: async (e) => {
    flush();
    const b = e.currentTarget;
    const parts = notesParts(c);
    const ok = view === 'transcript' ? await navigator.clipboard.writeText(transcriptText(c, names)).then(() => true, () => false)
      : await copyRich(noteMarkdown(c, view === 'combined' ? both.notes : view === 'mine' ? (c.myNotes || '') : view === 'coaching' ? parts.coaching : parts.notes));
    b.textContent = ok ? 'Copied' : 'Copy failed';
    setTimeout(() => { b.textContent = 'Copy'; }, 1400);
  } }, 'Copy');

  function drawTranscript() {
    const count = h('span', { class: 'saved' });
    const apply = () => {
      const q = find.trim().toLowerCase();
      let hits = 0;
      for (const el of transcript.children) {
        const hit = !q || el.textContent.toLowerCase().includes(q);
        el.style.display = hit ? '' : 'none';
        if (q && hit) hits++;
      }
      count.textContent = q ? `${hits} line${hits === 1 ? '' : 's'}` : '';
    };
    const input = searchField('Find in transcript', { class: 'np-find', value: find, oninput: (e) => { find = e.target.value; apply(); } });
    apply();
    return h('div', { class: 'np-transcript' }, h('div', { class: 'row np-find-row' }, input, count), transcript);
  }

  function draw() {
    const tab = (v, label) => h('button', { class: view === v ? 'on' : '', onclick: () => { flush(); view = v; draw(); } }, label);
    const parts = notesParts(c);
    // Open on a tab with something in it: notes that are only coaching (e.g. the checklist
    // written when the AI couldn't run) open on Coaching, and the empty Notes tab is left out.
    const showNotes = !!c.aiNotes && (!!parts.notes || !parts.coaching);
    if (view === 'combined' && !both?.notes) view = c.aiNotes ? 'notes' : 'mine';
    const coachTab = !!parts.coaching && coached(); // without the coach an old call's review is kept with its notes, and not shown
    if (view === 'coaching' && !coachTab) view = 'notes';
    if (view === 'notes' && !showNotes && parts.coaching) view = coachTab ? 'coaching' : 'mine';
    const tabs = h('div', { class: 'np-tabs' },
      both?.notes ? tab('combined', 'Combined notes') : null,
      showNotes ? tab('notes', !both ? 'Notes' : c.mine === false ? `${String(c.owner || 'Teammate').split(' ')[0]}’s recording` : 'My recording') : null,
      c.aiNotes && coachTab ? tab('coaching', 'Coaching') : null,
      tab('mine', c.aiNotes ? 'My notes' : 'Notes'),
      transcript && (c.transcript || []).length ? tab('transcript', 'Transcript') : null,
      view === 'coaching' ? h('span', { class: 'np-hint', title: 'Checklist review, Dream outcome and Conversation dynamics stay inside Cue' }, 'For the rep. Share links leave this out.') : null,
      h('span', { class: 'np-key' }, status),
      (view === 'transcript' || view === 'combined' || c.aiNotes || c.myNotes) ? copyBtn() : null,
      extra);

    if (view === 'transcript' && transcript) { wrap.replaceChildren(tabs, drawTranscript()); return; }
    // Pointing at a line of the notes: a small button that goes to where it was said.
    const src = h('button', { class: 'icon-btn np-src', title: 'Show where this was said', 'aria-label': 'Show where this was said', hidden: true, html: ICON.search, onclick: () => {
      const row = transcript.children[Number(src.dataset.i)];
      flush(); view = 'transcript'; find = ''; draw();
      if (!row) return;
      row.scrollIntoView({ block: 'center' });
      row.classList.remove('said'); void row.offsetWidth; row.classList.add('said');
    } });
    const seen = new WeakMap(); // a block of the notes -> { text, i }
    const pointAt = (e) => {
      const el = e.target.closest?.('li, p, blockquote');
      if (!el || !transcript || !(c.transcript || []).length) return;
      const text = ownText(el);
      if (seen.get(el)?.text !== text) seen.set(el, { text, i: sourceLine(text, c.transcript) });
      const { i } = seen.get(el);
      src.hidden = i < 0; src.dataset.i = i;
      if (i >= 0) src.style.top = `${el.getBoundingClientRect().top - wrap.getBoundingClientRect().top - 2}px`;
    };
    if (view === 'combined' || ((view === 'notes' || view === 'coaching') && c.aiNotes)) {
      const part = view;
      const editor = h('div', { class: `notepad md${part === 'coaching' ? ' np-coaching' : ''}`, contenteditable: viewAs || (part === 'combined' && !both.mayChange) ? 'false' : 'true', spellcheck: 'true', html: renderMd(part === 'combined' ? both.notes : part === 'coaching' ? parts.coaching : parts.notes) });
      paint(editor);
      editor.addEventListener('input', (e) => {
        // After this input is done (a list can't be made in the middle of another edit).
        if (e.inputType === 'insertText' && e.data === ' ') setTimeout(() => markdownShortcut(editor), 0);
        // Anything you change becomes yours.
        const sel = window.getSelection();
        const at = sel && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement) : null;
        const block = at && at.closest('li, p, h1, h2, h3, h4, blockquote');
        if (block && editor.contains(block) && normLine(ownText(block)) !== block.dataset.orig) {
          if (part !== 'combined') mine.add(normLine(ownText(block)));
          if (!/^H/.test(block.tagName)) block.classList.add('mine');
        }
        if (part === 'combined') return saveBoth(editor);
        saveDoc(editor, part, part === 'coaching' ? parts.notes : parts.coaching);
      });
      editor.addEventListener('mouseover', pointAt);
      editor.addEventListener('paste', (e) => {
        e.preventDefault();
        const md = e.clipboardData.getData(CUE_MD_TYPE);
        if (md && md.trim()) {
          // From Cue, through the same sanitizer as the notes. One paragraph goes in inline, at the caret.
          const html = renderMd(md).trim();
          const one = /^<p>[\s\S]*<\/p>$/.test(html) && html.indexOf('<p>', 1) < 0 ? html.slice(3, -4) : html;
          document.execCommand('insertHTML', false, one);
        }
        else document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
      });
      editor.addEventListener('keydown', (e) => {
        if (!(e.metaKey || e.ctrlKey)) return;
        const k = e.key.toLowerCase();
        if (k === 'b' || k === 'i') { e.preventDefault(); document.execCommand(k === 'b' ? 'bold' : 'italic'); }
      });
      editor.addEventListener('focus', () => document.execCommand('defaultParagraphSeparator', false, 'p'));
      editor.addEventListener('blur', flush);
      wrap.replaceChildren(tabs, editor, src);
    } else {
      const ta = h('textarea', { class: 'notes notepad-raw', placeholder: c.status === 'live' ? 'Your notes. Type as you go; after the call the AI writes the rest around them.' : 'Add your own notes.', value: c.myNotes || '', oninput: (e) => { c.myNotes = e.target.value; saveMine(e.target.value); }, onblur: flush });
      wrap.replaceChildren(tabs, ta);
    }
  }
  draw();
  return wrap;
}
