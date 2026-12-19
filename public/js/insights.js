const monthField = el('period');
monthField.value = practiceToday().slice(0, 7);
let sequence = 0;
const hours = (m) => (m / 60).toFixed(1);
async function load() {
  const n = ++sequence;
  const p = monthField.value;
  if (!p) throw Error('Choose a month.');
  const { team, summary: s, rows, cost, activity, worker } = await api('/insights?period=' + p);
  if (n !== sequence) return;
  el('caption').textContent = 'Practice report  /  ' + p;
  el('cost').value = cost ?? '';
  const cards = [
    ['Billed', cash(s.billed), 'Issued this month, pre-tax'],
    ['Receipts', cash(s.received), 'Payments this month'],
    ['Still due', cash(s.unpaid), 'On this month’s invoices'],
    ['Delivered, unbilled', cash(s.unbilled), 'Service fees before tax'],
    ['Pending drafts', cash(s.drafts), 'Before tax'],
    ['Missing tasks', s.missed, 'Expected monthly services'],
  ];
  el('score').innerHTML = cards
    .map(
      ([label, v, caption]) =>
        `<article><span>${label}</span><strong>${v}</strong><small>${caption}</small></article>`,
    )
    .join('');
  el('clients').innerHTML =
    rows
      .map(
        (c) =>
          `<tr><td>${esc(c.name)}</td><td>${hours(c.minutes)}</td><td>${cash(c.billed)}</td><td>${cash(c.unpaid)}</td><td class="${c.contribution < 0 ? 'bad' : ''}">${cash(c.contribution)}</td></tr>`,
      )
      .join('') || '<tr><td colspan="5">Log time or issue an invoice to see client totals here.</td></tr>';
  const peak = Math.max(1, ...team.map((t) => t.open));
  el('team').innerHTML = team
    .map(
      (t) =>
        `<div class="record"><strong>${esc(t.name)}</strong> · ${esc(t.username)}<small>${t.open} open · ${t.late} late · ${t.review} reviews · ${hours(t.minutes)}h</small><progress max="${peak}" value="${t.open}" aria-label="Open tasks"></progress></div>`,
    )
    .join('');
  el('worker').textContent = worker
    ? 'Last daily run · ' + new Date(worker).toLocaleString('en-IN')
    : 'No daily run recorded. You can generate work in Month close.';
  el('log').innerHTML = activity
    .map(
      (a) =>
        `<div class="record"><b>${esc(a.actor)}</b> · ${esc(a.event.replaceAll('.', ' '))}<small>${new Date(a.happened).toLocaleString('en-IN')}</small></div>`,
    )
    .join('');
}
monthField.onchange = () => execute(null, load);
el('refresh').onclick = (e) => execute(e.currentTarget, load);
el('assumptions').onsubmit = (e) => {
  e.preventDefault();
  execute(e.currentTarget.querySelector('button'), async () => {
    await api('/insights/cost', {
      method: 'PUT',
      body: { period: monthField.value, cost: el('cost').value },
    });
    await load();
  });
};
execute(null, async () => {
  await renderShell('/insights.html', 'Practice insights');
  await load();
});
