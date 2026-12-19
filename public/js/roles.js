let roles = [],
  permissions = [];

function renderRows() {
  const rows = document.getElementById('rows');
  document.getElementById('emptyState').style.display = roles.length ? 'none' : 'block';
  rows.innerHTML = roles
    .map(
      (r) => `
    <tr data-id="${r.id}" style="cursor:pointer;">
      <td><strong>${escapeHtml(r.name)}</strong></td>
      <td class="muted">${(r.permissions || []).map((p) => (permissions.find((ap) => ap.key === p) || {}).label || p).join(', ') || '(none selected)'}</td>
      <td><a class="btn small secondary">Edit</a></td>
    </tr>
  `,
    )
    .join('');
  rows
    .querySelectorAll('tr')
    .forEach((tr) =>
      tr.addEventListener('click', () => openModal(roles.find((r) => r.id === tr.dataset.id))),
    );
}

function openModal(role) {
  document.getElementById('formError').textContent = '';
  const deleteBtn = document.getElementById('deleteBtn');
  const permsList = document.getElementById('permsList');
  permsList.innerHTML = permissions
    .map(
      (p) => `
    <label style="font-weight:400; display:flex; align-items:center; gap:8px; margin-bottom:8px;">
      <input type="checkbox" value="${p.key}" style="width:auto;" ${role && (role.permissions || []).includes(p.key) ? 'checked' : ''}>
      ${escapeHtml(p.label)}
    </label>
  `,
    )
    .join('');

  if (role) {
    document.getElementById('modalTitle').textContent = 'Edit Custom Role';
    document.getElementById('itemId').value = role.id;
    document.getElementById('f_name').value = role.name;
    deleteBtn.style.display = 'inline-flex';
  } else {
    document.getElementById('modalTitle').textContent = 'Add Custom Role';
    document.getElementById('itemForm').reset();
    document.getElementById('itemId').value = '';
    deleteBtn.style.display = 'none';
  }
  document.getElementById('modalOverlay').classList.add('open');
}
function closeModal() {
  document.getElementById('modalOverlay').classList.remove('open');
}

(async () => {
  const me = await renderShell('/roles.html', 'Custom Roles');
  if (me.role !== 'admin') {
    document.querySelector('.content').innerHTML = '<p class="muted">Admin access required.</p>';
    return;
  }

  [roles, permissions] = await Promise.all([api('/roles'), api('/roles/meta/permissions')]);
  renderRows();

  document.getElementById('addBtn').addEventListener('click', () => openModal(null));
  document.getElementById('closeModal').addEventListener('click', closeModal);
  document.getElementById('cancelBtn').addEventListener('click', closeModal);

  document.getElementById('itemForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('itemId').value;
    const selected = Array.from(document.querySelectorAll('#permsList input:checked')).map((el) => el.value);
    const payload = { name: document.getElementById('f_name').value.trim(), permissions: selected };
    try {
      if (id) await api('/roles/' + id, { method: 'PUT', body: payload });
      else await api('/roles', { method: 'POST', body: payload });
      roles = await api('/roles');
      renderRows();
      closeModal();
    } catch (err) {
      document.getElementById('formError').textContent = err.message;
    }
  });

  document.getElementById('deleteBtn').addEventListener('click', async () => {
    const id = document.getElementById('itemId').value;
    if (
      !confirm(
        'Delete this custom role? Anyone currently assigned to it will lose the extra permissions (their base Admin/Staff access is unaffected).',
      )
    )
      return;
    await api('/roles/' + id, { method: 'DELETE' });
    roles = await api('/roles');
    renderRows();
    closeModal();
  });
})();
