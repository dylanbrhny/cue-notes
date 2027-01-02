// Send a call's notes to Salesforce, from the call page's "…" menu. Only the admin's Mac
// can (it has the Salesforce CLI; src/main/crmpush.js does the Salesforce part). The panel
// says where the notes will land before anything is written, and nothing is created in
// Salesforce but the call activity itself. Most calls never need it: that Mac sends the notes
// by itself when it is certain which deal they belong to (crmAutoSend in main.js), and lists
// the others on Home, with why.
//
// A teammate asks the admin instead (034_crm_requests.sql): "Ask Dylan to send to
// Salesforce" in their menu. The admin's Mac lists the pending requests on Home and on the
// call ("Grant asked for Salesforce"), and each opens this same panel: the admin still sees
// the contact, deal and company and clicks Send, or dismisses the request.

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

// Home lists the pending requests. When a send or a dismiss finishes while Home is on screen
// (the admin went there mid-send), draw Home again so the call drops off the list.
const crmQueueChanged = () => { if (route.view === 'home') renderHome(); };

const crmDay = (ts) => (ts ? new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '');
const crmNames = (list) => [...new Set(list.map((r) => (Array.isArray(r.by) ? r.by : [r.by]).filter(Boolean)).flat())];

// The panel under the call's header. open() looks the call up in Salesforce and shows
// where it would go; Send writes it. onSent(record) lets the page show "In Salesforce".
// requests() is the call's pending requests from teammates (the admin's Mac): the panel says
// who asked, and Dismiss request drops them (onDismissed lets the page update).
function crmPanel(c, { flush, onSent, requests, onDismissed } = {}) {
  const box = h('div', { class: 'crm-box', hidden: true, role: 'region', 'aria-label': 'Send to Salesforce' });
  let busy = false;
  const close = () => { if (busy) return; box.hidden = true; box.replaceChildren(); };
  const show = (...kids) => { box.hidden = false; box.replaceChildren(...kids); };
  const head = (text) => h('div', { class: 'crm-head' }, text);
  const row = (k, v, sub) => h('div', { class: 'crm-row' }, h('span', { class: 'crm-k' }, k), h('span', { class: 'crm-v' }, v, sub ? h('span', { class: 'crm-sub' }, sub) : null));
  const actions = (...kids) => h('div', { class: 'crm-actions' }, ...kids);
  const btn = (label, fn, primary) => h('button', { type: 'button', class: primary ? 'btn primary' : 'btn', onclick: fn }, label);
  const wait = (text) => show(h('div', { class: 'crm-wait' }, h('span', { class: 'spin' }), text));
  const pending = () => (requests ? requests() || [] : []);
  // "Grant Breheny asked you to send this on Dec 4."
  const asked = () => {
    const why = pending().find((r) => r.why)?.why;
    const list = pending().filter((r) => !r.why);
    if (!list.length) return why ? h('div', { class: 'crm-note crm-asked' }, `Cue didn’t send this by itself. ${why}`) : null;
    const first = Math.min(...list.map((r) => r.at || Date.now()));
    return h('div', { class: 'crm-note crm-asked' }, `${crmNames(list).join(' and ') || 'A teammate'} asked you to send this${first ? ` on ${crmDay(first)}` : ''}.`);
  };
  // Dismiss request: why (the error shown, if any) goes to the teammate who asked.
  const dismissBtn = (why) => (pending().length ? btn(pending().every((r) => r.why) ? 'Don’t send this one' : 'Dismiss request', () => dismiss(why)) : null);
  const fail = (title, text, retry, canDismiss = true) => show(head(title), asked(), h('div', { class: 'crm-err' }, text), actions(retry ? btn('Try again', retry, true) : null, btn('Close', close), canDismiss ? dismissBtn(text) : null));

  async function dismiss(why) {
    if (busy) return;
    busy = true;
    wait('Taking it off the list…');
    let r;
    try { r = await call('crm:dismiss', { id: c.id, error: why || null }); } catch (e) { r = { ok: false, error: e.message }; }
    busy = false;
    if (!r || r.ok === false) return fail('Still on the list', (r && r.error) || 'Cue couldn’t reach the cloud.', () => dismiss(why), false);
    close();
    onDismissed?.();
    crmQueueChanged();
  }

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
    const coach = coached() && crmHasCoaching(c) ? h('input', { type: 'checkbox', class: 'crm-coach' }) : null;
    const lines = [];
    if (p.mode === 'update') {
      const e = p.existing || {};
      lines.push(head('Update the notes in Salesforce'), asked(),
        h('div', { class: 'crm-note' }, 'This call is already in Salesforce. Sending again replaces the notes on that activity and leaves it where it is.'),
        e.contact ? row('Contact', e.contact) : null,
        e.deal ? row('Deal', e.deal) : null,
        e.company ? row('Company', e.company) : null);
    } else {
      const how = p.how === 'calendar' ? 'the deal on the calendar meeting' : p.how === 'deal' ? 'the company’s latest deal' : '';
      lines.push(head('Send the notes to Salesforce'), asked(),
        h('div', { class: 'crm-note' }, 'Logged as a completed call. It shows on the contact, the deal and the company.'),
        p.contact ? row('Contact', p.contact.name || p.contact.email, [p.contact.title, p.contact.email].filter(Boolean).join(' · ')) : row('Contact', 'None', 'Nobody on this call is a contact in Salesforce yet, so it goes on the deal only'),
        p.deal ? row('Deal', p.deal.name, [p.deal.stage, how].filter(Boolean).join(' · ')) : row('Deal', 'None', 'No Synapse deal for this company, so it goes on the company only'),
        p.company?.name ? row('Company', p.company.name) : null,
        (p.others || []).length ? h('div', { class: 'crm-note' }, `Also on the call and in Salesforce: ${p.others.join(', ')}. The activity goes on ${p.contact?.name || 'the contact above'}.`) : null,
        (p.sameDay || []).length ? h('div', { class: 'crm-warn' }, `Already logged for that day: ${p.sameDay.map((t) => `“${t.subject || 'Untitled'}”${t.by ? ` by ${t.by}` : ''}`).join(', ')}. Sending adds this call as its own activity.`) : null);
    }
    if (coach) lines.push(h('label', { class: 'crm-check' }, coach, ' Include the coaching (checklist review, dream outcome, talk time)'));
    lines.push(actions(btn(p.mode === 'update' ? 'Update in Salesforce' : 'Send to Salesforce', () => send(p, !!coach?.checked), true), btn('Cancel', close), dismissBtn(null)));
    show(...lines);
  }

  async function send(p, withCoaching) {
    if (busy) return;
    flush?.();
    const target = p.mode === 'update' ? { mode: 'update', taskId: p.existing?.taskId } : { mode: 'create', contactId: p.contact ? p.contact.id : null, whatId: p.deal ? p.deal.id : p.company?.id || null };
    const label = crmWhere(p);
    const job = Promise.resolve().then(() => call('crm:push', { id: c.id, body: sendText(NoteText.withCombined(c), withCoaching), target, label })).catch((e) => ({ ok: false, error: e.message }));
    const entry = { job, label };
    crmSending.set(c.id, entry);
    job.then((r) => {
      if (crmSending.get(c.id) === entry) crmSending.delete(c.id);
      if (r && r.ok !== false) crmQueueChanged();
    });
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

// On the admin's Mac, under the title while teammates' requests are pending: opens the panel.
function crmRequestChip(list, open) {
  if (!list || !list.length) return null;
  const names = crmNames(list);
  const why = names.length ? '' : list.find((r) => r.why)?.why;
  if (why) return h('button', { class: 'meta-crm meta-crm-asked', type: 'button', title: `${why} Click to look at it.`, onclick: open }, 'Not in Salesforce yet');
  const first = names[0] ? names[0].split(/\s+/)[0] : 'A teammate';
  return h('button', { class: 'meta-crm meta-crm-asked', type: 'button', title: `${names.join(' and ') || 'A teammate'} asked you to send this call to Salesforce. Click to review it.`, onclick: open },
    `${names.length > 1 ? 'Teammates' : first} asked for Salesforce`);
}

// A teammate's "…" menu item: Ask (again), or where their request stands. ask comes from
// crm:state ({ admin, latest }); null hides it (the admin, the demo, or 034 not applied yet).
function crmAskItem(ask, onAsk) {
  if (!ask) return null;
  const who = ask.admin || 'the admin';
  const last = ask.latest;
  const done = (label, title) => h('button', { type: 'button', class: 'menu-done', disabled: true, title }, label);
  if (last?.status === 'pending') return done(`Asked ${who} to send to Salesforce`, `Asked on ${crmDay(last.at)}. ${who === 'the admin' ? 'The admin' : who} checks where it goes and sends it.`);
  if (last?.status === 'sent') return done('Sent to Salesforce', `${who === 'the admin' ? 'The admin' : who} sent it${last.handledAt ? ` on ${crmDay(last.handledAt)}` : ''}.`);
  const item = menuItem(last?.status === 'dismissed' ? `Ask ${who} again to send to Salesforce` : `Ask ${who} to send to Salesforce`, onAsk);
  if (last?.status === 'dismissed') item.title = `Not sent last time${last.error ? `: ${last.error}` : '.'}`;
  return item;
}

// Home on the admin's Mac: the calls teammates asked to have sent, and the ones Cue would not send
// by itself (with why). Each opens the call with the panel open; nothing is sent until Send there.
async function crmQueueSection() {
  if (WEB || viewAs || !authState.user || isClientUser() || viewer()?.role !== 'admin') return null;
  const list = await call('crm:requests').catch(() => []);
  if (!Array.isArray(list) || !list.length) return null;
  return h('div', { class: 'crm-queue' },
    h('div', { class: 'day-label' }, `To send to Salesforce · ${list.length}`),
    list.map((r) => h('button', { class: 'cu-row', onclick: () => go({ view: 'call', id: r.callId, crm: true }) },
      h('span', { class: 'cu-time' }, crmDay(r.startedAt)),
      h('span', { class: 'grow' }, h('b', {}, r.title || 'Untitled call'), h('span', {}, r.why || `${(r.by || []).join(', ') || 'A teammate'} asked ${agoText(r.at)}`)),
      h('span', { class: 'btn cu-go' }, 'Review'))));
}
