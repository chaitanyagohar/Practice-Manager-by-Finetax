const el = (id) => document.getElementById(id),
  esc = escapeHtml;
let csv, token, mapping;
const file = el('file'),
  preview = el('preview'),
  commit = el('commit'),
  review = el('review'),
  notice = el('notice');
renderShell('/imports.html', 'Import & export').then((me) => {
  if (me.role !== 'admin') document.querySelector('.content').textContent = 'Administrator access required.';
});
const fieldNames = {
  externalId: 'Client ID *',
  name: 'Client name *',
  day: 'Target day',
  offset: 'Month offset',
  start: 'First period',
  end: 'Final period',
  pan: 'PAN',
  gstin: 'GSTIN',
  request: 'Document requested',
};
file.onchange = async () => {
  csv = token = mapping = null;
  review.hidden = el('columns').hidden = true;
  preview.disabled = true;
  notice.textContent = '';

  const f = file.files[0];
  if (!f || f.size > 1000000) {
    notice.textContent = 'Choose a CSV file up to 1 MB.';
    return;
  }
  try {
    file.disabled = preview.disabled = true;
    review.hidden = true;
    csv = new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer());
    const { fields, keys, suggested } = await api('/imports/columns', { method: 'POST', body: { csv } });
    el('maps').replaceChildren(
      ...fields.map((name, i) => {
        const label = document.createElement('label');
        label.textContent = name || 'Unnamed field';
        const select = document.createElement('select');
        select.replaceChildren(
          new Option('Skip column', ''),
          ...keys.map((k) => new Option(fieldNames[k] || k[0].toUpperCase() + k.slice(1), k)),
        );
        select.value = suggested[i];
        select.onchange = () => {
          review.hidden = true;
          token = null;
          notice.textContent = 'Preview the updated matches.';
        };
        label.appendChild(select);
        return label;
      }),
    );
    el('columns').hidden = false;
    preview.disabled = false;
  } catch (e) {
    notice.textContent = e.message;
  } finally {
    file.disabled = false;
  }
};
function lock(on) {
  file.disabled = preview.disabled = on;
  for (const s of el('maps').querySelectorAll('select')) s.disabled = on;
}
preview.onclick = async () => {
  try {
    lock(true);
    review.hidden = true;
    mapping = Array.from(el('maps').querySelectorAll('select'), (s) => s.value);
    const result = await api('/imports/preview', { method: 'POST', body: { csv, mapping } });
    token = result.token;
    const { newClients, newServices, errors, unchanged } = result.summary;
    el('summary').textContent =
      `New clients · ${newClients}    /    New services · ${newServices}    /    Unchanged · ${unchanged}    /    Issues · ${errors}`;
    el('items').innerHTML = result.rows
      .map(
        (r) =>
          `<tr><td>${r.line}</td><td>${esc(r.externalId)}</td><td>${esc(r.name)}</td><td>${esc(r.service)}</td><td><span class="tag ${r.error ? 'red' : 'green'}">${esc(r.error || r.result)}</span></td></tr>`,
      )
      .join('');
    commit.disabled = !!errors || !(newClients + newServices);
    notice.textContent = errors
      ? 'Fix the flagged rows in your spreadsheet and choose it again.'
      : 'Preview only. No changes saved.';
    review.hidden = false;
    notice.scrollIntoView({ block: 'center' });
  } catch (e) {
    notice.textContent = e.message;
  } finally {
    lock(false);
  }
};
commit.onclick = async () => {
  if (!token || !confirm('Add the clients, services and first tasks shown in this preview?')) return;
  commit.disabled = true;
  lock(true);
  try {
    const s = await api('/imports/commit', { method: 'POST', body: { csv, token, mapping } });
    review.hidden = el('columns').hidden = true;
    file.value = '';
    token = csv = null;
    notice.innerHTML = `Saved ${s.newClients} clients and ${s.newServices} services. <a class="plain" href="/close.html">Go to month close</a>`;
  } catch (e) {
    notice.textContent = e.message;
    commit.disabled = false;
  } finally {
    lock(false);
    preview.disabled = !file.files.length;
    notice.scrollIntoView({ block: 'center' });
  }
};
