let allTasks = [],
  clients = [],
  categories = [],
  recurrenceOptions = [];
const clientMap = {};

// NEW: Track if the logged in user is an Admin
let isAdmin = false;

function renderRows() {
  const status = document.getElementById('filterStatus').value;
  const category = document.getElementById('filterCategory').value;
  const clientId = document.getElementById('filterClient').value;
  const recurring = document.getElementById('filterRecurring').value;
  const search = document.getElementById('searchBox').value.trim().toLowerCase();
  let list = allTasks;

  if (status) list = list.filter((t) => t.status === status || t.stage === status);
  if (category) list = list.filter((t) => t.category === category);
  if (clientId) list = list.filter((t) => t.clientId === clientId);
  if (recurring === 'recurring') list = list.filter((t) => t.recurrence && t.recurrence !== 'None');
  if (recurring === 'onetime') list = list.filter((t) => !t.recurrence || t.recurrence === 'None');
  if (search)
    list = list.filter((t) =>
      [t.title, t.notes, t.category].filter(Boolean).some((f) => f.toLowerCase().includes(search)),
    );

  const rows = document.getElementById('rows');
  document.getElementById('emptyState').style.display = list.length ? 'none' : 'block';
  rows.innerHTML = list
    .map(
      (t) => `
    <tr data-id="${t.id}" style="cursor:pointer;">
      <td>${formatDate(t.dueDate)}</td>
      <td>${escapeHtml(t.title)}</td>
      <td>${escapeHtml(t.category)}</td>
      <td>${escapeHtml(clientMap[t.clientId] || '-')}</td>
      <td>${escapeHtml(t.assignedTo || '-')}</td>
      <td>${escapeHtml(t.priority)}</td>
      <td>${t.recurrence && t.recurrence !== 'None' ? `<span class="badge status-InProgress">↻ ${escapeHtml(t.recurrence)}</span>` : '<span class="muted">One-time</span>'}</td>
      <td>${badge(t.stage)}${t.late ? ' ' + badge('Overdue') : ''}</td>
    </tr>
  `,
    )
    .join('');
  rows.querySelectorAll('tr').forEach((tr) => tr.addEventListener('click', () => openModal(tr.dataset.id)));
}

function openModal(id) {
  document.getElementById('formError').textContent = '';
  const deleteBtn = document.getElementById('deleteBtn');
  const seriesHint = document.getElementById('seriesHint');

  // NEW: Disable major fields if user is NOT an admin
  const fieldsToLock = [
    'f_title',
    'f_client',
    'f_category',
    'f_due',
    'f_assigned',
    'f_priority',
    'f_recurrence',
  ];
  fieldsToLock.forEach((fieldId) => {
    const el = document.getElementById(fieldId);
    el.disabled = !isAdmin;
    // Optional: make it look slightly faded for staff
    if (!isAdmin) el.style.opacity = '0.7';
  });

  if (id) {
    const t = allTasks.find((x) => x.id === id);
    if (t.agreementId) {
      location.href = '/close.html?period=' + t.period + '&id=' + t.agreementId;
      return;
    }
    document.getElementById('modalTitle').textContent = isAdmin ? 'Edit Task' : 'Update Status & Notes';
    document.getElementById('taskId').value = t.id;
    document.getElementById('f_title').value = t.title;
    document.getElementById('f_client').value = t.clientId || '';
    document.getElementById('f_category').value = t.category;
    document.getElementById('f_due').value = t.dueDate;
    document.getElementById('f_assigned').value = t.ownerId || '';
    document.getElementById('f_priority').value = t.priority || 'Medium';
    document.getElementById('f_status').value = t.stage || t.status;
    document.getElementById('f_notes').value = t.notes || '';
    document.getElementById('f_recurrence').value = t.recurrence || 'None';

    // Only show delete button for Admins
    deleteBtn.style.display = isAdmin ? 'inline-flex' : 'none';

    if (t.recurrence && t.recurrence !== 'None') {
      const seriesCount = allTasks.filter((x) => x.seriesId === (t.seriesId || t.id)).length;
      seriesHint.style.display = 'block';
      seriesHint.textContent = `Part of a ${t.recurrence.toLowerCase()} series — ${seriesCount} occurrence(s) so far. Scheduling or completion creates the next occurrence.`;
    } else {
      seriesHint.style.display = 'none';
    }
  } else {
    // Adding a new task (Admins only, button is hidden for staff but protected here just in case)
    if (!isAdmin) return;

    document.getElementById('modalTitle').textContent = 'Add Task';
    document.getElementById('taskForm').reset();
    document.getElementById('taskId').value = '';
    document.getElementById('f_recurrence').value = 'None';
    deleteBtn.style.display = 'none';
    seriesHint.style.display = 'none';
  }
  document.getElementById('modalOverlay').classList.add('open');
}

function closeModal() {
  document.getElementById('modalOverlay').classList.remove('open');
}

(async () => {
  const user = await renderShell('/tasks.html', 'Tasks');
  isAdmin = allowed(user, 'tasks.manage');
  await owners(document.getElementById('f_assigned'));
  if (!isAdmin) document.getElementById('f_assigned').disabled = true;
  // Hide Add Task button for staff
  if (!isAdmin) {
    document.getElementById('addBtn').style.display = 'none';
  }

  [clients, categories, allTasks, recurrenceOptions] = await Promise.all([
    api('/clients'),
    api('/tasks/meta/categories'),
    api('/tasks'),
    api('/tasks/meta/recurrence-options'),
  ]);
  clients.forEach((c) => (clientMap[c.id] = c.name));

  const clientOptions = clients.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  document.getElementById('f_client').innerHTML += clientOptions;
  document.getElementById('filterClient').innerHTML += clientOptions;
  const catOptions = categories.map((c) => `<option>${c}</option>`).join('');
  document.getElementById('f_category').innerHTML = catOptions;
  document.getElementById('filterCategory').innerHTML += catOptions;
  document.getElementById('f_recurrence').innerHTML = recurrenceOptions
    .map((r) => `<option>${r}</option>`)
    .join('');

  renderRows();
  const deep = new URLSearchParams(location.search).get('id');
  if (deep && allTasks.some((t) => t.id === deep)) openModal(deep);
  ['filterStatus', 'filterCategory', 'filterClient', 'filterRecurring'].forEach((id) =>
    document.getElementById(id).addEventListener('change', renderRows),
  );
  document.getElementById('searchBox').addEventListener('input', renderRows);

  document.getElementById('addBtn').addEventListener('click', () => openModal(null));
  document.getElementById('closeModal').addEventListener('click', closeModal);
  document.getElementById('cancelBtn').addEventListener('click', closeModal);

  document.getElementById('taskForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('taskId').value;
    const payload = {
      title: document.getElementById('f_title').value.trim(),
      clientId: document.getElementById('f_client').value,
      category: document.getElementById('f_category').value,
      dueDate: document.getElementById('f_due').value,
      ownerId: document.getElementById('f_assigned').value.trim(),
      priority: document.getElementById('f_priority').value,
      status: document.getElementById('f_status').value,
      notes: document.getElementById('f_notes').value.trim(),
      recurrence: document.getElementById('f_recurrence').value,
    };
    try {
      let result;
      if (id)
        result = await api('/tasks/' + id, {
          method: 'PUT',
          body: isAdmin ? payload : { status: payload.status, notes: payload.notes },
        });
      else result = await api('/tasks', { method: 'POST', body: payload });
      allTasks = await api('/tasks');
      renderRows();
      closeModal();
      if (result && result.nextOccurrence) {
        alert(
          `Next occurrence auto-created: "${result.nextOccurrence.title}" due ${formatDate(result.nextOccurrence.dueDate)}.`,
        );
      }
    } catch (err) {
      document.getElementById('formError').textContent = err.message;
    }
  });

  document.getElementById('deleteBtn').addEventListener('click', async () => {
    if (!isAdmin) return; // Extra UI guard
    const id = document.getElementById('taskId').value;
    if (!confirm('Delete this task?')) return;
    await api('/tasks/' + id, { method: 'DELETE' });
    allTasks = await api('/tasks');
    renderRows();
    closeModal();
  });
})();
