const token = location.hash.slice(1);
history.replaceState(null, '', location.pathname);
const by = (id) => document.getElementById(id);
async function portal(route, body) {
  const r = await fetch('/api/portal/' + route, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'X-Duesk': '1', 'X-Duesk-Request': token },
    body,
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.error || 'Please ask the firm for another request.');
  return data;
}
async function start() {
  try {
    const r = await portal('view');
    by('firm').textContent = r.firm;
    by('subject').textContent = r.request;
    by('explain').textContent = 'For ' + r.period + '  ·  Requested by ' + r.target;
    by('send').hidden = false;
  } catch {
    by('subject').textContent = 'This link is unavailable.';
    by('explain').textContent =
      'Check your connection and reopen the original link. Each link accepts one file. Ask the firm for a new one if needed.';
  }
}
by('send').onsubmit = async (e) => {
  e.preventDefault();
  const button = e.currentTarget.querySelector('button'),
    file = by('upload').files[0];
  button.disabled = true;
  by('error').textContent = '';
  try {
    if (!file?.size || file.size > 10485760) throw Error('Choose one document under 10 MB');
    const fd = new FormData();
    fd.append('file', file);
    button.textContent = 'Sending…';
    await portal('file', fd);
    by('send').reset();
    by('send').hidden = true;
    by('subject').textContent = 'Document received.';
    by('explain').textContent = 'Your firm can now review the file. This link is closed.';
  } catch (err) {
    by('error').textContent = err.message;
    button.disabled = false;
    button.textContent = 'Send to the firm';
  }
};
start();
