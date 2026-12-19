let items = [],
  clients = [],
  tasks = [],
  me;
const clientMap = {},
  taskMap = {};

function fmtMinutes(m) {
  const h = Math.floor(m / 60),
    mm = m % 60;
  return h ? `${h}h ${mm}m` : `${mm}m`;
}

function renderRows() {
  const clientId = document.getElementById('filterClient').value;
  const taskId = document.getElementById('filterTask').value;
  const params = new URLSearchParams();
  if (clientId) params.set('clientId', clientId);
  if (taskId) params.set('taskId', taskId);
  api('/time' + (params.toString() ? '?' + params.toString() : '')).then((list) => {
    items = list;
    const rows = document.getElementById('rows');
    document.getElementById('emptyState').style.display = list.length ? 'none' : 'block';
    rows.innerHTML = list
      .map(
        (t) => `
      <tr data-id="${t.id}" style="cursor:pointer;">
        <td>${formatDate(t.date)}</td>
        <td>${escapeHtml(t.staff || '-')}</td>
        <td>${escapeHtml(clientMap[t.clientId] || '-')}</td>
        <td>${escapeHtml(taskMap[t.taskId] || '-')}</td>
        <td>${fmtMinutes(t.minutes)}</td>
        <td class="muted">${escapeHtml(t.notes || '')}</td>
      </tr>
    `,
      )
      .join('');
    rows
      .querySelectorAll('tr')
      .forEach((tr) =>
        tr.addEventListener('click', () => openModal(items.find((i) => i.id === tr.dataset.id))),
      );
  });
}

function openModal(item) {
  document.getElementById('formError').textContent = '';
  const deleteBtn = document.getElementById('deleteBtn');
  if (item) {
    document.getElementById('modalTitle').textContent = 'Edit Time Entry';
    document.getElementById('itemId').value = item.id;
    document.getElementById('f_client').value = item.clientId || '';
    document.getElementById('f_task').value = item.taskId || '';
    document.getElementById('f_date').value = item.date;
    document.getElementById('f_minutes').value = item.minutes;
    document.getElementById('f_notes').value = item.notes || '';
    deleteBtn.style.display = 'inline-flex';
  } else {
    document.getElementById('modalTitle').textContent = 'Log Time';
    document.getElementById('itemForm').reset();
    document.getElementById('itemId').value = '';
    document.getElementById('f_date').value = practiceToday();
    deleteBtn.style.display = 'none';
  }
  document.getElementById('modalOverlay').classList.add('open');
}
function closeModal() {
  document.getElementById('modalOverlay').classList.remove('open');
}

(async () => {
  me = await renderShell('/time.html', 'Time Tracking');
  [clients, tasks] = await Promise.all([api('/clients'), api('/tasks')]);
  clients.forEach((c) => (clientMap[c.id] = c.name));
  tasks.forEach((t) => (taskMap[t.id] = t.title));

  const clientOptions = clients.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  document.getElementById('f_client').innerHTML += clientOptions;
  document.getElementById('filterClient').innerHTML += clientOptions;
  const taskOptions = tasks.map((t) => `<option value="${t.id}">${escapeHtml(t.title)}</option>`).join('');
  document.getElementById('f_task').innerHTML += taskOptions;
  document.getElementById('filterTask').innerHTML += taskOptions;

  document.getElementById('scopeNote').textContent = 'You are only seeing your own time entries.';
  if (allowed(me, 'time.viewAll')) {
    const summary = await api('/time/summary');
    document.getElementById('scopeNote').textContent =
      'Showing time entries for the whole team (you have firm-wide visibility).';
    const totalMinutes = Object.values(summary.byStaff).reduce((a, b) => a + b, 0);
    const grid = document.getElementById('summaryGrid');
    grid.style.display = 'grid';
    grid.innerHTML = `
      <div class="stat-card"><div class="label">Total Logged</div><div class="value">${fmtMinutes(totalMinutes)}</div></div>
      <div class="stat-card"><div class="label">Staff Members Logging Time</div><div class="value">${Object.keys(summary.byStaff).length}</div></div>
      <div class="stat-card"><div class="label">Clients With Time Logged</div><div class="value">${Object.keys(summary.byClient).filter((k) => k !== '(unassigned)').length}</div></div>
    `;
  }

  renderRows();
  document.getElementById('filterClient').addEventListener('change', renderRows);
  document.getElementById('filterTask').addEventListener('change', renderRows);
  document.getElementById('addBtn').addEventListener('click', () => openModal(null));
  document.getElementById('closeModal').addEventListener('click', closeModal);
  document.getElementById('cancelBtn').addEventListener('click', closeModal);

  document.getElementById('itemForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('itemId').value;
    const payload = {
      clientId: document.getElementById('f_client').value,
      taskId: document.getElementById('f_task').value,
      date: document.getElementById('f_date').value,
      minutes: Number(document.getElementById('f_minutes').value),
      notes: document.getElementById('f_notes').value.trim(),
    };
    try {
      if (id) await api('/time/' + id, { method: 'PUT', body: payload });
      else await api('/time', { method: 'POST', body: payload });
      renderRows();
      closeModal();
    } catch (err) {
      document.getElementById('formError').textContent = err.message;
    }
  });

  document.getElementById('deleteBtn').addEventListener('click', async () => {
    const id = document.getElementById('itemId').value;
    if (!confirm('Delete this time entry?')) return;
    await api('/time/' + id, { method: 'DELETE' });
    renderRows();
    closeModal();
  });
})();
