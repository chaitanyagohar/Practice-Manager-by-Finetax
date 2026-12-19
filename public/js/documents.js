let clientMap = {};

async function loadDocs() {
  const clientId = document.getElementById('filterClient').value;
  const docs = await api('/documents' + (clientId ? '?clientId=' + clientId : ''));
  const rows = document.getElementById('rows');
  document.getElementById('emptyState').style.display = docs.length ? 'none' : 'block';
  rows.innerHTML = docs
    .map(
      (d) => `
    <tr>
      <td>${escapeHtml(d.fileName)}</td>
      <td>${escapeHtml(clientMap[d.clientId] || '-')}</td>
      <td>${escapeHtml(d.category)}</td>
      <td>${new Date(d.uploadedAt).toLocaleDateString('en-IN')}</td>
      <td>${escapeHtml(d.uploadedBy)}</td>
      <td>${(d.sizeBytes / 1024).toFixed(0)} KB</td>
      <td>
        <a class="btn small secondary" href="/api/documents/${d.id}/download">Download</a>
        <a class="btn small danger" href="#" data-del="${d.id}">Delete</a>
      </td>
    </tr>
  `,
    )
    .join('');
  rows.querySelectorAll('[data-del]').forEach((a) => {
    a.addEventListener('click', async (e) => {
      e.preventDefault();
      if (!confirm('Delete this document?')) return;
      await api('/documents/' + a.dataset.del, { method: 'DELETE' });
      loadDocs();
    });
  });
}

(async () => {
  await renderShell('/documents.html', 'Documents');
  const clients = await api('/clients');
  clients.forEach((c) => (clientMap[c.id] = c.name));
  const options = clients.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  document.getElementById('filterClient').innerHTML += options;
  document.getElementById('f_client').innerHTML = options;

  await loadDocs();
  document.getElementById('filterClient').addEventListener('change', loadDocs);

  const overlay = document.getElementById('modalOverlay');
  document.getElementById('uploadBtn').addEventListener('click', () => overlay.classList.add('open'));
  document.getElementById('closeModal').addEventListener('click', () => overlay.classList.remove('open'));
  document.getElementById('cancelBtn').addEventListener('click', () => overlay.classList.remove('open'));

  document.getElementById('uploadForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fileInput = document.getElementById('f_file');
    if (!fileInput.files.length) return;
    const fd = new FormData();
    fd.append('clientId', document.getElementById('f_client').value);
    fd.append('category', document.getElementById('f_category').value);
    fd.append('description', document.getElementById('f_desc').value);
    fd.append('file', fileInput.files[0]);
    try {
      await api('/documents', { method: 'POST', body: fd });
      overlay.classList.remove('open');
      document.getElementById('uploadForm').reset();
      loadDocs();
    } catch (err) {
      document.getElementById('formError').textContent = err.message;
    }
  });
})();
