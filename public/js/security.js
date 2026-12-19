let phase;
execute(null, async () => {
  await renderShell('/security.html', 'Account security');
  const { enabled } = await api('/security/status');
  phase = enabled ? 'disable' : 'begin';
  el('headline').textContent = enabled ? 'Two-step sign-in is on.' : 'Protect your account.';
  el('sub').textContent = enabled
    ? 'Enter your password and a fresh code to turn off two-step sign-in.'
    : 'Use your authenticator app to confirm each sign-in. The setup code expires in ten minutes.';
  el('verify').hidden = !enabled;
  el('setup').hidden = false;
  el('save').textContent = enabled ? 'Turn off two-step sign-in' : 'Set up authenticator';
});
el('setup').onsubmit = (e) => {
  e.preventDefault();
  execute(el('save'), async () => {
    const r = await post('/security/' + phase, {
      password: el('password').value,
      code: el('code').value.trim(),
    });
    el('password').value = '';
    el('code').value = '';
    if (phase === 'disable') {
      location.reload();
      return;
    }
    if (phase === 'begin') {
      el('password').required = false;
      el('pw').hidden = true;
      el('verify').hidden = false;
      el('scan').hidden = false;
      el('secret').textContent = r.secret;
      el('qr').src = r.qr;
      el('headline').textContent = 'Scan and confirm.';
      el('sub').textContent = 'Scan with your authenticator app and enter the six-digit code.';
      phase = 'confirm';
      el('save').textContent = 'Verify code';
      el('code').focus();
    } else {
      el('setup').remove();
      el('headline').textContent = 'Two-step sign-in is on.';
      el('sub').textContent = 'Your other sessions are now closed.';
      el('backup').hidden = false;
      el('codes').replaceChildren(
        ...r.codes.map((code) => {
          const n = document.createElement('p');
          n.textContent = code;
          return n;
        }),
      );
    }
  });
};
