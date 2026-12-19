let allClients = [];

function renderRows(list) {
  const rows = document.getElementById('rows');
  document.getElementById('emptyState').style.display = list.length ? 'none' : 'block';
  rows.innerHTML = list
    .map(
      (c) => `
    <tr data-id="${c.id}" style="cursor:pointer;">
      <td><strong>${escapeHtml(c.name)}</strong></td>
      <td>${escapeHtml(c.type)}</td>
      <td>${escapeHtml(c.pan ? '••••••' + c.pan.slice(-4) : '—')}</td>
      <td>${escapeHtml(c.gstin ? '••••••' + c.gstin.slice(-4) : '—')}</td>
      <td>${escapeHtml(c.phone)}</td>
      <td>${badge(c.status)}</td>
      <td><a class="btn small secondary" data-open="${c.id}">Open</a></td>
    </tr>
  `,
    )
    .join('');
  rows.querySelectorAll('tr').forEach((tr) => {
    tr.addEventListener('click', () => openModal(tr.dataset.id));
  });
}

function openModal(id) {
  const overlay = document.getElementById('modalOverlay');
  const deleteBtn = document.getElementById('deleteBtn');
  document.getElementById('formError').textContent = '';
  if (id) {
    const c = allClients.find((x) => x.id === id);
    document.getElementById('modalTitle').textContent = 'Edit Client';
    document.getElementById('clientId').value = c.id;
    document.getElementById('f_name').value = c.name || '';
    document.getElementById('f_assigned').value = c.ownerId || '';
    document.getElementById('f_type').value = c.type || 'Individual';
    document.getElementById('f_pan').value = c.pan || '';
    document.getElementById('f_gstin').value = c.gstin || '';
    document.getElementById('f_email').value = c.email || '';
    document.getElementById('f_phone').value = c.phone || '';
    document.getElementById('f_state').value = c.state || '';
    document.getElementById('f_status').value = c.status || 'Active';
    document.getElementById('f_address').value = c.address || '';
    document.getElementById('f_notes').value = c.notes || '';
    deleteBtn.style.display = 'inline-flex';
  } else {
    document.getElementById('modalTitle').textContent = 'Add Client';
    document.getElementById('clientForm').reset();
    document.getElementById('clientId').value = '';
    deleteBtn.style.display = 'none';
  }
  overlay.classList.add('open');
}
function closeModal() {
  document.getElementById('modalOverlay').classList.remove('open');
}

(async () => {
  const user = await renderShell('/clients.html', 'Clients');
  await owners(document.getElementById('f_assigned'));
  if (!allowed(user, 'clients.manage')) {
    document.getElementById('addBtn').hidden = true;
    document
      .querySelectorAll(
        '#clientForm input,#clientForm select,#clientForm textarea,#clientForm button[type=submit]',
      )
      .forEach((el) => (el.disabled = true));
  }
  if (user.role !== 'admin') document.getElementById('deleteBtn').hidden = true;
  allClients = await api('/clients');
  renderRows(allClients);

  document.getElementById('addBtn').addEventListener('click', () => openModal(null));
  document.getElementById('closeModal').addEventListener('click', closeModal);
  document.getElementById('cancelBtn').addEventListener('click', closeModal);

  document.getElementById('searchBox').addEventListener('input', (e) => {
    const s = e.target.value.toLowerCase();
    renderRows(
      allClients.filter((c) =>
        [c.name, c.pan, c.gstin, c.email, c.phone].filter(Boolean).some((f) => f.toLowerCase().includes(s)),
      ),
    );
  });

  document.getElementById('clientForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('clientId').value;
    const payload = {
      name: document.getElementById('f_name').value.trim(),
      ownerId: document.getElementById('f_assigned').value,
      type: document.getElementById('f_type').value,
      pan: document.getElementById('f_pan').value.trim().toUpperCase(),
      gstin: document.getElementById('f_gstin').value.trim().toUpperCase(),
      email: document.getElementById('f_email').value.trim(),
      phone: document.getElementById('f_phone').value.trim(),
      state: document.getElementById('f_state').value.trim(),
      status: document.getElementById('f_status').value,
      address: document.getElementById('f_address').value.trim(),
      notes: document.getElementById('f_notes').value.trim(),
    };
    try {
      const current = allClients.find((c) => c.id === id);
      if (
        current &&
        ((current.email || '') !== payload.email || (current.phone || '') !== payload.phone) &&
        !confirm(
          'Changing contact details closes upload links and pauses reminders for this client. Continue?',
        )
      )
        return;
      if (id) await api('/clients/' + id, { method: 'PUT', body: payload });
      else await api('/clients', { method: 'POST', body: payload });
      allClients = await api('/clients');
      renderRows(allClients);
      closeModal();
    } catch (err) {
      document.getElementById('formError').textContent = err.message;
    }
  });

  document.getElementById('deleteBtn').addEventListener('click', async () => {
    const id = document.getElementById('clientId').value;
    if (!confirm('Delete this client? This cannot be undone.')) return;
    await api('/clients/' + id, { method: 'DELETE' });
    allClients = await api('/clients');
    renderRows(allClients);
    closeModal();
  });
})();
