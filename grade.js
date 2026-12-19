// Grading a call Cue didn't coach live: "Add a call" (a recording or another tool's
// transcript) and "Grade this call" on a notes-only call. The main process does the work
// (gradeRecord in src/main/main.js); these pages ask only what a person knows: the preset,
// which voice is the rep, and when the call happened and how long it was.

let addDraft = null;  // the Add a call form, kept while you move around the app
let gradeNote = null; // { id, text }: shown on the call page right after it was graded

const toLocalInput = (ms) => {
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const fromLocalInput = (v) => { const t = new Date(v).getTime(); return Number.isFinite(t) ? t : null; };
const recordingSize = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1024 ** 2))} MB`);
const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';

function presetField(presets, value, onchange) {
  const beats = h('span', {});
  const tell = (id) => { const n = presets.find((p) => p.id === id)?.beats; beats.textContent = `${n} beat${n === 1 ? '' : 's'}. `; };
  tell(value);
  return field('Coaching preset', h('select', { class: 'input', onchange: (e) => { tell(e.target.value); onchange(e.target.value); } },
    presets.map((p) => h('option', { value: p.id, selected: p.id === value }, p.name))),
  [beats, 'Every beat counts: a call graded afterwards has nothing marked “not for this call”.']);
}
// What went wrong, just above the buttons.
const gradeError = () => h('div', { class: 'form-error grade-msg', role: 'alert' });

// Every voice that is the rep gets a tick: speaker separation can split one person into two.
// labelName turns a stored label into words ('them' is the other side of a Cue recording).
function speakerPicker(speakers, picked, labelName = (l) => l) {
  const chosen = new Set(picked || []);
  const box = h('div', { class: 'speaker-pick' });
  const draw = () => box.replaceChildren(...speakers.map((s) => h('label', { class: `speaker-row ${chosen.has(s.label) ? 'on' : ''}` },
    h('input', { type: 'checkbox', checked: chosen.has(s.label), onchange: (e) => { if (e.target.checked) chosen.add(s.label); else chosen.delete(s.label); draw(); } }),
    h('span', { class: 'speaker-tx' },
      h('span', {}, h('b', {}, labelName(s.label)), h('span', { class: 'speaker-share' }, ` · ${s.share}% of the words`)),
      (s.sample || []).map((t) => h('span', { class: 'speaker-line' }, `“${t}”`))))));
  draw();
  return { el: box, value: () => [...chosen] };
}

function minutesField(label, ms, hint) {
  const input = h('input', { type: 'number', min: '1', max: '720', step: '1', value: ms ? String(Math.max(1, Math.round(ms / 60000))) : '' });
  return { el: field(label, input, hint), value: () => Math.round(Number(input.value) * 60000) || 0 };
}

const working = (text) => h('div', { class: 'panel grade-working' }, h('div', { class: 'placeholder' }, h('span', { class: 'spin' }), text));

// After a grade: open the call, with what happened to the focus habit on top of it.
function openGraded(r) {
  gradeNote = { id: r.id, text: [r.total ? `Graded: ${[`${r.done}/${r.total} beats`, r.asked ? `${r.asked} asked, they didn’t say` : '', r.partly ? `${r.partly} partly` : '', r.missed ? `${r.missed} missed` : ''].filter(Boolean).join(' · ')}.` : 'Graded.', r.note].filter(Boolean).join(' ') };
  renderList();
  go({ view: 'call', id: r.id });
}

// ---- Add a call ---------------------------------------------------------------------

async function renderAdd() {
  const fresh = pageTicket();
  const info = await call('add:info');
  if (!fresh()) return;
  const head = [h('h1', { class: 'page' }, 'Add a call to grade'),
    h('p', { class: 'sub' }, 'For a call Cue didn’t record: upload the recording or paste its transcript. Cue grades it against a coaching preset the same way as a live call, writes the coaching notes, and counts it for the rep.')];
  if (info?.blocked || !(info?.presets || []).length) {
    $view.replaceChildren(...head, h('div', { class: 'banner warn' }, info?.blocked || 'There’s no coaching preset to grade with yet. Add one under Presets.'));
    return;
  }
  const me = info.me || { id: null, name: '' };
  const d = addDraft = addDraft || { source: 'recording', presetId: info.presetId, ownerId: me.id, startedAt: null, title: '', text: '', token: null, fileName: '', size: 0, dateFrom: null };
  if (!info.presets.some((p) => p.id === d.presetId)) d.presetId = info.presetId;
  const team = info.team || [];
  const repName = () => (team.find((m) => m.id === d.ownerId) || me).name || '';
  const msg = gradeError();
  const fail = (text) => { msg.textContent = text; };
  const body = h('div');

  const step1 = () => {
    fail('');
    const sourcePick = h('div', { class: 'src-pick', role: 'radiogroup', 'aria-label': 'What you have' },
      [['recording', 'A recording'], ['transcript', 'A transcript']].map(([id, label]) => h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(d.source === id), class: d.source === id ? 'on' : '',
        onclick: () => { d.source = id; step1(); } }, label)));
    const whenInput = h('input', { type: 'datetime-local', value: toLocalInput(d.startedAt), max: toLocalInput(Date.now() + 3600_000), oninput: (e) => { d.startedAt = fromLocalInput(e.target.value); d.dateFrom = null; whenHint.textContent = whenText(); setNext(); } });
    const next = h('button', { class: 'btn primary', type: 'button', onclick: () => prepare() }, 'Next');
    const whenText = () => (d.dateFrom ? `Read from ${d.dateFrom}. Check it: the focus habit only moves on the newest coaching call.` : 'The focus habit only moves on the newest coaching call, so set the real time.');
    const whenHint = h('div', { class: 'hint' }, whenText());
    const setNext = () => { next.disabled = !(d.startedAt && (d.source === 'recording' ? d.token : d.text.trim())); };
    // A date read from a file name fills the time (and a newer pick replaces it); one typed in stays.
    const dated = (at, from) => {
      if (d.startedAt && !d.dateFrom) return;
      d.startedAt = at || null; d.dateFrom = at ? from : null;
      whenInput.value = toLocalInput(d.startedAt);
      whenHint.textContent = whenText();
    };
    let sourceField;
    if (d.source === 'recording') {
      const chosen = h('span', { class: 'file-chosen' }, d.fileName ? `${d.fileName} · ${recordingSize(d.size)}` : 'No file chosen');
      sourceField = field('Recording', h('div', { class: 'row' },
        h('button', { class: 'btn', type: 'button', onclick: async () => {
          const r = await call('add:pickFile');
          if (!r || r.canceled) return;
          if (!r.ok) return fail(r.error);
          fail('');
          Object.assign(d, { token: r.token, fileName: r.name, size: r.size });
          chosen.textContent = `${r.name} · ${recordingSize(r.size)}`;
          dated(r.at, 'the file name');
          setNext();
        } }, d.fileName ? 'Choose another…' : 'Choose a recording…'), chosen),
        info.sttKey ? 'Audio or video from Meet, Zoom or a phone, up to 5 GB. ElevenLabs transcribes it; Cue keeps the transcript, not the recording.'
          : 'Add an ElevenLabs key in Settings first: it transcribes the recording.');
    } else {
      const ta = h('textarea', { rows: '10', spellcheck: 'false', placeholder: 'Paste the transcript here. Each line needs who said it, like “Jane Doe: We mostly get work from referrals.”', oninput: (e) => { d.text = e.target.value; setNext(); } });
      ta.value = d.text;
      sourceField = field('Transcript', h('div', { class: 'grade-paste' }, ta,
        h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: async () => {
          const r = await call('add:openText');
          if (!r || r.canceled) return;
          if (!r.ok) return fail(r.error);
          fail('');
          d.text = r.text; ta.value = r.text;
          dated(r.at, 'the file name');
          setNext();
        } }, 'Open a file…'))),
        'From Zoom, Teams, Meet, Otter or Granola, as it comes (.txt, .vtt or .srt).');
    }
    body.replaceChildren(h('div', { class: 'panel' },
      field('What you have', sourcePick),
      sourceField,
      presetField(info.presets, d.presetId, (v) => { d.presetId = v; }),
      team.length > 1 ? field('Who ran the call', h('select', { class: 'input', onchange: (e) => { d.ownerId = e.target.value; } },
        team.map((m) => h('option', { value: m.id, selected: m.id === d.ownerId }, m.id === me.id ? `${m.name} (you)` : m.name))), 'The call counts for this person.') : null,
      h('div', { class: 'field' }, h('label', {}, 'When it started'), whenInput, whenHint),
      field('Title', h('input', { type: 'text', value: d.title, placeholder: 'Cue names it from the notes', oninput: (e) => { d.title = e.target.value; } })),
      msg,
      h('div', { class: 'row grade-actions' }, next)));
    setNext();
  };

  // The recording is transcribed once: Back, or leaving the page and coming back, reuses it
  // (and waits for it if it is still running) instead of paying for a second transcription.
  const prepare = async () => {
    fail('');
    body.replaceChildren(working(d.source === 'recording' ? 'Transcribing the recording… An hour-long call takes a minute or two.' : 'Reading the transcript…'));
    const key = d.source === 'recording' ? `rec:${d.token}` : `txt:${d.ownerId}:${d.text}`;
    if (!d.prep || d.prep.key !== key) d.prep = { key, promise: call('add:prepare', d.source === 'recording' ? { token: d.token, repName: repName() } : { text: d.text, repName: repName() }) };
    const mine = d.prep;
    const r = await mine.promise;
    if (!r?.ok && d.prep === mine) d.prep = null;
    if (!fresh() || addDraft !== d) return;
    if (!r?.ok) { step1(); fail(r?.error || 'That didn’t work. Try again.'); return; }
    step2(r);
  };

  const step2 = (prep, keep = null) => {
    const who = firstName(repName()) || 'the rep';
    const picker = speakerPicker(prep.speakers, keep ? keep.rep : prep.guess);
    const length = prep.lengthMs ? null : minutesField('How long the call was (minutes)', keep?.minutes || prep.estimateMs,
      'The transcript has no times, so this is a guess from how much was said. Calls under 5 minutes don’t count toward the focus habit.');
    const go2 = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
      const rep = picker.value();
      if (!rep.length) return fail(`Tick the voice that is ${who}.`);
      if (rep.length >= prep.speakers.length) return fail('Leave at least one voice for the other side.');
      fail('');
      body.replaceChildren(working('Grading the call… This takes about a minute.'));
      const minutes = length ? length.value() : null;
      const r = await call('add:save', { addId: prep.addId, presetId: d.presetId, rep, startedAt: d.startedAt, durationMs: minutes, title: d.title, ownerId: d.ownerId });
      if (r?.ok) { addDraft = null; if (fresh()) openGraded(r); else renderList(); return; }
      if (r?.saved) { addDraft = null; flashError(r.error); renderList(); if (fresh()) go({ view: 'call', id: r.id }); return; }
      if (!fresh()) return;
      if (/expired/.test(r?.error || '')) { d.prep = null; step1(); fail(r.error); return; } // the upload has to be read again
      step2(prep, { rep, minutes });
      const err = r?.error || 'The call wasn’t graded. Try again.';
      fail(/when the call happened/.test(err) ? `${err} Use Back to change it.` : err);
    } }, 'Grade the call');
    body.replaceChildren(h('div', { class: 'panel' },
      h('h3', {}, `Which voice is ${who}?`),
      h('p', { class: 'grade-hint' }, prep.source === 'recording'
        ? `Tick every voice that is ${who}: a recording can split one person into two. Only what ${who} said counts toward the beats.`
        : `Tick every name that is ${who}. Only what ${who} said counts toward the beats.`),
      picker.el,
      length ? length.el : h('p', { class: 'grade-hint' }, `Length: ${fmtDur(prep.lengthMs)}.`),
      msg,
      h('div', { class: 'row grade-actions' },
        h('button', { class: 'btn ghost', type: 'button', onclick: () => step1() }, 'Back'), go2)));
  };

  $view.replaceChildren(...head, body);
  step1();
}

// ---- Grade this call (a notes-only call already in Cue) ----------------------------

async function renderGrade(id) {
  const fresh = pageTicket();
  const info = await call('grade:info', id);
  if (!fresh()) return;
  const back = h('button', { class: 'btn ghost', type: 'button', onclick: () => go({ view: 'call', id }) }, 'Back to the call');
  const c = info?.call;
  const head = [h('h1', { class: 'page' }, 'Grade this call'),
    c ? h('p', { class: 'sub' }, `${c.title || 'Untitled call'} · ${new Date(c.startedAt).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}, ${timeOf(c.startedAt)}`) : null];
  if (!info?.ok) {
    $view.replaceChildren(...head, h('div', { class: 'banner warn' }, info?.error || 'This call can’t be graded.'), h('div', { class: 'row' }, back));
    return;
  }
  if (!(info.presets || []).length) {
    $view.replaceChildren(...head, h('div', { class: 'banner warn' }, 'There’s no coaching preset to grade with yet. Add one under Presets.'), h('div', { class: 'row' }, back));
    return;
  }
  let presetId = info.presetId;
  const who = firstName(c.owner) || 'the rep';
  const msg = gradeError();
  const fail = (text) => { msg.textContent = text; };
  const picker = info.speakers ? speakerPicker(info.speakers, info.guess, (l) => (l === 'them' ? 'Them (the other side)' : l)) : null;
  // Calls imported from Granola have no length.
  const length = c.durationMs ? null : minutesField('How long the call was (minutes)', info.lengthMs || info.estimateMs,
    info.lengthMs ? 'From the transcript’s times.' : 'This call has no length saved, so this is a guess from how much was said. Calls under 5 minutes don’t count toward the focus habit.');
  const body = h('div');
  const draw = () => body.replaceChildren(h('div', { class: 'panel' },
    h('p', { class: 'grade-hint' }, 'Grading turns this into a coaching call: the notes are written again as coaching notes, with the checklist and what was missed. Notes you typed yourself stay; edits you made to the AI notes are replaced.'),
    presetField(info.presets, presetId, (v) => { presetId = v; }),
    picker ? field(`Which speaker is ${who}?`, picker.el, `Tick every name that is ${who}. Only what ${who} said counts toward the beats.`) : null,
    length ? length.el : null,
    msg,
    h('div', { class: 'row grade-actions' }, back, h('button', { class: 'btn primary', type: 'button', onclick: run }, 'Grade the call'))));
  const run = async () => {
    const rep = picker ? picker.value() : null;
    if (picker && !rep.length) return fail(`Tick the speaker who is ${who}.`);
    if (picker && rep.length >= info.speakers.length) return fail('Leave at least one speaker for the other side.');
    const durationMs = length ? length.value() : null;
    if (length && !(durationMs >= 60_000)) return fail('Set how long the call was.');
    fail('');
    body.replaceChildren(working('Grading the call… This takes about a minute.'));
    const r = await call('grade:run', { id, presetId, rep, durationMs });
    if (r?.ok) { if (fresh()) openGraded(r); else renderList(); return; }
    if (!fresh()) return;
    draw(); fail(r?.error || 'The call wasn’t graded. Try again.');
  };
  $view.replaceChildren(...head, body);
  draw();
}
