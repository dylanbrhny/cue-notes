// Send a call's notes to Salesforce, from the call page's "…" menu. Only the admin's Mac
// can (it has the Salesforce CLI; src/main/crmpush.js does the Salesforce part), so
// everywhere else none of this shows. The panel says where the notes will land before
// anything is written, and nothing is created in Salesforce but the call activity itself.

// The notes as they go to Salesforce: what Copy as Markdown gives (title, date, who, then
// the notes), without the coaching unless it's asked for: the prospect's record is about
// them, not about how the call went.
function crmBody(c, withCoaching) {
  if (!String(c.aiNotes || '').trim()) return noteMarkdown(c, c.myNotes || '');
  const { notes, coaching } = notesParts(c);
  return noteMarkdown(c, withCoaching ? joinNotes(notes, coaching) : notes);
}
const crmHasCoaching = (c) => !!(String(c.aiNotes || '').trim() && notesParts(c).coaching);

// Where it goes, in a few words: "Ben Falk · Falcon Machine deal".
function crmWhere(p) {
  if (!p) return '';
  if (p.mode === 'update') { const e = p.existing || {}; return [e.contact, e.deal || e.company].filter(Boolean).join(' · '); }
  return [p.contact?.name, p.deal ? p.deal.name : p.company?.name].filter(Boolean).join(' · ');
}

// Sends still running, by call id ({ job, label }): the call page can be drawn again mid-send
// (another change to the call), and the new page picks the send up where it is.
const crmSending = new Map();

// The panel under the call's header. open() looks the call up in Salesforce and shows
// where it would go; Send writes it. onSent(record) lets the page show "In Salesforce".
function crmPanel(c, { flush, onSent } = {}) {
  const box = h('div', { class: 'crm-box', hidden: true, role: 'region', 'aria-label': 'Send to Salesforce' });
  let busy = false;
  const close = () => { if (busy) return; box.hidden = true; box.replaceChildren(); };
  const show = (...kids) => { box.hidden = false; box.replaceChildren(...kids); };
  const head = (text) => h('div', { class: 'crm-head' }, text);
  const row = (k, v, sub) => h('div', { class: 'crm-row' }, h('span', { class: 'crm-k' }, k), h('span', { class: 'crm-v' }, v, sub ? h('span', { class: 'crm-sub' }, sub) : null));
  const actions = (...kids) => h('div', { class: 'crm-actions' }, ...kids);
  const btn = (label, fn, primary) => h('button', { type: 'button', class: primary ? 'btn primary' : 'btn', onclick: fn }, label);
  const wait = (text) => show(h('div', { class: 'crm-wait' }, h('span', { class: 'spin' }), text));
  const fail = (title, text, retry) => show(head(title), h('div', { class: 'crm-err' }, text), actions(retry ? btn('Try again', retry, true) : null, btn('Close', close)));

  async function open() {
    if (busy) return;
    busy = true;
    wait('Looking this call up in Salesforce…');
    let p;
    try { p = await call('crm:preview', c.id); } catch (e) { p = { ok: false, error: e.message }; }
    busy = false;
    if (!p || p.ok === false) return fail('Can’t send this call yet', (p && p.error) || 'Salesforce didn’t answer.', open);
    draw(p);
  }

  function draw(p) {
    const coach = crmHasCoaching(c) ? h('input', { type: 'checkbox', class: 'crm-coach' }) : null;
    const lines = [];
    if (p.mode === 'update') {
      const e = p.existing || {};
      lines.push(head('Update the notes in Salesforce'),
        h('div', { class: 'crm-note' }, 'This call is already in Salesforce. Sending again replaces the notes on that activity and leaves it where it is.'),
        e.contact ? row('Contact', e.contact) : null,
        e.deal ? row('Deal', e.deal) : null,
        e.company ? row('Company', e.company) : null);
    } else {
      const how = p.how === 'calendar' ? 'the deal on the calendar meeting' : p.how === 'deal' ? 'the company’s latest deal' : '';
      lines.push(head('Send the notes to Salesforce'),
        h('div', { class: 'crm-note' }, 'Logged as a completed call. It shows on the contact, the deal and the company.'),
        row('Contact', p.contact.name || p.contact.email, [p.contact.title, p.contact.email].filter(Boolean).join(' · ')),
        p.deal ? row('Deal', p.deal.name, [p.deal.stage, how].filter(Boolean).join(' · ')) : row('Deal', 'None', 'No Synapse deal for this company, so it goes on the company only'),
        p.company?.name ? row('Company', p.company.name) : null,
        (p.others || []).length ? h('div', { class: 'crm-note' }, `Also on the call and in Salesforce: ${p.others.join(', ')}. The activity goes on ${p.contact.name || 'the contact above'}.`) : null,
        (p.sameDay || []).length ? h('div', { class: 'crm-warn' }, `Already logged for that day: ${p.sameDay.map((t) => `“${t.subject || 'Untitled'}”${t.by ? ` by ${t.by}` : ''}`).join(', ')}. Sending adds this call as its own activity.`) : null);
    }
    if (coach) lines.push(h('label', { class: 'crm-check' }, coach, ' Include the coaching (checklist review, dream outcome, talk time)'));
    lines.push(actions(btn(p.mode === 'update' ? 'Update in Salesforce' : 'Send to Salesforce', () => send(p, !!coach?.checked), true), btn('Cancel', close)));
    show(...lines);
  }

  async function send(p, withCoaching) {
    if (busy) return;
    flush?.();
    const target = p.mode === 'update' ? { mode: 'update', taskId: p.existing?.taskId } : { mode: 'create', contactId: p.contact.id, whatId: p.deal ? p.deal.id : p.company?.id || null };
    const label = crmWhere(p);
    const job = Promise.resolve().then(() => call('crm:push', { id: c.id, body: crmBody(c, withCoaching), target, label })).catch((e) => ({ ok: false, error: e.message }));
    const entry = { job, label };
    crmSending.set(c.id, entry);
    job.then(() => { if (crmSending.get(c.id) === entry) crmSending.delete(c.id); });
    follow(entry, () => draw(p));
  }

  // Wait for a send (this panel's, or one a page drawn before this one started) and say how it went.
  async function follow({ job, label }, retry) {
    busy = true;
    wait('Sending to Salesforce…');
    const r = await job;
    busy = false;
    if (!r || r.ok === false) return fail('Not sent to Salesforce', (r && r.error) || 'Salesforce didn’t take it.', retry);
    show(head(r.created ? 'Sent to Salesforce' : 'Updated in Salesforce'),
      h('div', { class: 'crm-note' }, label ? `On ${label}.` : 'Logged as a completed call.'),
      actions(r.url ? btn('Open in Salesforce', () => call('shell:open', r.url), true) : null, btn('Close', close)));
    onSent?.(r);
  }

  const running = crmSending.get(c.id);
  if (running) follow(running, open);

  return { box, open };
}

// "In Salesforce" under the title, once this computer has sent the call: opens the activity.
function crmChip(sent) {
  if (!sent || !sent.taskId) return null;
  const when = sent.at ? new Date(sent.at).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '';
  const tip = `Sent to Salesforce${when ? ` on ${when}` : ''}${sent.to ? `: ${sent.to}` : ''}${sent.url ? '. Click to open it.' : ''}`;
  return sent.url
    ? h('button', { class: 'meta-crm', type: 'button', title: tip, onclick: () => call('shell:open', sent.url) }, 'In Salesforce')
    : h('span', { class: 'meta-crm', title: tip }, 'In Salesforce');
}
