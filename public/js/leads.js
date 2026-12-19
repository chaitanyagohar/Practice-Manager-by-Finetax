let allLeads = [],
  services = [],
  statuses = [];
let isAdmin = false;

function renderRows() {
  const status = document.getElementById('filterStatus').value;
  const service = document.getElementById('filterService').value;
  const search = document.getElementById('searchBox').value.trim().toLowerCase();
  let list = allLeads;

  if (status) list = list.filter((l) => l.status === status);
  if (service) list = list.filter((l) => l.serviceRequested === service);
  if (search)
    list = list.filter((l) =>
      [l.name, l.phone, l.email, l.notes].filter(Boolean).some((f) => f.toLowerCase().includes(search)),
    );

  const rows = document.getElementById('rows');
  document.getElementById('emptyState').style.display = list.length ? 'none' : 'block';
  rows.innerHTML = list
    .map(
      (l) => `
    <tr data-id="${l.id}" style="cursor:pointer;">
      <td style="font-weight:600;">${escapeHtml(l.name)}</td>
      <td>${escapeHtml(l.phone)}<br><small class="muted">${escapeHtml(l.email)}</small></td>
      <td>${escapeHtml(l.serviceRequested)}</td>
      <td>${l.followUpDate ? formatDate(l.followUpDate) : '-'}</td>
      <td>${escapeHtml(l.assignedTo || '-')}</td>
      <td>${badge(l.status)}</td>
    </tr>
  `,
    )
    .join('');
  rows.querySelectorAll('tr').forEach((tr) => tr.addEventListener('click', () => openModal(tr.dataset.id)));
}

function openModal(id) {
  document.getElementById('formError').textContent = '';
  const deleteBtn = document.getElementById('deleteBtn');

  if (id) {
    const l = allLeads.find((x) => x.id === id);
    document.getElementById('modalTitle').textContent = 'Edit Lead';
    document.getElementById('leadId').value = l.id;
    document.getElementById('f_name').value = l.name;
    document.getElementById('f_phone').value = l.phone;
    document.getElementById('f_email').value = l.email || '';
    document.getElementById('f_service').value = l.serviceRequested;
    document.getElementById('f_status').value = l.status;
    document.getElementById('f_followup').value = l.followUpDate || '';
    document.getElementById('f_assigned').value = l.ownerId || '';
    document.getElementById('f_notes').value = l.notes || '';

    deleteBtn.style.display = isAdmin ? 'inline-flex' : 'none';
  } else {
    document.getElementById('modalTitle').textContent = 'Add Lead';
    document.getElementById('leadForm').reset();
    document.getElementById('leadId').value = '';
    deleteBtn.style.display = 'none';
  }
  document.getElementById('modalOverlay').classList.add('open');
}

function closeModal() {
  document.getElementById('modalOverlay').classList.remove('open');
}

(async () => {
  const user = await renderShell('/leads.html', 'Leads');
  isAdmin = allowed(user, 'leads.manage');
  await owners(document.getElementById('f_assigned'));
  if (!isAdmin) document.getElementById('f_assigned').disabled = true;
  [services, statuses, allLeads] = await Promise.all([
    api('/leads/meta/services'),
    api('/leads/meta/statuses'),
    api('/leads'),
  ]);

  const serviceOpts = services.map((s) => `<option>${s}</option>`).join('');
  document.getElementById('f_service').innerHTML = serviceOpts;
  document.getElementById('filterService').innerHTML += serviceOpts;

  const statusOpts = statuses.map((s) => `<option>${s}</option>`).join('');
  document.getElementById('f_status').innerHTML = statusOpts;
  document.getElementById('filterStatus').innerHTML += statusOpts;

  renderRows();
  ['filterStatus', 'filterService'].forEach((id) =>
    document.getElementById(id).addEventListener('change', renderRows),
  );
  document.getElementById('searchBox').addEventListener('input', renderRows);

  document.getElementById('addBtn').addEventListener('click', () => openModal(null));
  document.getElementById('closeModal').addEventListener('click', closeModal);
  document.getElementById('cancelBtn').addEventListener('click', closeModal);

  document.getElementById('leadForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('leadId').value;
    const payload = {
      name: document.getElementById('f_name').value.trim(),
      phone: document.getElementById('f_phone').value.trim(),
      email: document.getElementById('f_email').value.trim(),
      serviceRequested: document.getElementById('f_service').value,
      status: document.getElementById('f_status').value,
      followUpDate: document.getElementById('f_followup').value,
      ownerId: document.getElementById('f_assigned').value.trim(),
      notes: document.getElementById('f_notes').value.trim(),
    };
    try {
      if (id) await api('/leads/' + id, { method: 'PUT', body: payload });
      else await api('/leads', { method: 'POST', body: payload });
      allLeads = await api('/leads');
      renderRows();
      closeModal();
    } catch (err) {
      document.getElementById('formError').textContent = err.message;
    }
  });

  document.getElementById('deleteBtn').addEventListener('click', async () => {
    if (!isAdmin) return;
    const id = document.getElementById('leadId').value;
    if (!confirm('Delete this lead?')) return;
    await api('/leads/' + id, { method: 'DELETE' });
    allLeads = await api('/leads');
    renderRows();
    closeModal();
  });
})();
