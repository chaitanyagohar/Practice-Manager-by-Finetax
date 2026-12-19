let allQuotes = [];
let isAdmin = false;

// Dynamic Item Math
function calculateTotals() {
  let subtotal = 0;
  document.querySelectorAll('.item-row').forEach((row) => {
    const qty = parseFloat(row.querySelector('.qty-input').value) || 0;
    const price = parseFloat(row.querySelector('.price-input').value) || 0;
    subtotal += qty * price;
  });
  const taxRate = parseFloat(document.getElementById('f_taxRate').value) || 0;
  const taxAmount = subtotal * (taxRate / 100);
  const total = subtotal + taxAmount;

  document.getElementById('txt_subtotal').textContent = subtotal.toFixed(2);
  document.getElementById('txt_total').textContent = total.toFixed(2);
}

function createItemRow(desc = '', qty = 1, price = 0) {
  const div = document.createElement('div');
  div.className = 'item-row';
  div.innerHTML = `
    <input type="text" class="desc-input" placeholder="Service description" style="flex: 2;" value="${escapeHtml(desc)}" required>
    <input type="number" class="qty-input" placeholder="Qty" style="flex: 0.5;" value="${qty}" min="1" required>
    <input type="number" class="price-input" placeholder="Price" style="flex: 1;" value="${price}" min="0" required>
    <button type="button" class="btn danger remove-item" style="padding: 6px 10px;">X</button>
  `;
  div.querySelector('.remove-item').addEventListener('click', () => {
    div.remove();
    calculateTotals();
  });
  div.querySelectorAll('input').forEach((inp) => inp.addEventListener('input', calculateTotals));
  document.getElementById('itemsContainer').appendChild(div);
  calculateTotals();
}

document.getElementById('addItemBtn').addEventListener('click', () => createItemRow());
document.getElementById('f_taxRate').addEventListener('input', calculateTotals);

// Generate WhatsApp & Email Text
function generateMessageText(q) {
  let itemsText = q.items.map((i) => `- ${encodeURIComponent(i.desc)}: ₹${i.price}`).join('%0A');
  return `Hello ${encodeURIComponent(q.clientName)},%0A%0AHere is the quotation for requested services from our CA firm:%0A%0A${itemsText}%0A%0A*Total Amount:* ₹${q.total}%0A%0APlease let us know if you would like to proceed.%0A%0AThank you!`;
}

function renderRows() {
  const search = document.getElementById('searchBox').value.trim().toLowerCase();
  let list = search ? allQuotes.filter((q) => q.clientName.toLowerCase().includes(search)) : allQuotes;

  const rows = document.getElementById('rows');
  document.getElementById('emptyState').style.display = list.length ? 'none' : 'block';

  rows.innerHTML = list
    .map((q) => {
      const waLink = `https://wa.me/${String(q.phone || '').replace(/\D/g, '')}?text=${generateMessageText(q)}`;
      const emailLink = `mailto:${encodeURIComponent(q.email || '')}?subject=Quotation&body=${generateMessageText(q).replace(/%0A/g, '%0D%0A')}`;

      return `
      <tr>
        <td>${formatDate(q.date)}</td>
        <td style="font-weight:600; cursor:pointer;" data-open="${q.id}" class="text-link">${escapeHtml(q.clientName)}</td>
        <td>₹${Number(q.total).toFixed(2)}</td>
        <td>${badge(q.status)}</td>
        <td>
          ${q.phone ? `<a href="${escapeHtml(waLink)}" target="_blank" class="wa-btn">WhatsApp</a>` : ''}
          ${q.email ? `<a href="${escapeHtml(emailLink)}" target="_blank" class="email-btn" style="margin-left:5px;">Email</a>` : ''}
        </td>
      </tr>
    `;
    })
    .join('');
}

document.getElementById('rows').addEventListener('click', (e) => {
  if (e.target.dataset.open) openModal(e.target.dataset.open);
});
function openModal(id) {
  document.getElementById('itemsContainer').innerHTML = '';
  const deleteBtn = document.getElementById('deleteBtn');

  if (id) {
    const q = allQuotes.find((x) => x.id === id);
    document.getElementById('modalTitle').textContent = 'Edit Quotation';
    document.getElementById('quoteId').value = q.id;
    document.getElementById('f_clientName').value = q.clientName;
    document.getElementById('f_date').value = q.date;
    document.getElementById('f_phone').value = q.phone || '';
    document.getElementById('f_email').value = q.email || '';
    document.getElementById('f_validUntil').value = q.validUntil || '';
    document.getElementById('f_status').value = q.status;

    // Reverse calculate tax rate for display
    const taxRate = q.subtotal > 0 ? ((q.tax / q.subtotal) * 100).toFixed(0) : 18;
    document.getElementById('f_taxRate').value = taxRate;

    if (q.items && q.items.length) {
      q.items.forEach((i) => createItemRow(i.desc, i.qty, i.price));
    } else {
      createItemRow();
    }
    deleteBtn.style.display = isAdmin ? 'inline-flex' : 'none';
  } else {
    document.getElementById('modalTitle').textContent = 'Create Quotation';
    document.getElementById('quoteForm').reset();
    document.getElementById('quoteId').value = '';
    document.getElementById('f_date').value = practiceToday();
    document.getElementById('f_taxRate').value = '18';
    createItemRow();
    deleteBtn.style.display = 'none';
  }
  calculateTotals();
  document.getElementById('modalOverlay').classList.add('open');
}

function closeModal() {
  document.getElementById('modalOverlay').classList.remove('open');
}

(async () => {
  await renderShell('/quotations.html', 'Quotations');
  try {
    const user = await api('/auth/me');
    if (user && user.role === 'admin') isAdmin = true;
  } catch (e) {}

  allQuotes = await api('/quotations');
  renderRows();

  document.getElementById('searchBox').addEventListener('input', renderRows);
  document.getElementById('addBtn').addEventListener('click', () => openModal(null));
  document.getElementById('closeModal').addEventListener('click', closeModal);
  document.getElementById('cancelBtn').addEventListener('click', closeModal);

  document.getElementById('quoteForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const items = [];
    document.querySelectorAll('.item-row').forEach((row) => {
      items.push({
        desc: row.querySelector('.desc-input').value,
        qty: parseFloat(row.querySelector('.qty-input').value) || 0,
        price: parseFloat(row.querySelector('.price-input').value) || 0,
      });
    });

    const subtotal = parseFloat(document.getElementById('txt_subtotal').textContent);
    const total = parseFloat(document.getElementById('txt_total').textContent);
    const tax = total - subtotal;

    const payload = {
      clientName: document.getElementById('f_clientName').value.trim(),
      date: document.getElementById('f_date').value,
      phone: document.getElementById('f_phone').value.replace(/\D/g, ''), // Strip non-numbers for WhatsApp
      email: document.getElementById('f_email').value.trim(),
      validUntil: document.getElementById('f_validUntil').value,
      status: document.getElementById('f_status').value,
      items,
      subtotal,
      tax,
      total,
    };

    const id = document.getElementById('quoteId').value;
    try {
      if (id) await api('/quotations/' + id, { method: 'PUT', body: payload });
      else await api('/quotations', { method: 'POST', body: payload });

      allQuotes = await api('/quotations');
      renderRows();
      closeModal();
    } catch (err) {
      alert(err.message);
    }
  });

  document.getElementById('deleteBtn').addEventListener('click', async () => {
    if (!isAdmin) return;
    const id = document.getElementById('quoteId').value;
    if (!confirm('Delete this quotation?')) return;
    await api('/quotations/' + id, { method: 'DELETE' });
    allQuotes = await api('/quotations');
    renderRows();
    closeModal();
  });
})();
