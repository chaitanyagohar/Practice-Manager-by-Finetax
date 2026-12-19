let batch;
el('csv').onchange = () => {
  batch = null;
  el('result').hidden = true;
};
el('preview').onclick = (e) =>
  execute(e.currentTarget, async () => {
    batch = null;
    el('result').hidden = true;
    const file = el('csv').files[0];
    if (!file || file.size > 1000000) throw Error('Choose a history CSV under 1 MB.');
    const csv = await file.text(),
      v = await post('/history/preview', { csv });
    if (file !== el('csv').files[0]) return;
    const s = v.summary;
    el('summary').textContent =
      s.invoices +
      ' invoices · ' +
      s.payments +
      ' payments · ' +
      s.tasks +
      ' open tasks · ' +
      s.unchanged +
      ' unchanged · ' +
      s.errors +
      ' errors';
    el('money').textContent = cash(s.billed) + ' invoiced including tax · ' + cash(s.received) + ' received';
    el('history').innerHTML = v.rows
      .map(
        (r) =>
          `<tr class="${r.error ? 'bad' : ''}"><td>${r.line}</td><td>${esc(r.kind)}</td><td>${esc(r.reference)}</td><td>${esc(r.result)}</td></tr>`,
      )
      .join('');
    el('result').hidden = false;
    el('apply').hidden = !!s.errors || s.unchanged === v.rows.length;
    if (!s.errors) batch = { csv, token: v.token };
  });
el('apply').onclick = (e) =>
  execute(e.currentTarget, async () => {
    if (!batch) return;
    await post('/history/commit', batch);
    batch = null;
    el('result').hidden = true;
    el('csv').value = '';
    statusMsg('History imported. Review the original invoices and opening balances in Billing.');
  });
el('upload').onclick = (e) =>
  execute(e.currentTarget, async () => {
    const files = Array.from(el('files').files),
      clientCode = el('client').value;
    if (!clientCode || !files.length || files.length > 25)
      throw Error('Select one client and 1–25 documents.');
    if (!confirm('Attach ' + files.length + ' files to ' + el('client').selectedOptions[0].text + '?'))
      return;
    let added = 0,
      skipped = 0;
    for (const file of files) {
      el('progress').textContent =
        'Checking ' + file.name + ' · ' + added + ' added · ' + skipped + ' unchanged';
      const form = new FormData();
      form.append('clientCode', clientCode);
      form.append('file', file);
      const r = await post('/history/file', form);
      if (r.unchanged) skipped++;
      else added++;
    }
    el('files').value = '';
    el('progress').textContent = added + ' files added. ' + skipped + ' duplicates skipped.';
  });
execute(null, async () => {
  await renderShell('/imports.html', 'Move history');
  const clients = await api('/clients');
  el('client').replaceChildren(
    new Option('Choose a client', ''),
    ...clients.map((c) => new Option(c.name + ' · ' + (c.externalId || c.id), c.externalId || c.id)),
  );
});
