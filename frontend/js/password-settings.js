/**
 * Home page: set/change global password + view password modal.
 * Uses existing FoodLedger API/service patterns.
 */
(function () {
  function getApi() { return window.FoodLedgerApi; }
  function getGate() { return window.FoodLedgerPasswordGate; }

  const PASSWORD_RE = /^[A-Za-z0-9]{1,6}$/;
  let status = { configured: false, owner_name: null, available: false };

  function $(id) { return document.getElementById(id); }
  function setText(id, v) { const el=$(id); if (el) el.textContent=v || ''; }
  function show(el, on) { if (!el) return; el.classList.toggle('hidden', !on); }
  function setErr(id, msg) {
    const el=$(id); if (el) el.textContent = msg || '';
    // map err-passwordPrev -> passwordPrevInput, err-passwordOwner -> passwordOwnerInput etc.
    const map = {
      'err-passwordPrev': 'passwordPrevInput',
      'err-passwordOwner': 'passwordOwnerInput',
      'err-passwordNew': 'passwordNewInput',
      'err-passwordConfirm': 'passwordConfirmInput',
      'err-passwordViewName': 'passwordViewNameInput'
    };
    const input = $(map[id] || id.replace(/^err-/, ''));
    if (input) input.classList.toggle('input-error', !!msg);
  }
  function clearErrs(ids) { ids.forEach(id => setErr(id, '')); }

  function showToast(message, type = "info") {
    const container = $("toastContainer");
    if (!container) return;
    const el = document.createElement("div");
    el.className = `toast toast-${type}`;
    el.innerHTML = `
      <span class="toast-dot" aria-hidden="true"></span>
      <span class="toast-msg">${String(message ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</span>
      <button class="toast-close" aria-label="Dismiss">&times;</button>
    `;
    el.querySelector(".toast-close").addEventListener("click", () => el.remove());
    container.appendChild(el);
    setTimeout(() => { el.classList.add("toast-out"); setTimeout(() => el.remove(), 250); }, 4200);
  }

  function anyModalOpen() { return !!document.querySelector('.modal-overlay.is-open'); }
  function openModalEl(m) { if (!m) return; m.classList.add('is-open'); m.setAttribute('aria-hidden','false'); document.body.classList.add('modal-open'); }
  function closeModalEl(m) { if (!m) return; m.classList.remove('is-open'); m.setAttribute('aria-hidden','true'); if (!anyModalOpen()) document.body.classList.remove('modal-open'); }

  function setLoading(btn, loading, label) {
    if (!btn) return;
    const span = btn.querySelector('.btn-label');
    if (!btn.dataset.originalLabel && span) btn.dataset.originalLabel = span.textContent;
    btn.disabled = !!loading;
    btn.classList.toggle('is-loading', !!loading);
    if (span) span.textContent = loading ? label : (btn.dataset.originalLabel || 'Save Password');
  }

  // ---------- Eye toggles ----------
  const EYE_OPEN = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M2 12s3.5-5 10-5 10 5 10 5-3.5 5-10 5-10-5-10-5Z" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="12" r="2.7" stroke="currentColor" stroke-width="1.7"/></svg>';
  const EYE_OFF = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 3l18 18" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M10.58 6.15A11.5 11.5 0 0 1 12 6c6.5 0 10 6 10 6a15.66 15.66 0 0 1-3.87 4.13M9.13 9.13A3 3 0 0 0 12 15a2.94 2.94 0 0 0 2.12-.88M6.61 6.61A15.42 15.42 0 0 0 2 12s3.5 6 10 6a11.63 11.63 0 0 0 5.39-1.39" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';

  function syncEyeButton(btn, input) {
    if (!btn || !input) return;
    const showing = input.type === 'text';
    btn.innerHTML = showing ? EYE_OFF : EYE_OPEN;
    btn.setAttribute('aria-label', showing ? 'Hide password' : 'Show password');
    btn.setAttribute('aria-pressed', showing ? 'true' : 'false');
    btn.title = showing ? 'Hide password' : 'Show password';
  }

  function bindEyeToggles(root=document) {
    root.querySelectorAll('[data-toggle-password]').forEach(btn => {
      if (btn.dataset.eyeBound === '1') return;
      btn.dataset.eyeBound = '1';
      const input = $(btn.getAttribute('data-toggle-password'));
      if (!input) return;
      syncEyeButton(btn, input);
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        input.type = input.type === 'password' ? 'text' : 'password';
        syncEyeButton(btn, input);
        // keep focus for usability
        try { input.focus({ preventScroll: true }); const len = input.value.length; input.setSelectionRange(len, len); } catch(_) {}
      });
    });
  }

  function resetPasswordVisibility(scopeEl) {
    (scopeEl || document).querySelectorAll('[data-toggle-password]').forEach(btn => {
      const input = $(btn.getAttribute('data-toggle-password'));
      if (input) input.type = 'password';
      syncEyeButton(btn, input);
    });
  }

  // ---------- Status ----------
  function renderStatus() {
    const label = $('passwordSettingsBtnLabel');
    if (label) label.textContent = !status.available
      ? 'Password unavailable'
      : (status.configured ? 'Change Password' : 'Set Password');
    const btn = $('btnOpenPasswordSettings');
    if (btn) btn.title = !status.available
      ? 'Could not check the global password status. Click to retry.'
      : (status.configured
        ? `Global password is active${status.owner_name ? ` (owner: ${status.owner_name})` : ''}. Click to change it.`
        : 'Set a global password to protect history deletion');
  }

  async function loadStatus(force=false) {
    const api = getApi();
    if (!api) {
      status.available = false;
      renderStatus();
      return status;
    }
    try {
      const gate = getGate();
      const next = (gate?.refreshStatus) ? await gate.refreshStatus(force) : await api.getGlobalPasswordStatus();
      status = { configured: !!next?.configured, owner_name: next?.owner_name || null, available: true };
      gate?.setStatusCache?.(status);
      renderStatus();
      return status;
    } catch (e) {
      console.error('password status load failed', e);
      status.available = false;
      renderStatus();
      return status;
    }
  }

  // ---------- Set/Change modal ----------
  function clearSetupErrors() {
    clearErrs(['err-passwordPrev','err-passwordOwner','err-passwordNew','err-passwordConfirm']);
    setText('passwordSettingsGeneralError','');
    ['passwordPrevInput','passwordOwnerInput','passwordNewInput','passwordConfirmInput'].forEach(id => $(id)?.classList.remove('input-error'));
  }

  function fillFormForStatus() {
    clearSetupErrors();
    const configured = !!status.configured;
    setText('passwordSettingsEyebrow', configured ? 'Change global password' : 'Global protection');
    setText('passwordSettingsTitle', configured ? 'Change Password' : 'Set Password');
    const owner = status.owner_name || 'Someone';
    setText('passwordSettingsMessage', configured
      ? `${owner} has already set a password. Please enter the previous password, then enter a new password.`
      : 'Set a global password to protect history deletion across Food Management, Egg Management, and Notes.');
    show($('passwordPrevWrap'), configured);
    const ownerLabel = $('passwordOwnerLabel');
    const newLabel = $('passwordNewLabel');
    const confirmLabel = $('passwordConfirmLabel');
    if (ownerLabel) ownerLabel.innerHTML = (configured ? 'New name' : 'Your name') + ' <span class="req">*</span>';
    if (newLabel) newLabel.innerHTML = (configured ? 'New password' : 'Password') + ' <span class="req">*</span>';
    if (confirmLabel) confirmLabel.innerHTML = (configured ? 'Confirm new password' : 'Confirm password') + ' <span class="req">*</span>';
    const badge = $('passwordCurrentOwnerBadge');
    if (badge) {
      if (configured && status.owner_name) { badge.textContent = `Current password owner: ${status.owner_name}`; badge.classList.remove('hidden'); }
      else { badge.textContent = ''; badge.classList.add('hidden'); }
    }
    if ($('passwordPrevInput')) $('passwordPrevInput').value = '';
    if ($('passwordOwnerInput')) $('passwordOwnerInput').value = '';
    if ($('passwordNewInput')) $('passwordNewInput').value = '';
    if ($('passwordConfirmInput')) $('passwordConfirmInput').value = '';
    resetPasswordVisibility($('passwordSettingsModal'));
  }

  function openSettingsModal() { openModalEl($('passwordSettingsModal')); }
  function closeSettingsModal() { clearSetupErrors(); resetPasswordVisibility($('passwordSettingsModal')); closeModalEl($('passwordSettingsModal')); }

  async function openSettings() {
    const currentStatus = await loadStatus(true);
    if (!currentStatus.available) {
      showToast('Could not check the global password status. Please retry when the server is available.', 'error');
      return;
    }
    fillFormForStatus();
    openSettingsModal();
    setTimeout(() => { const first = status.configured ? $('passwordPrevInput') : $('passwordOwnerInput'); first?.focus(); }, 30);
  }

  function validateSetup() {
    clearSetupErrors();
    let ok = true;
    const configured = !!status.configured;
    const prev = $('passwordPrevInput')?.value || '';
    const owner = ($('passwordOwnerInput')?.value || '').trim();
    const pw = $('passwordNewInput')?.value || '';
    const confirm = $('passwordConfirmInput')?.value || '';

    if (configured) {
      if (!prev) { setErr('err-passwordPrev','Previous password is required.'); ok = false; }
      else if (!PASSWORD_RE.test(prev)) { setErr('err-passwordPrev','Use only English letters and numbers (max 6).'); ok = false; }
    }
    if (!owner) { setErr('err-passwordOwner', configured ? 'New name is required.' : 'Name is required.'); ok = false; }
    if (!pw) { setErr('err-passwordNew', configured ? 'New password is required.' : 'Password is required.'); ok = false; }
    else if (!PASSWORD_RE.test(pw)) { setErr('err-passwordNew','Use only English letters and numbers (max 6). No spaces or special characters.'); ok = false; }
    if (!confirm) { setErr('err-passwordConfirm','Please confirm the password.'); ok = false; }
    else if (pw && confirm !== pw) { setErr('err-passwordConfirm','Passwords do not match.'); ok = false; }

    return { ok, prev, owner, pw, confirm, configured };
  }

  function showSetupError(msg, configured) {
    const message = String(msg || 'Could not save password.');
    clearErrs(['err-passwordPrev','err-passwordOwner','err-passwordNew','err-passwordConfirm']);
    setText('passwordSettingsGeneralError','');

    // Show the required owner-specific message for wrong previous password.
    if (configured && /incorrect/i.test(message) && /previous/i.test(message)) {
      const owner = status.owner_name || 'the owner';
      const pretty = `The previous password was set by ${owner}. Please enter the same password to change it.`;
      setErr('err-passwordPrev', pretty);
      // show once (field only) to avoid duplicate messages
      return;
    }

    // Map to a single most relevant field when possible; otherwise general.
    if (/confirm/i.test(message) && /match/i.test(message)) { setErr('err-passwordConfirm', message); return; }
    if (/name/i.test(message)) { setErr('err-passwordOwner', message); return; }
    if (/previous/i.test(message)) { setErr('err-passwordPrev', message); return; }
    // Avoid duplicating the same message in both general and "new password" for unknown errors containing "password".
    setText('passwordSettingsGeneralError', message);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const api = getApi();
    if (!api) { setText('passwordSettingsGeneralError', 'Password service is unavailable. Please refresh the page.'); return; }
    const v = validateSetup();
    if (!v.ok) return;
    const btn = $('btnSavePasswordSettings');
    setLoading(btn, true, 'Saving...');
    try {
      if (!v.configured) {
        if (typeof api.setupGlobalPassword !== 'function') throw new Error('Password setup service is unavailable. Please refresh the page.');
        const res = await api.setupGlobalPassword({ owner_name: v.owner, password: v.pw, confirm_password: v.confirm });
        status = { configured: true, owner_name: res?.owner_name || v.owner, available: true };
        getGate()?.setStatusCache?.(status);
        renderStatus();
        closeSettingsModal();
        showToast('Global password set successfully.', 'success');
      } else {
        if (typeof api.changeGlobalPassword !== 'function') throw new Error('Password change service is unavailable. Please refresh the page.');
        const res = await api.changeGlobalPassword({
          previous_password: v.prev,
          new_owner_name: v.owner,
          new_password: v.pw,
          confirm_new_password: v.confirm,
        });
        status = { configured: true, owner_name: res?.owner_name || v.owner, available: true };
        getGate()?.setStatusCache?.(status);
        renderStatus();
        closeSettingsModal();
        showToast('Password changed successfully.', 'success');
      }
    } catch (err) {
      console.error('Password save failed:', err);
      showSetupError(err?.message || 'Could not save password.', v.configured);
    } finally {
      setLoading(btn, false, 'Save Password');
    }
  }

  // ---------- View Password modal ----------
  function clearViewErrors() {
    clearErrs(['err-passwordViewName']);
    setText('passwordViewGeneralError','');
    $('passwordViewNameInput')?.classList.remove('input-error');
  }

  function resetViewModal() {
    clearViewErrors();
    if ($('passwordViewNameInput')) $('passwordViewNameInput').value = '';
    show($('passwordRevealBox'), false);
    const reveal = $('passwordRevealValue');
    if (reveal) { reveal.value = ''; reveal.type = 'password'; }
    const toggle = $('btnToggleRevealPassword'); if (toggle) toggle.textContent = 'Show';
    setText('passwordViewMessage', 'Enter the exact owner name to view the saved global password.');
    resetPasswordVisibility($('passwordViewModal'));
  }

  function openViewModal() { resetViewModal(); openModalEl($('passwordViewModal')); setTimeout(()=> $('passwordViewNameInput')?.focus(), 30); }
  function closeViewModal() { resetViewModal(); closeModalEl($('passwordViewModal')); }

  async function handleViewSubmit() {
    const api = getApi();
    if (!api || typeof api.viewGlobalPassword !== 'function') { setText('passwordViewGeneralError','Password service is unavailable. Please refresh the page.'); return; }
    clearViewErrors();
    const ownerName = $('passwordViewNameInput')?.value || '';
    if (!ownerName.trim()) { setErr('err-passwordViewName', 'Name is required.'); return; }

    const btn = $('btnSubmitPasswordView');
    setLoading(btn, true, 'Checking...');
    try {
      const res = await api.viewGlobalPassword({ owner_name: ownerName });
      if (!res || typeof res.password !== 'string') throw new Error('Could not retrieve password.');
      const reveal = $('passwordRevealValue');
      if (reveal) { reveal.value = res.password; reveal.type = 'password'; }
      const toggle = $('btnToggleRevealPassword'); if (toggle) toggle.textContent = 'Show';
      show($('passwordRevealBox'), true);
      setText('passwordViewMessage', `Password found for ${res.owner_name || ownerName}.`);
      setText('passwordRevealHint', 'Password is case-sensitive.');
    } catch (err) {
      console.error('View password failed:', err);
      const msg = String(err?.message || 'Could not view password.');
      if (/name does not match/i.test(msg)) { setErr('err-passwordViewName', 'The name does not match the saved owner name (case-sensitive).'); return; }
      if (/no global password/i.test(msg) || /not been configured/i.test(msg)) { setText('passwordViewGeneralError', 'No global password has been configured yet.'); return; }
      setText('passwordViewGeneralError', msg);
    } finally {
      setLoading(btn, false, 'View Password');
    }
  }

  function bindViewModal() {
    const modal = $('passwordViewModal');
    if (!modal) return;
    $('btnOpenViewPassword')?.addEventListener('click', openViewModal);
    $('btnCancelPasswordView')?.addEventListener('click', closeViewModal);
    $('btnSubmitPasswordView')?.addEventListener('click', handleViewSubmit);
    modal.addEventListener('click', (e) => { if (e.target === modal) closeViewModal(); });
    $('passwordViewNameInput')?.addEventListener('input', () => { setErr('err-passwordViewName',''); setText('passwordViewGeneralError',''); });
    $('passwordViewNameInput')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); handleViewSubmit(); } });

    $('btnToggleRevealPassword')?.addEventListener('click', () => {
      const input = $('passwordRevealValue'); const btn = $('btnToggleRevealPassword');
      if (!input || !btn) return;
      const showNow = input.type === 'password';
      input.type = showNow ? 'text' : 'password';
      btn.textContent = showNow ? 'Hide' : 'Show';
    });
    $('btnCopyRevealPassword')?.addEventListener('click', async () => {
      const val = $('passwordRevealValue')?.value || '';
      if (!val) return;
      try {
        await navigator.clipboard.writeText(val);
        showToast('Password copied.', 'success');
      } catch (clipboardError) {
        const input = $('passwordRevealValue');
        let copied = false;
        try {
          if (input) {
            input.type = 'text';
            input.focus();
            input.select();
            copied = document.execCommand('copy');
          }
        } catch (fallbackError) {
          console.error('Password copy fallback failed:', fallbackError);
        } finally {
          if (input) input.type = 'password';
          const toggle = $('btnToggleRevealPassword');
          if (toggle) toggle.textContent = 'Show';
        }
        if (copied) {
          showToast('Password copied.', 'success');
        } else {
          console.error('Password copy failed:', clipboardError);
          showToast('Could not copy the password. Please select and copy it manually.', 'error');
        }
      }
    });
  }

  function bind() {
    bindEyeToggles(document);
    const openBtn = $('btnOpenPasswordSettings');
    if (openBtn) {
      openBtn.addEventListener('click', openSettings);
      $('btnCancelPasswordSettings')?.addEventListener('click', closeSettingsModal);
      $('passwordSettingsModal')?.addEventListener('click', (e) => { if (e.target.id === 'passwordSettingsModal') closeSettingsModal(); });
      $('passwordSettingsForm')?.addEventListener('submit', handleSubmit);
    }
    bindViewModal();
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if ($('passwordViewModal')?.classList.contains('is-open')) { closeViewModal(); return; }
      if ($('passwordSettingsModal')?.classList.contains('is-open')) { closeSettingsModal(); return; }
    });

    // Prefetch status quietly
    loadStatus(false);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();
