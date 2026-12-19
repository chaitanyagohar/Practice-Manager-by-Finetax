let allInvoices = [],
  clients = [],
  clientMap = {},
  lineCounter = 0;

function renderRows() {
  const status = document.getElementById('filterStatus').value;
  let list = status ? allInvoices.filter((i) => i.status === status) : allInvoices;
  const rows = document.getElementById('rows');
  document.getElementById('emptyState').style.display = list.length ? 'none' : 'block';
  rows.innerHTML = list
    .map(
      (i) => `
    <tr data-id="${i.id}" style="cursor:pointer;">
      <td>${escapeHtml(i.invoiceNumber)}</td>
      <td>${escapeHtml(i.clientName)}</td>
      <td>${formatDate(i.date)}</td>
      <td>${formatMoney(i.total)}</td>
      <td>${formatMoney(i.amountPaid)}</td>
      <td>${badge(i.status)}</td>
      <td>${i.source === 'history' ? '<a class="btn small secondary" href="/documents.html">Originals</a>' : `<a class="btn small secondary" href="/api/invoices/${i.id}/pdf" target="_blank">PDF</a>`}</td>
    </tr>
  `,
    )
    .join('');
  rows.querySelectorAll('tr').forEach((tr) =>
    tr.addEventListener('click', (e) => {
      if (!e.target.closest('a')) openModal(tr.dataset.id);
    }),
  );
}

function lineRowHtml(item) {
  const id = 'line' + ++lineCounter;
  return `<div class="line-items-row" id="${id}">
    <input class="li-desc" value="${escapeHtml(item?.description || '')}" placeholder="Service description">
    <input class="li-qty" type="number" min="1" value="${item?.qty ?? 1}">
    <input class="li-rate" type="number" step="0.01" value="${item?.rate ?? 0}">
    <div class="li-amount" style="font-size:13px;">Rs. 0.00</div>
    <span style="cursor:pointer;color:var(--danger);" data-remove="yes">&times;</span>
  </div>`;
}

function recalc() {
  const rows = document.querySelectorAll('#lineItems .line-items-row');
  let subtotal = 0;
  rows.forEach((row) => {
    const qty = Number(row.querySelector('.li-qty').value || 0);
    const rate = Number(row.querySelector('.li-rate').value || 0);
    const amt = qty * rate;
    row.querySelector('.li-amount').textContent = formatMoney(amt);
    subtotal += amt;
  });
  const isInter = document.getElementById('f_interstate').value === 'true';
  const gstRate = Number(document.getElementById('f_rate').value || 0);
  let cgst = 0,
    sgst = 0,
    igst = 0;
  const taxPaise = Math.round((Math.round(subtotal * 100) * gstRate) / 100);
  if (isInter) igst = taxPaise / 100;
  else {
    cgst = Math.round(taxPaise / 2) / 100;
    sgst = taxPaise / 100 - cgst;
  }
  const total = subtotal + cgst + sgst + igst;
  let html = `<div><span>Subtotal</span><span>${formatMoney(subtotal)}</span></div>`;
  if (isInter) html += `<div><span>IGST</span><span>${formatMoney(igst)}</span></div>`;
  else
    html += `<div><span>CGST</span><span>${formatMoney(cgst)}</span></div><div><span>SGST</span><span>${formatMoney(sgst)}</span></div>`;
  html += `<div class="grand"><span>Total</span><span>${formatMoney(total)}</span></div>`;
  document.getElementById('totalsBox').innerHTML = html;
}

function collectItems() {
  return Array.from(document.querySelectorAll('#lineItems .line-items-row'))
    .map((row) => ({
      description: row.querySelector('.li-desc').value.trim(),
      qty: Number(row.querySelector('.li-qty').value || 1),
      rate: Number(row.querySelector('.li-rate').value || 0),
    }))
    .filter((it) => it.description);
}

let invoiceKey,
  invoiceRate = 18;
document.getElementById('lineItems').addEventListener('click', (e) => {
  if (e.target.dataset.remove) {
    e.target.parentNode.remove();
    recalc();
  }
});
function openModal(id) {
  invoiceKey = crypto.randomUUID();
  document.getElementById('f_client').disabled = !!id;
  for (const k of ['f_status', 'f_paid']) document.getElementById(k).disabled = !id;
  document.getElementById('formError').textContent = '';
  const deleteBtn = document.getElementById('deleteBtn');
  const pdfBtn = document.getElementById('pdfBtn');
  const lineItems = document.getElementById('lineItems');
  lineItems.innerHTML = '';

  if (id) {
    const inv = allInvoices.find((x) => x.id === id);
    document.getElementById('modalTitle').textContent = 'Invoice ' + inv.invoiceNumber;
    document.getElementById('invoiceId').value = inv.id;
    document.getElementById('f_client').value = inv.clientId;
    document.getElementById('f_org').value = inv.organisation || '';
    document.getElementById('f_date').value = inv.date;
    document.getElementById('f_due').value = inv.dueDate || '';
    document.getElementById('f_interstate').value = String(inv.isInterState);
    document.getElementById('f_rate').value = inv.gstRate;
    document.getElementById('f_status').value = inv.status;
    document.getElementById('f_notes').value = inv.notes || '';
    document.getElementById('f_paid').value = inv.amountPaid || 0;
    inv.items.forEach((it) => lineItems.insertAdjacentHTML('beforeend', lineRowHtml(it)));
    deleteBtn.style.display = inv.workId || inv.status !== 'Draft' ? 'none' : 'inline-flex';
    pdfBtn.style.display = 'inline-flex';
    pdfBtn.onclick = () => window.open('/api/invoices/' + inv.id + '/pdf', '_blank');
    const sendBtn = document.getElementById('sendBtn');
    sendBtn.style.display = inv.source === 'history' || inv.sentLog?.length ? 'none' : 'inline-flex';
    if (inv.source === 'history') pdfBtn.style.display = 'none';
    sendBtn.onclick = async () => {
      const client = clients.find((c) => c.id === inv.clientId);
      const to = prompt('Send this invoice to which email address?', (client && client.email) || '');
      if (!to) return;
      try {
        await api('/email/send-invoice/' + inv.id, { method: 'POST', body: { to } });
        alert('Invoice sent to ' + to + '.');
        allInvoices = await api('/invoices');
        renderRows();
      } catch (err) {
        alert('Could not send: ' + err.message);
      }
    };
  } else {
    document.getElementById('modalTitle').textContent = 'New Invoice';
    document.getElementById('invoiceForm').reset();
    document.getElementById('invoiceId').value = '';
    document.getElementById('f_date').value = practiceToday();
    document.getElementById('f_rate').value = invoiceRate;
    lineItems.insertAdjacentHTML('beforeend', lineRowHtml());
    deleteBtn.style.display = 'none';
    pdfBtn.style.display = 'none';
    document.getElementById('sendBtn').style.display = 'none';
  }
  recalc();
  document.getElementById('modalOverlay').classList.add('open');
}
function closeModal() {
  document.getElementById('modalOverlay').classList.remove('open');
}

(async () => {
  const me = await renderShell('/invoices.html', 'Billing / Invoices');
  if (me.role === 'admin') invoiceRate = (await api('/dashboard/settings')).defaultGSTRate;
  [clients, allInvoices] = await Promise.all([api('/clients'), api('/invoices')]);
  clients.forEach((c) => (clientMap[c.id] = c.name));
  document.getElementById('f_client').innerHTML = clients
    .map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`)
    .join('');
  renderRows();

  const target = new URLSearchParams(location.search).get('id');
  if (target && allInvoices.some((i) => i.id === target)) openModal(target);
  document.getElementById('filterStatus').addEventListener('change', renderRows);
  document.getElementById('addBtn').addEventListener('click', () => openModal(null));
  document.getElementById('closeModal').addEventListener('click', closeModal);
  document.getElementById('cancelBtn').addEventListener('click', closeModal);
  document.getElementById('addLineBtn').addEventListener('click', () => {
    document.getElementById('lineItems').insertAdjacentHTML('beforeend', lineRowHtml());
    recalc();
  });
  document.getElementById('lineItems').addEventListener('input', recalc);
  document.getElementById('f_interstate').addEventListener('change', recalc);
  document.getElementById('f_rate').addEventListener('input', recalc);

  document.getElementById('invoiceForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('invoiceId').value;
    const items = collectItems();
    if (!items.length) {
      document.getElementById('formError').textContent = 'Add at least one line item';
      return;
    }
    const payload = {
      clientId: document.getElementById('f_client').value,
      organisation: document.getElementById('f_org').value.trim(),
      date: document.getElementById('f_date').value,
      dueDate: document.getElementById('f_due').value,
      isInterState: document.getElementById('f_interstate').value === 'true',
      gstRate: Number(document.getElementById('f_rate').value || 0),
      status: document.getElementById('f_status').value,
      notes: document.getElementById('f_notes').value.trim(),
      amountPaid: Number(document.getElementById('f_paid').value || 0),
      items,
    };
    try {
      if (id) await api('/invoices/' + id, { method: 'PUT', body: payload });
      else
        await api('/invoices', { method: 'POST', headers: { 'Idempotency-Key': invoiceKey }, body: payload });
      allInvoices = await api('/invoices');
      renderRows();
      closeModal();
    } catch (err) {
      document.getElementById('formError').textContent = err.message;
    }
  });

  document.getElementById('deleteBtn').addEventListener('click', async () => {
    const id = document.getElementById('invoiceId').value;
    if (!confirm('Delete this invoice?')) return;
    await api('/invoices/' + id, { method: 'DELETE' });
    allInvoices = await api('/invoices');
    renderRows();
    closeModal();
  });
})();
