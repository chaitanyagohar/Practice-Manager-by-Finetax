// Shared helpers used by every page.

async function api(path, options = {}) {
  const opts = { headers: {}, ...options };
  opts.headers['X-Duesk'] = '1';
  if (opts.body && !(opts.body instanceof FormData)) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(opts.body);
  }
  opts.signal ??= AbortSignal.timeout(opts.body instanceof FormData ? 65000 : 45000);
  const res = await fetch('/api' + path, opts);
  if (res.status === 401) {
    if (!path.startsWith('/security/') && path !== '/auth/change-password')
      window.location.href = '/login.html';
    throw new Error('Not authenticated');
  }
  const isJson = (res.headers.get('content-type') || '').includes('application/json');
  const data = isJson ? await res.json() : null;
  if (!res.ok) {
    throw new Error((data && data.error) || `Request failed (${res.status})`);
  }
  return data;
}

const NAV_ITEMS = [
  ['Work'],
  ['close', 'Month close', 'layers'],
  ['dashboard', 'Overview', 'layout-dashboard'],
  ['tasks', 'Tasks', 'list-checks'],
  ['calendar', 'Calendar', 'calendar-days'],
  ['time', 'Time log', 'timer'],
  ['Clients'],
  ['requests', 'Client requests', 'inbox', 'admin'],
  ['clients', 'Directory', 'contact'],
  ['leads', 'Enquiries', 'inbox'],
  ['quotations', 'Quotations', 'file-pen-line', 'billing.manage'],
  ['discussions', 'Discussions', 'messages-square'],
  ['documents', 'Documents', 'folder'],
  ['invoices', 'Invoices', 'receipt-indian-rupee', 'billing.manage'],
  ['Manage', null, null, 'admin'],
  ['insights', 'Practice insights', 'layers', 'admin'],
  ['imports', 'Import & export', 'arrow-left-right', 'admin'],
  ['users', 'Team', 'users', 'admin'],
  ['roles', 'Custom roles', 'shield-check', 'admin'],
  ['settings', 'Firm settings', 'settings', 'admin'],
  ['Account'],
  ['security', 'Two-step sign-in', 'shield-check'],
];
function allowed(me, k) {
  return !k || me.role === 'admin' || me.permissions.includes(k);
}
async function renderShell(activeHref, title) {
  const me = await api('/auth/me');
  const sidebar = document.getElementById('sidebar');
  sidebar.innerHTML = `<div class="brand"><a href="/close.html"><img width="121" src="/SVG/duesk-by-oddlambda-plum-bg.svg" alt="Duesk by Oddlambda"></a><button id="menuBtn" aria-expanded="false">Menu</button></div>
 <nav>${NAV_ITEMS.filter((item) => allowed(me, item[3]))
   .map(([id, label, icon]) =>
     label
       ? `<a href="/${id}.html" class="${activeHref === '/' + id + '.html' ? 'active' : ''}"><img width="17" height="17" src="/icons/${icon}.svg" alt="">${label}</a>`
       : `<div class="micro">${id}</div>`,
   )
   .join('')}</nav>
 <div class="user-box"><div><b>${escapeHtml(me.name)}</b><small>${escapeHtml(me.firmName)}</small><button id="pwButton" type="button">Password</button></div><button id="logoutBtn">Sign out</button></div>`;
  document.getElementById('pageTitle').textContent = title;
  document.getElementById('menuBtn').onclick = (e) =>
    e.target.setAttribute('aria-expanded', String(sidebar.classList.toggle('expanded')));
  document.getElementById('logoutBtn').onclick = async () => {
    await api('/auth/logout', { method: 'POST' });
    location.replace('/login.html');
  };
  document.getElementById('pwButton').onclick = () => {
    const dialog = document.createElement('dialog');
    dialog.className = 'passwordDialog';
    dialog.innerHTML = `<form><h2>Account security</h2><p><a href="/security.html">Manage two-step sign-in →</a></p><label>Current password<input name="old" type="password" autocomplete="current-password" required></label><label>New password · 12 or more characters<input name="pw" type="password" minlength="12" autocomplete="new-password" required></label><p role="alert"></p><button class="btn" type="submit">Update password</button> <button type="button" class="btn secondary">Close</button><button type="button" class="btn secondary" id="others">Sign out other sessions</button></form>`;
    document.body.append(dialog);
    const f = dialog.querySelector('form');
    dialog.querySelector('button[type=button]').onclick = () => dialog.close();
    f.querySelector('#others').onclick = async () => {
      try {
        await api('/auth/close-sessions', { method: 'POST' });
        f.querySelector('p').textContent = 'Other sessions signed out.';
      } catch (e) {
        f.querySelector('p').textContent = e.message;
      }
    };
    dialog.onclose = () => dialog.remove();
    f.onsubmit = async (e) => {
      e.preventDefault();
      const message = f.querySelector('p');
      try {
        await api('/auth/change-password', {
          method: 'POST',
          body: { currentPassword: f.elements.old.value, newPassword: f.elements.pw.value },
        });
        message.textContent = 'Password changed. Other sessions are signed out.';
        f.reset();
      } catch (err) {
        message.textContent = err.message;
      }
    };
    dialog.showModal();
  };
  workspaceTools(me);
  return me;
}
async function owners(element, blank = 'Unassigned') {
  const users = await api('/members');
  element.replaceChildren(
    new Option(blank, ''),
    ...users.map((u) => new Option(u.name + ' · ' + u.username, u.id)),
  );
  return users;
}
function report(err) {
  let bar = document.getElementById('pageError');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'pageError';
    bar.role = 'alert';
    document.querySelector('.content').prepend(bar);
  }
  bar.textContent = err.message || 'Unable to load the workspace. Refresh to try again.';
}
window.addEventListener('unhandledrejection', (ev) => report(ev.reason));
window.addEventListener('pageshow', (evt) => {
  if (evt.persisted) location.reload();
});

function escapeHtml(str) {
  if (str === undefined || str === null) return '';
  return String(str).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

function formatMoney(n) {
  return '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function practiceToday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const fields = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return [fields.year, fields.month, fields.day].join('-');
}

function formatDate(d) {
  if (!d) return '';
  const dt = new Date(d + 'T00:00:00');
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function badge(status) {
  return `<span class="badge status-${escapeHtml(status).replace(/\s+/g, '')}">${escapeHtml(status)}</span>`;
}

// ---------------------------------------------------------------------
// Lightweight, dependency-free SVG chart helpers (no CDN / chart library —
// this app runs on an office LAN and should work without internet access).
// Each function returns an SVG string; callers do container.innerHTML = ...
// ---------------------------------------------------------------------

const CHART_COLORS = {
  navy: '#21192B',
  accent: '#F0AC12',
  success: '#1e7e34',
  danger: '#b3261e',
  muted: '#c9cfd8',
};

function monthLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short' });
}

// Area/line chart of [{month, count}] — used for Active Clients growth.
function renderLineChart(points, opts = {}) {
  const w = opts.width || 340,
    h = opts.height || 130,
    pad = 24;
  const max = Math.max(1, ...points.map((p) => p.count));
  const stepX = (w - pad * 2) / Math.max(1, points.length - 1);
  const coords = points.map((p, i) => {
    const x = pad + i * stepX;
    const y = h - pad - (p.count / max) * (h - pad * 2 - 10);
    return [x, y];
  });
  const linePath = coords
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L${coords[coords.length - 1][0].toFixed(1)},${h - pad} L${coords[0][0].toFixed(1)},${h - pad} Z`;
  const dots = coords
    .map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="${CHART_COLORS.navy}"/>`)
    .join('');
  const labels = points
    .map(
      (p, i) =>
        `<text x="${coords[i][0].toFixed(1)}" y="${h - 4}" font-size="10" fill="#6b7280" text-anchor="middle">${monthLabel(p.month)}</text>`,
    )
    .join('');
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}">
    <path d="${areaPath}" fill="${CHART_COLORS.navy}" opacity="0.08"/>
    <path d="${linePath}" fill="none" stroke="${CHART_COLORS.navy}" stroke-width="2"/>
    ${dots}${labels}
  </svg>`;
}

// Donut chart of [{label, value, color}] — used for Task Breakdown.
function renderDonutChart(segments, opts = {}) {
  const size = opts.size || 120,
    stroke = opts.stroke || 18;
  const r = (size - stroke) / 2,
    c = size / 2,
    circumference = 2 * Math.PI * r;
  const total = segments.reduce((s, seg) => s + seg.value, 0) || 1;
  let offset = 0;
  const circles = segments
    .map((seg) => {
      const frac = seg.value / total;
      const dash = frac * circumference;
      const el = `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${seg.color}" stroke-width="${stroke}"
      stroke-dasharray="${dash.toFixed(1)} ${(circumference - dash).toFixed(1)}"
      stroke-dashoffset="${(-offset).toFixed(1)}" transform="rotate(-90 ${c} ${c})"/>`;
      offset += dash;
      return el;
    })
    .join('');
  return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
    ${circles}
    <text x="${c}" y="${c - 2}" font-size="20" font-weight="700" fill="${CHART_COLORS.navy}" text-anchor="middle">${total}</text>
    <text x="${c}" y="${c + 14}" font-size="9" fill="#6b7280" text-anchor="middle">TASKS</text>
  </svg>`;
}

// Stacked bar histogram of [{month, completed, open}] — used for Task Progress.
function renderStackedBarChart(points, opts = {}) {
  const w = opts.width || 340,
    h = opts.height || 130,
    pad = 22,
    barGap = 10;
  const max = Math.max(1, ...points.map((p) => p.completed + p.open));
  const barW = (w - pad * 2 - barGap * (points.length - 1)) / points.length;
  const scale = (h - pad * 2 - 10) / max;
  const bars = points
    .map((p, i) => {
      const x = pad + i * (barW + barGap);
      const completedH = p.completed * scale;
      const openH = p.open * scale;
      const baseY = h - pad;
      return `
      <rect x="${x.toFixed(1)}" y="${(baseY - completedH).toFixed(1)}" width="${barW.toFixed(1)}" height="${completedH.toFixed(1)}" fill="${CHART_COLORS.success}" rx="2"/>
      <rect x="${x.toFixed(1)}" y="${(baseY - completedH - openH).toFixed(1)}" width="${barW.toFixed(1)}" height="${openH.toFixed(1)}" fill="${CHART_COLORS.accent}" rx="2"/>
      <text x="${(x + barW / 2).toFixed(1)}" y="${h - 4}" font-size="10" fill="#6b7280" text-anchor="middle">${monthLabel(p.month)}</text>
    `;
    })
    .join('');
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}">${bars}</svg>`;
}
function workspaceTools(me) {
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'jump';
  trigger.textContent = 'Jump to…';
  trigger.setAttribute('aria-keyshortcuts', 'Control+k Meta+k');
  document.querySelector('.sidebar .brand').after(trigger);
  const dialog = document.createElement('dialog');
  dialog.className = 'jumpMenu';
  dialog.innerHTML =
    '<form><div><input type="search" aria-label="Find a page" placeholder="Where do you want to go?" autocomplete="off"><button type="button" class="plain">Close</button></div><section></section></form>';
  document.body.append(dialog);
  const input = dialog.querySelector('input'),
    list = dialog.querySelector('section');
  const items = NAV_ITEMS.filter((i) => i[1] && allowed(me, i[3]));
  if (me.role === 'admin') items.push(['history', 'Move invoices and files']);
  function paint() {
    list.replaceChildren();
    for (const [id, name] of items.filter((r) =>
      r[1].toLowerCase().includes(input.value.trim().toLowerCase()),
    )) {
      const a = document.createElement('a');
      a.href = '/' + id + '.html';
      a.textContent = name;
      list.append(a);
    }
    if (!list.children.length) list.textContent = 'No matching pages.';
  }
  trigger.onclick = () => {
    if (document.querySelector('dialog[open],.modal-overlay.open')) return;
    input.value = '';
    paint();
    dialog.showModal();
    input.focus();
  };
  input.oninput = paint;
  dialog.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    list.querySelector('a')?.click();
  };
  dialog.querySelector('button').onclick = () => dialog.close();
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      trigger.click();
    }
  });
  document.querySelectorAll('table').forEach((t) => {
    const labels = Array.from(t.querySelectorAll('thead th'), (x) => x.textContent.trim());
    if (
      !t.tBodies[0] ||
      labels.length < 3 ||
      t.closest('dialog,.modal,.studio,.step') ||
      t.querySelector('input')
    )
      return;
    const fill = () => {
      for (const row of t.tBodies[0].rows) {
        if (row.cells.length !== labels.length) continue;
        row.classList.add('labelled');
        Array.from(row.cells).forEach((c, i) => {
          c.dataset.field = labels[i];
        });
        if (row.dataset.id && !row.hasAttribute('tabindex')) {
          row.tabIndex = 0;
          row.onkeydown = (e) => {
            if (e.key === 'Enter' && e.target === row) row.click();
          };
        }
      }
    };
    fill();
    new MutationObserver(fill).observe(t.tBodies[0], { childList: true });
    t.classList.add('friendly');
  });
}
