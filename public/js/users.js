let allUsers = [],
  me,
  customRoles = [];
const roleMap = {};

function renderRows() {
  document.getElementById('rows').innerHTML = allUsers
    .map(
      (u) => `
    <tr data-id="${u.id}" style="cursor:pointer;">
      <td>${escapeHtml(u.name)}</td><td>${escapeHtml(u.username)}</td><td>${escapeHtml(u.role)}</td>
      <td>${escapeHtml(u.email || '-')}</td><td>${u.active ? 'Yes' : 'No'}</td>
      <td class="muted">${escapeHtml(roleMap[u.customRoleId] || '-')}</td>
      <td><a class="btn small secondary">Edit</a></td>
    </tr>
  `,
    )
    .join('');
  document
    .querySelectorAll('#rows tr')
    .forEach((tr) => tr.addEventListener('click', () => openModal(tr.dataset.id)));
}

function openModal(id) {
  document.getElementById('formError').textContent = '';
  const deleteBtn = document.getElementById('deleteBtn');
  if (id) {
    const u = allUsers.find((x) => x.id === id);
    document.getElementById('modalTitle').textContent = 'Edit ' + u.name;
    document.getElementById('userId').value = u.id;
    document.getElementById('f_name').value = u.name;
    document.getElementById('f_username').value = u.username;
    document.getElementById('f_username').disabled = true;
    document.getElementById('f_role').value = u.role;
    document.getElementById('f_email').value = u.email || '';
    document.getElementById('f_customRole').value = u.customRoleId || '';
    document.getElementById('f_password').value = '';
    document.getElementById('pwLabel').textContent = 'New Password (leave blank to keep unchanged)';
    document.getElementById('f_password').required = false;
    document.getElementById('activeRow').style.display = 'block';
    document.getElementById('f_active').checked = !!u.active;
    deleteBtn.style.display = id === me.id ? 'none' : 'inline-flex';
  } else {
    document.getElementById('modalTitle').textContent = 'Add Team Member';
    document.getElementById('userForm').reset();
    document.getElementById('userId').value = '';
    document.getElementById('f_username').disabled = false;
    document.getElementById('pwLabel').textContent = 'Password *';
    document.getElementById('f_password').required = true;
    document.getElementById('activeRow').style.display = 'none';
    deleteBtn.style.display = 'none';
  }
  document.getElementById('modalOverlay').classList.add('open');
}
function closeModal() {
  document.getElementById('modalOverlay').classList.remove('open');
}

(async () => {
  me = await renderShell('/users.html', 'Team');
  if (me.role !== 'admin') {
    document.querySelector('.content').innerHTML = '<p class="muted">Admin access required.</p>';
    return;
  }
  [allUsers, customRoles] = await Promise.all([api('/users'), api('/roles')]);
  customRoles.forEach((r) => (roleMap[r.id] = r.name));
  document.getElementById('f_customRole').innerHTML += customRoles
    .map((r) => `<option value="${r.id}">${escapeHtml(r.name)}</option>`)
    .join('');
  renderRows();

  document.getElementById('addBtn').addEventListener('click', () => openModal(null));
  document.getElementById('closeModal').addEventListener('click', closeModal);
  document.getElementById('cancelBtn').addEventListener('click', closeModal);

  document.getElementById('userForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('userId').value;
    try {
      if (id) {
        const payload = {
          name: document.getElementById('f_name').value.trim(),
          role: document.getElementById('f_role').value,
          email: document.getElementById('f_email').value.trim(),
          active: document.getElementById('f_active').checked,
          customRoleId: document.getElementById('f_customRole').value,
        };
        const pw = document.getElementById('f_password').value;
        if (pw) payload.password = pw;
        await api('/users/' + id, { method: 'PUT', body: payload });
      } else {
        await api('/users', {
          method: 'POST',
          body: {
            name: document.getElementById('f_name').value.trim(),
            username: document.getElementById('f_username').value.trim(),
            password: document.getElementById('f_password').value,
            role: document.getElementById('f_role').value,
            email: document.getElementById('f_email').value.trim(),
            customRoleId: document.getElementById('f_customRole').value,
          },
        });
      }
      allUsers = await api('/users');
      renderRows();
      closeModal();
    } catch (err) {
      document.getElementById('formError').textContent = err.message;
    }
  });

  document.getElementById('deleteBtn').addEventListener('click', async () => {
    const id = document.getElementById('userId').value;
    if (!confirm('Deactivate this team member and sign them out?')) return;
    await api('/users/' + id, { method: 'DELETE' });
    allUsers = await api('/users');
    renderRows();
    closeModal();
  });
})();
