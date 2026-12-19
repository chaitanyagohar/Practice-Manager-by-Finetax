const el = (id) => document.getElementById(id);
const esc = escapeHtml;
const cash = (n) =>
  n === null ? '—' : '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const statusMsg = (message, bad = false) => {
  el('status').textContent = message;
  el('status').className = bad ? 'bad' : '';
};
async function execute(button, fn) {
  if (button) button.disabled = true;
  statusMsg('');
  try {
    await fn();
  } catch (e) {
    statusMsg(e.message, true);
    el('status').scrollIntoView({ block: 'nearest' });
  } finally {
    if (button) button.disabled = false;
  }
}
const post = (path, body) => api(path, { method: 'POST', body });
