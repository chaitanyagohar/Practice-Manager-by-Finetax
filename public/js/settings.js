(async () => {
  const me = await renderShell('/settings.html', 'Firm Settings');
  if (me.role !== 'admin') {
    document.querySelector('.content').innerHTML = '<p class="muted">Admin access required.</p>';
    return;
  }

  const s = await api('/dashboard/settings');
  document.getElementById('f_name').value = s.firmName || '';
  document.getElementById('f_address').value = s.firmAddress || '';
  document.getElementById('f_pan').value = s.firmPAN || '';
  document.getElementById('f_gstin').value = s.firmGSTIN || '';
  document.getElementById('f_email').value = s.firmEmail || '';
  document.getElementById('f_phone').value = s.firmPhone || '';
  document.getElementById('f_prefix').value = s.invoicePrefix || 'INV';
  document.getElementById('f_rate').value = s.defaultGSTRate ?? 18;

  if (s.firmLogoFile) {
    document.getElementById('logoPreview').src = '/api/dashboard/settings/logo?t=' + Date.now();
    document.getElementById('logoPreview').style.display = 'block';
    document.getElementById('noLogoMsg').style.display = 'none';
  }

  document.getElementById('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await api('/dashboard/settings', {
      method: 'PUT',
      body: {
        firmName: document.getElementById('f_name').value.trim(),
        firmAddress: document.getElementById('f_address').value.trim(),
        firmPAN: document.getElementById('f_pan').value.trim(),
        firmGSTIN: document.getElementById('f_gstin').value.trim(),
        firmEmail: document.getElementById('f_email').value.trim(),
        firmPhone: document.getElementById('f_phone').value.trim(),
        invoicePrefix: document.getElementById('f_prefix').value.trim() || 'INV',
        defaultGSTRate: Number(document.getElementById('f_rate').value || 0),
      },
    });
    const msg = document.getElementById('savedMsg');
    msg.textContent = 'Saved.';
    setTimeout(() => (msg.textContent = ''), 2000);
  });

  document.getElementById('logoForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fileInput = document.getElementById('f_logo');
    const logoMsg = document.getElementById('logoMsg');
    if (!fileInput.files.length) {
      logoMsg.textContent = 'Choose a file first.';
      return;
    }
    const fd = new FormData();
    fd.append('logo', fileInput.files[0]);
    try {
      await api('/dashboard/settings/logo', { method: 'POST', body: fd });
      document.getElementById('logoPreview').src = '/api/dashboard/settings/logo?t=' + Date.now();
      document.getElementById('logoPreview').style.display = 'block';
      document.getElementById('noLogoMsg').style.display = 'none';
      logoMsg.style.color = 'var(--success)';
      logoMsg.textContent = 'Logo updated.';
    } catch (err) {
      logoMsg.style.color = 'var(--danger)';
      logoMsg.textContent = err.message;
    }
  });

  document.getElementById('pwForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pwMsg = document.getElementById('pwMsg');
    pwMsg.style.color = 'var(--danger)';
    try {
      await api('/auth/change-password', {
        method: 'POST',
        body: {
          currentPassword: document.getElementById('cur_pw').value,
          newPassword: document.getElementById('new_pw').value,
        },
      });
      pwMsg.style.color = 'var(--success)';
      pwMsg.textContent = 'Password updated.';
      document.getElementById('pwForm').reset();
    } catch (err) {
      pwMsg.textContent = err.message;
    }
  });
})();
