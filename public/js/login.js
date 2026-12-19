const form = document.querySelector('form');
const error = document.querySelector('#error');
fetch('/api/mode')
  .then((r) => r.json())
  .then(({ demo }) => {
    if (demo) {
      document.querySelector('#samples').hidden = false;
      const fill = (u) => {
        form.elements.workspace.value = 'sample';
        form.elements.username.value = u;
        form.elements.password.value = 'sample-only-2026';
      };
      fill('riya');
      for (const btn of document.querySelectorAll('[data-who]')) btn.onclick = () => fill(btn.dataset.who);
    }
  })
  .catch(() => {
    error.textContent = 'Check your connection.';
  });
form.onsubmit = async (e) => {
  e.preventDefault();
  const btn = form.querySelector('#submit');
  btn.disabled = true;
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'X-Duesk': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(new FormData(form))),
    });
    const result = await res.json();
    if (!res.ok) throw Error(result.error || 'Could not sign in.');
    if (result.requiresCode) {
      document.getElementById('factor').hidden = false;
      form.elements.code.focus();
      btn.textContent = 'Verify and sign in';
      btn.disabled = false;
      return;
    }
    location.href = '/close.html';
  } catch (err) {
    error.textContent = err.message;
    btn.disabled = false;
  }
};
