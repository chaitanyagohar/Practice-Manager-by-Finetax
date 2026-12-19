const el = (id) => document.getElementById(id),
  esc = escapeHtml;
const money = (n) => (n == null ? '—' : '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 }));
let me,
  rows = [],
  selected,
  requestNo = 0;
const period = el('period'),
  filter = el('filter'),
  search = el('search'),
  form = el('create');
const url = new URLSearchParams(location.search);
const label = {
  create: 'Create missing task',
  receive: 'Record receipt',
  submit: 'Send for review',
  approve: 'Approve work',
  return: 'Return for changes',
  deliver: 'Record delivery proof',
  draft: 'Create invoice draft',
  waive: 'Waive fee',
};
const stage = {
  'Missing task': ['red', 'There is no task for this period. Creating one leaves earlier months open.'],
  Requested: ['yellow', 'Record what arrived and where the file is stored.'],
  Preparing: ['purple', 'The assigned owner prepares the work and sends it for independent review.'],
  'In review': ['purple', 'The reviewer can approve the work or send it back with a reason.'],
  'Proof needed': [
    'yellow',
    'Add a delivery reference or acknowledgement. This step does not submit a filing.',
  ],
  Unbilled: ['blue', 'Delivery is recorded. Prepare one draft for billing review.'],
  'Draft ready': ['green', 'The fee is linked to an invoice. Check its status in Billing.'],
  Retainer: ['green', 'The retainer covers this work. No separate charge is due.'],
  Waived: ['green', 'This fee has been waived. The reason is in the activity log.'],
};
const done = (r) => ['Draft ready', 'Retainer', 'Waived'].includes(r.phase);
const fits = {
  all: () => true,
  missing: (r) => r.phase === 'Missing task',
  open: (r) => !done(r),
  review: (r) => r.phase === 'In review',
  fees: (r) => r.phase === 'Unbilled',
  done,
};
const workBadge = (r) =>
  `<span class="tag ${stage[r.phase][0]}">${r.phase === 'Draft ready' && r.invoiceStatus && r.invoiceStatus !== 'Draft' ? esc(r.invoiceStatus) : r.phase}</span>`;
function render() {
  const list = rows.filter(
    (r) =>
      fits[filter.value](r) &&
      [r.client, r.owner, r.title].join(' ').toLowerCase().includes(search.value.trim().toLowerCase()),
  );
  const count = (k) => rows.filter(fits[k]).length;
  const billing = allowed(me, 'billing.manage');
  const m = [
    ['all', 'Tasks created', rows.length - count('missing') + ' / ' + rows.length],
    ['open', 'Needs attention', count('open')],
    ['review', 'Partner review', count('review')],
    billing
      ? ['fees', 'Unbilled fees', money(rows.filter(fits.fees).reduce((s, r) => s + r.fee, 0))]
      : ['done', 'Resolved', count('done')],
  ];
  el('metrics').innerHTML = m
    .map(
      ([key, name, n]) =>
        `<button data-view="${key}" aria-pressed="${filter.value === key}"><span>${name}</span><strong>${n}</strong></button>`,
    )
    .join('');
  const r = list.find((v) => v.id === selected) || list[0];
  selected = r?.id;
  el('jobs').innerHTML =
    list
      .map(
        (v) =>
          `<button class="job" data-id="${v.id}" aria-pressed="${v.id === selected}"><span><b>${esc(v.client)}</b><small>${esc(v.title)}</small></span><span>${esc(v.owner)}<small class="${v.late ? 'late' : ''}">${formatDate(v.dueDate)}${v.late ? ' · Late' : ''}</small></span><span>${workBadge(v)}</span><span>${billing && v.included ? 'Included' : money(v.fee)}</span></button>`,
      )
      .join('') ||
    `<p class="empty-state">${rows.length ? 'No matching services' : 'No services for this period'}</p>`;
  const note =
    r &&
    {
      Requested: 'File or receipt reference',
      'In review': 'Reason if returning for changes',
      'Proof needed': 'Delivery reference',
      Unbilled: 'Reason if waiving the fee',
    }[r.phase];
  el('detail').innerHTML = r
    ? `<div class="actions">${workBadge(r)}<button class="plain" id="back">Back to list</button></div><h2>${esc(r.client)}</h2><p>${esc(r.title)} · ${esc(r.period)}</p>
 <dl><dt>Owner</dt><dd>${esc(r.owner)}</dd><dt>Reviewer</dt><dd>${esc(r.reviewer)}</dd><dt>Target</dt><dd>${formatDate(r.dueDate)}</dd>${r.request ? `<dt>Requested</dt><dd>${esc(r.request)}</dd>` : ''}</dl>
 ${r.submissionId ? `<a class="btn secondary wide" href="/api/documents/${r.submissionId}/download">Check uploaded file</a>` : ''}
 ${me.role === 'admin' && r.phase === 'Requested' ? `<a class="plain" href="/requests.html?task=${r.taskId}">Manage upload link</a>` : ''}
 <div class="next"><p>${stage[r.phase][1]}</p>
 ${r.invoice ? `<a class="btn secondary wide" href="/invoices.html?id=${r.invoiceId}">${esc(r.invoice)} · ${esc(r.invoiceStatus)}</a>` : ''}
 ${note && r.actions.length ? `<label>${note}<input maxlength="500" id="note"></label>` : ''}
 ${r.actions.map((a, i) => `<button class="wide btn ${i ? 'secondary' : ''}" data-action="${a}">${label[a]}${a === 'draft' ? ' · ' + money(r.fee) : ''}</button>`).join('')}
 ${me.role === 'admin' ? `<div class="actions actionsExtra"><button class="plain" id="team">Update team</button>${r.end ? `<small>Ends ${r.end}</small>` : '<button class="plain" id="end">End service</button>'}</div>` : ''}
 <div id="actionError"  role="alert" class="error-msg"></div></div>
 <div class="micro">Activity</div>
 ${
   r.history
     .slice()
     .reverse()
     .map(
       (h) =>
         `<p class="log"><b>${esc(h.actor)}</b> · ${esc(label[h.action] || h.action)}${h.note ? ' — ' + esc(h.note) : ''}<small>${new Date(h.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })} IST</small></p>`,
     )
     .join('') || '<p>Service agreed. Awaiting task creation.</p>'
 }`
    : `<h3>${rows.length ? 'Try a different filter' : 'Begin with a service'}</h3><p>${rows.length ? 'Clear the search or view all services.' : 'The month fills up as you add services to your client agreements.'}</p>${me.role === 'admin' ? '<a class="btn secondary" href="/imports.html">Import clients</a>' : ''}`;
  if (el('back'))
    el('back').onclick = () => {
      search.focus();
      el('list').scrollIntoView();
    };
}
async function load(msg = '') {
  const n = ++requestNo;
  el('register').hidden = true;
  if (!period.value) period.value = practiceToday().slice(0, 7);
  el('notice').textContent = 'Loading services…';
  try {
    const result = await api('/work?period=' + period.value);
    if (requestNo !== n) return;
    rows = result;
    if (me.role === 'admin') {
      el('register').href = '/api/work/register?period=' + encodeURIComponent(period.value);
      el('register').hidden = false;
    }
    el('notice').textContent = msg;
    render();
  } catch (e) {
    if (n === requestNo) {
      el('notice').textContent = 'Could not refresh. Check the connection before continuing.';
      el('metrics').replaceChildren();
      el('jobs').replaceChildren();
      el('detail').replaceChildren();
      rows = [];
    }
    throw e;
  }
}
function showAll() {
  filter.value = 'all';
  search.value = '';
}
async function init() {
  me = await renderShell('/close.html', 'Month close');
  el('workspace').textContent = me.firmName + '  /  ' + me.name;
  el('today').textContent = 'Today · ' + formatDate(practiceToday());
  if (!allowed(me, 'billing.manage')) document.querySelector('option[value=fees]').remove();
  period.value = url.get('period') || practiceToday().slice(0, 7);
  selected = url.get('id');
  period.onchange = () => {
    showAll();
    load();
  };
  search.oninput = filter.onchange = render;
  el('metrics').onclick = (e) => {
    const b = e.target.closest('button');
    if (b) {
      search.value = '';
      filter.value = b.dataset.view;
      render();
      document.querySelector('[data-view="' + filter.value + '"]').focus({ preventScroll: true });
    }
  };
  el('jobs').onclick = (e) => {
    const b = e.target.closest('button');
    if (b) {
      selected = b.dataset.id;
      render();
      el('detail').focus({ preventScroll: true });
      if (innerWidth < 1060) el('detail').scrollIntoView();
    }
  };
  el('detail').onclick = async (e) => {
    if (e.target.id === 'team') {
      const row = rows.find((r) => r.id === selected);
      const people = await api('/members');
      const f = el('newTeam');
      for (const k of ['ownerId', 'reviewerId']) {
        f.elements[k].replaceChildren(...people.map((p) => new Option(p.name + ' · ' + p.username, p.id)));
        f.elements[k].value = row[k];
      }
      el('teamError').textContent = '';
      el('stop').onclick = () => el('reassign').close();
      f.onsubmit = async (event) => {
        event.preventDefault();
        try {
          await api('/work/' + row.id + '/team', {
            method: 'POST',
            body: Object.fromEntries(new FormData(f)),
          });
          el('reassign').close();
          await load('Team updated.');
        } catch (err) {
          el('teamError').textContent = err.message;
        }
      };
      el('reassign').showModal();
      return;
    }
    if (e.target.id === 'end') {
      if (confirm('End this service after ' + period.value + '? Existing work stays on file.')) {
        try {
          await api('/work/' + selected + '/end', { method: 'POST', body: { period: period.value } });
          await load('End period saved.');
        } catch (err) {
          el('actionError').textContent = err.message;
        }
      }
      return;
    }
    const a = e.target.dataset.action;
    if (!a) return;
    const note = el('note')?.value.trim() || '';
    if (['receive', 'return', 'deliver', 'waive'].includes(a) && !note) {
      el('actionError').textContent = 'Add the reference or reason first.';
      el('note').focus();
      return;
    }
    if (a === 'waive' && !confirm('Waive this service fee?')) return;
    const target = selected,
      month = period.value;
    const buttons = el('detail').querySelectorAll('button,input');
    buttons.forEach((b) => (b.disabled = true));
    try {
      await api('/work/' + target + '/action', { method: 'POST', body: { action: a, period: month, note } });
      if (month === period.value) {
        showAll();
        await load('Saved. The service history has been updated.');
      }
    } catch (err) {
      if (el('actionError')) el('actionError').textContent = err.message;
      else report(err);
    } finally {
      buttons.forEach((b) => (b.disabled = false));
    }
  };
  if (me.role === 'admin') setupAdmin();
  await load();
}
function setupAdmin() {
  el('new').hidden = el('sync').hidden = false;
  el('sync').onclick = async () => {
    if (
      !confirm(
        'Create all missing monthly services and recurring tasks through ' +
          period.value +
          '? Existing tasks stay open.',
      )
    )
      return;
    const result = await api('/work/schedule', { method: 'POST', body: { period: period.value } });
    await load(
      'Checked ' +
        result.expected +
        ' monthly services. Created ' +
        result.created +
        ' monthly tasks and ' +
        result.regularAdded +
        ' other recurring tasks.',
    );
  };
  el('cancel').onclick = () => el('editor').close();
  const f = form.elements;
  el('new').onclick = async () => {
    const [clients, people, quotes] = await Promise.all([
      api('/clients'),
      api('/members'),
      api('/quotations'),
    ]);
    form.reset();
    f.start.value = period.value;
    f.clientId.replaceChildren(
      new Option('Select client', ''),
      ...clients.filter((c) => c.status === 'Active').map((c) => new Option(c.name, c.id)),
    );
    for (const k of ['ownerId', 'reviewerId'])
      f[k].replaceChildren(
        new Option('Select team member', ''),
        ...people.map((u) => new Option(u.name + ' · ' + u.username, u.id)),
      );
    f.reviewerId.value = me.id;
    f.quoteId.replaceChildren(
      new Option('No quotation', ''),
      ...quotes
        .filter((q) => q.status === 'Accepted' && !q.agreementId)
        .map((q) => new Option(q.clientName + ' · ' + money(q.subtotal), q.id)),
    );
    f.quoteId.onchange = () => {
      const q = quotes.find((a) => a.id === f.quoteId.value);
      f.fee.readOnly = !!q;
      if (q) {
        f.title.value = q.items[0].desc;
        f.fee.value = q.subtotal;
        f.billing.value = 'fee';
        f.billing.onchange();
      }
    };
    f.billing.onchange = () => {
      f.fee.disabled = f.billing.value === 'retainer';
    };
    f.quoteId.onchange();
    f.billing.onchange();
    el('formError').textContent = clients.length ? '' : 'Add a client in Directory or import a CSV first.';
    el('editor').showModal();
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(form));
    b.included = b.billing === 'retainer';
    try {
      const row = await api('/work', { method: 'POST', body: b });
      el('editor').close();
      period.value = row.start;
      selected = row.id;
      showAll();
      await load('Monthly service created.');
    } catch (err) {
      el('formError').textContent = err.message;
    }
  };
}
init();
