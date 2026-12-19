let info;
const q = new URLSearchParams(location.search).get('task');
function paint() {
  const list = info.pending.filter((j) => j.name.toLowerCase().includes(el('filter').value.toLowerCase()));
  el('count').textContent = list.length + (list.length === 1 ? ' request' : ' requests');
  el('jobs').innerHTML =
    list
      .map(
        (j) =>
          `<article class="request ${j.id === q ? 'chosen' : ''}"><div><strong>${esc(j.name)}</strong><small>${esc(j.request)} · ${esc(j.service)} · ${esc(j.period)}</small></div><div><b>${esc(j.state[0].toUpperCase() + j.state.slice(1))}</b><small>${formatDate(j.target)}</small></div><div class="line">${j.document ? `<a class="btn secondary" href="/api/documents/${j.document}/download">Check file</a><button class="plain" data-key="replace">Replace</button>` : `<button class="btn secondary" data-key="link">${j.state === 'open' ? 'New link' : 'Create link'}</button>${j.state !== 'revoked' ? '<button class="plain" data-key="revoke">Revoke</button>' : ''}`}<a href="/close.html?period=${j.period}&amp;id=${j.agreement}" class="plain">View work →</a></div></article>`,
      )
      .join('') || '<p>No matching requests. Services with a document request appear here.</p>';
  el('jobs')
    .querySelectorAll('article')
    .forEach((row, i) => (row.dataset.id = list[i].id));
}
function showConsent() {
  const c = info.clients.find((c) => c.id === el('client').value);
  el('channel').value = ['email', 'whatsapp'].includes(c?.consent) ? c.consent : 'off';
  el('reference').value = '';
  el('granted').checked = false;
  el('proof').hidden = el('channel').value === 'off';
}
async function load() {
  info = await api('/requests');
  paint();
  const current =
    el('client').value || info.pending.find((j) => j.id === q)?.clientId || info.pending[0]?.clientId;
  el('client').replaceChildren(...info.clients.map((c) => new Option(c.name + ' · ' + c.consent, c.id)));
  if (current) el('client').value = current;
  showConsent();
  el('explain').textContent = info.demo
    ? 'Demo mode. Messages stay here and no clients are contacted.'
    : 'The worker needs an enabled provider. Sent means accepted by the provider. Check unknown deliveries before contacting anyone again.';
  el('queue').innerHTML =
    info.jobs
      .map(
        (j) =>
          `<div class="record"><strong>${esc(j.client)}</strong><small>${esc(j.channel)} · ${esc(j.type)} · ${esc(j.state)} · ${j.attempts} attempts</small></div>`,
      )
      .join('') || '<p>No reminders queued.</p>';
}
el('filter').oninput = paint;
el('refresh').onclick = (e) => execute(e.currentTarget, load);
el('client').onchange = showConsent;
el('channel').onchange = () => {
  el('proof').hidden = el('channel').value === 'off';
  el('granted').checked = false;
};
el('consent').onsubmit = (e) => {
  e.preventDefault();
  execute(e.currentTarget.querySelector('button'), async () => {
    const channel = el('channel').value;
    await api('/reminders/' + el('client').value, {
      method: 'PUT',
      body: {
        enabled: channel !== 'off',
        channel,
        confirm: el('granted').checked,
        reference: el('reference').value,
      },
    });
    el('share').hidden = true;
    await load();
    el('consentResult').textContent = 'Preference updated.';
  });
};
el('run').onclick = (e) =>
  execute(e.currentTarget, async () => {
    const { queued } = await post('/reminders/run', {});
    el('runResult').textContent = queued + ' new reminders queued.';
    await load();
  });
el('jobs').onclick = (e) => {
  const b = e.target.closest('button[data-key]');
  if (!b) return;
  const row = info.pending.find((j) => j.id === b.closest('article').dataset.id);
  const op = b.dataset.key;
  if (op === 'revoke' && !confirm('Close this link and stop reminders for this request?')) return;
  if (op === 'link' && row.state === 'open' && !confirm('Replace the existing link?')) return;
  const reason = op === 'replace' ? prompt('Why is another file needed?') : '';
  if (op === 'replace' && !reason) return;
  execute(b, async () => {
    const v = await post('/requests/' + row.id + '/' + op, { reason });
    el('share').hidden = !v.path;
    if (v.path) {
      el('linkTitle').textContent = row.name + ' · ' + row.request;
      el('link').value = el('open').href = location.origin + v.path;
      el('copy').textContent = 'Copy link';
      el('share').scrollIntoView({ block: 'center' });
    } else statusMsg('Request link revoked.');
    await load();
  });
};
el('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(el('link').value);
    el('copy').textContent = 'Copied';
  } catch {
    el('link').select();
  }
};
execute(null, async () => {
  await renderShell('/requests.html', 'Client requests');
  await load();
});
