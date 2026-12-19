(async () => {
  await renderShell('/dashboard.html', 'Dashboard');
  const clients = await api('/clients');
  const clientMap = {};
  clients.forEach((c) => (clientMap[c.id] = c.name));

  const s = await api('/dashboard/summary');

  // --- ROLE-BASED UI RENDERING ---
  const titleEl = document.getElementById('pageTitle');
  const adminView = document.getElementById('adminOnlyView');
  const statGrid = document.getElementById('statGrid');

  if (s.scoped) {
    // STAFF DASHBOARD
    titleEl.innerHTML = `My Workspace`;
    document.getElementById('calendarTitle').innerText = 'My Calendar';
    document.getElementById('upcomingTitle').innerText = 'My Upcoming Deadlines';

    // Clean stats for staff (no financials)
    statGrid.innerHTML = `
      <div class="stat-card"><div class="label">My Assigned Clients</div><div class="value">${s.activeClients}</div></div>
      <div class="stat-card"><div class="label">My Pending Tasks</div><div class="value">${s.pendingTasks}</div></div>
      <div class="stat-card warn"><div class="label">My Overdue Tasks</div><div class="value">${s.overdueTasks}</div></div>
      <div class="stat-card"><div class="label">Due This Week</div><div class="value">${s.upcomingTasks.length}</div></div>
    `;

    // Hide Admin sections
    adminView.style.display = 'none';
  } else {
    // ADMIN DASHBOARD
    titleEl.innerHTML = `Firm Dashboard <span style="font-size:14px; font-weight:normal; color:var(--muted); margin-left:8px;">(Overview)</span>`;

    // Full financials for Admin
    statGrid.innerHTML = `
      <div class="stat-card"><div class="label">Active Clients</div><div class="value">${s.activeClients}</div></div>
      <div class="stat-card"><div class="label">Pending Tasks</div><div class="value">${s.pendingTasks}</div></div>
      <div class="stat-card warn"><div class="label">Overdue Tasks</div><div class="value">${s.overdueTasks}</div></div>
      <div class="stat-card"><div class="label">Invoiced This Month</div><div class="value" style="font-size:19px;">${formatMoney(s.invoicedThisMonth)}</div></div>
      <div class="stat-card warn"><div class="label">Outstanding Receivables</div><div class="value" style="font-size:19px;">${formatMoney(s.outstanding)}</div></div>
    `;

    // Show Admin charts
    adminView.style.display = 'block';
  }

  // --- POPULATE TABLES & CHARTS ---
  const tbody = document.querySelector('#upcomingTable tbody');
  if (!s.upcomingTasks.length) {
    document.getElementById('upcomingEmpty').style.display = 'block';
  } else {
    tbody.innerHTML = s.upcomingTasks
      .map(
        (t) => `
      <tr>
        <td>${formatDate(t.dueDate)}</td>
        <td>${escapeHtml(t.title)}</td>
        <td>${escapeHtml(t.category)}</td>
        <td>${escapeHtml(clientMap[t.clientId] || '-')}</td>
        <td>${badge(t.status)}</td>
      </tr>
    `,
      )
      .join('');
  }

  const a = await api('/dashboard/analytics');

  // Only render Admin charts if not scoped
  if (!s.scoped) {
    document.getElementById('activeClientsBig').textContent = a.activeClientCount;
    document.getElementById('clientGrowthChart').innerHTML = renderLineChart(a.clientGrowth);

    const statusColors = {
      Pending: CHART_COLORS.accent,
      'In Progress': '#1a4d8f',
      Overdue: CHART_COLORS.danger,
      Completed: CHART_COLORS.success,
    };
    const donutSegments = Object.entries(a.taskByStatus)
      .filter(([, v]) => v > 0)
      .map(([label, value]) => ({ label, value, color: statusColors[label] || CHART_COLORS.muted }));

    document.getElementById('taskDonutRow').innerHTML = `
      ${renderDonutChart(donutSegments)}
      <div class="donut-legend">
        ${donutSegments.map((seg) => `<span><span class="swatch" style="background:${seg.color};"></span>${seg.label} (${seg.value})</span>`).join('')}
      </div>
    `;
  }

  // Always render Progress and Calendar
  document.getElementById('taskProgressChart').innerHTML = renderStackedBarChart(a.taskProgress);
  renderEngagementCalendar(a.engagementMonth, a.engagements);

  function renderEngagementCalendar(monthStr, engagements) {
    const [y, m] = monthStr.split('-').map(Number);
    document.getElementById('engagementMonthLabel').textContent = new Date(y, m - 1, 1).toLocaleDateString(
      'en-IN',
      { month: 'long', year: 'numeric' },
    );

    document.getElementById('engWeekHeader').innerHTML = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
      .map(
        (d) =>
          `<div class="week-header" style="text-align:center; color:var(--muted); font-weight:600;">${d}</div>`,
      )
      .join('');

    const firstDay = new Date(y, m - 1, 1).getDay();
    const daysInMonth = new Date(y, m, 0).getDate();
    const todayKey = practiceToday();
    const byDate = {};
    engagements.forEach((e) => {
      (byDate[e.date] = byDate[e.date] || []).push(e);
    });

    let cells = '';
    for (let i = 0; i < firstDay; i++) cells += `<div class="calendar-cell empty"></div>`;
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dayEng = byDate[key] || [];
      const isToday = key === todayKey;
      const chips = dayEng
        .slice(0, 2)
        .map((e) => {
          const cls = e.status === 'Completed' ? 'completed' : e.status === 'Overdue' ? 'overdue' : '';
          return `<a href="/tasks.html?id=${e.id}" class="task-chip ${cls}" title="${escapeHtml(e.clientName + ' — ' + e.title)}">${escapeHtml(e.clientName)}</a>`;
        })
        .join('');
      const more =
        dayEng.length > 2 ? `<div style="font-size:8px;color:var(--muted);">+${dayEng.length - 2}</div>` : '';
      cells += `<div class="calendar-cell ${isToday ? 'today' : ''}"><div class="daynum">${d}</div>${chips}${more}</div>`;
    }
    document.getElementById('engGrid').innerHTML = cells;
  }
})();
