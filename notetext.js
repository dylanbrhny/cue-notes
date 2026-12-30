// A call's notes as text: the coaching split from the notes, and the whole as Markdown to copy or send.
// Loaded by the main process (require) and by the pages (a plain script tag, NoteText global).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NoteText = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // The coaching written for the rep (Checklist review, Dream outcome, Conversation dynamics)
  // gets its own tab, so the notes can be edited, copied and shared without it, and it stays put.
  // The split goes by heading name on purpose: the Coaching tab is exactly what a share link
  // leaves out, so a section typed under one of these headings moves there (and stays private).
  // Saving puts the coaching after the notes; nothing is dropped.
  // Both still live in one stored document (aiNotes), so Ask, MCP and the share page see what
  // they always did. KEEP IN STEP with public.shareable_notes in supabase/029_overnight_fixes.sql:
  // a section starts at a #-#### heading whose text begins with one of these names (any case) and
  // runs to the next #-#### heading.
  const COACH_HEAD = /^#{1,4}[ \t]*(checklist review|dream outcome|conversation dynamics)/i;
  const ANY_HEAD = /^#{1,4}[ \t]/;
  function splitCoaching(md) {
    const notes = [];
    const coaching = [];
    let inCoach = false;
    for (const line of String(md || '').split('\n')) {
      if (COACH_HEAD.test(line)) inCoach = true;
      else if (ANY_HEAD.test(line)) inCoach = false;
      (inCoach ? coaching : notes).push(line);
    }
    const tidy = (a) => a.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    return { notes: tidy(notes), coaching: tidy(coaching) };
  }
  const joinNotes = (notes, coaching) => [notes, coaching].map((x) => String(x || '').trim()).filter(Boolean).join('\n\n');
  // Notes-mode calls (the plain note taker) have no coaching: never split those.
  const notesParts = (c) => (c.mode === 'notes' ? { notes: String(c.aiNotes || '').trim(), coaching: '' } : splitCoaching(c.aiNotes));

  // A meeting two of us recorded, with the notes made from both in place of this recording's own (its coaching stays):
  // what leaves Cue for the meeting as a whole.
  const withCombined = (c) => (c && c.combined && c.combined.notes ? { ...c, aiNotes: joinNotes(c.combined.notes, notesParts(c).coaching) } : c);

  // The notes as text you can paste anywhere: title, date and the notes.
  function noteMarkdown(c, body) {
    const when = c.startedAt ? new Date(c.startedAt).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    const who = (c.attendees || []).map((a) => a.name || a.email).filter(Boolean);
    const head = [`# ${c.title || 'Untitled call'}`, [when, who.length ? `With ${who.join(', ')}` : ''].filter(Boolean).join(' · ')].filter(Boolean).join('\n');
    // body: the text of one tab (Notes, Coaching, My notes). Without it: the whole notes.
    return `${head}\n\n${String(body !== undefined ? body : (c.aiNotes || c.myNotes || '')).trim()}\n`;
  }

  // The notes as they go to Salesforce: title, date, who, then the notes, without the coaching unless it's asked for:
  // the prospect's record is about them, not about how the call went.
  function sendText(c, withCoaching) {
    if (!String(c.aiNotes || '').trim()) return noteMarkdown(c, c.myNotes || '');
    const { notes, coaching } = notesParts(c);
    return noteMarkdown(c, withCoaching ? joinNotes(notes, coaching) : notes);
  }

  // Notes written again on a computer that has no measurements of the call: the section about them stays.
  // graded: the call was graded again too, so the old habit line goes (the new grade can say another one).
  function carryDynamics(old, fresh, { graded = false } = {}) {
    const had = /^### Conversation dynamics[^\n]*\n(?:(?!### )[^\n]*(?:\n|$))*/m.exec(String(old || ''));
    return !had || /^### Conversation dynamics/m.test(fresh) ? fresh : joinNotes(fresh, graded ? had[0].replace(/^[ \t]*[-*] .*\bhabit\b.*(?:\n|$)/gim, '') : had[0]);
  }

  // The transcript line a line of the notes most likely comes from: the one sharing most of its rarer words and numbers.
  // -1 when none is close (likely, not certain: notes are written in other words).
  const sayWords = (t) => new Set((String(t || '').toLowerCase().match(/[\p{L}\d]+/gu) || []).filter((w) => w.length > 3 || /\d/.test(w)));
  function sourceLine(note, lines) {
    const of = (lines || []).map((l) => sayWords(l.text));
    const want = [...sayWords(note)].map((w) => [w, Math.log(1 + of.length / (1 + of.filter((s) => s.has(w)).length))]);
    let best = -1; let top = 0;
    of.forEach((s, i) => {
      const hits = want.filter(([w]) => s.has(w));
      if (hits.length < 2 && !hits.some(([w]) => /\d/.test(w))) return;
      const score = hits.reduce((n, [, r]) => n + r, 0);
      if (score > top) { top = score; best = i; }
    });
    return best;
  }

  return { sourceLine, splitCoaching, joinNotes, notesParts, withCombined, noteMarkdown, sendText, carryDynamics };
});
