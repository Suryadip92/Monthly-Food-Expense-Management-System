/**
 * Home page: set/change global history-delete password.
 */
(function () {
  const api = window.FoodLedgerApi;
  const gate = window.FoodLedgerPasswordGate;
  if (!api) return;

  const PASSWORD_RE = /^[A-Za-z0-9]{1,6}$/;
  let status = { configured: false, owner_name: null };

  function $(id) { return document.getElementById(id); }
  function setText(id, v) { const el=$(id); if (el) el.textContent=v; }
  function show(el, on) { if (!el) return; el.classList.toggle('hidden', !on); }
  function setErr(id, msg) { const el=$(id); if (el) el.textContent = msg || ''; const inputId = id.replace(/^err-/, ''); const inp = $(inputId); if (inp) inp.classList.toggle('input-error', !!msg); }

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

  function openModal() {
    const m = $('passwordSettingsModal'); if (!m) return;
    m.classList.add('is-open'); m.setAttribute('aria-hidden','false'); document.body.classList.add('modal-open');
  }
  function closeModal() {
    const m = $('passwordSettingsModal'); if (!m) return;
    m.classList.remove('is-open'); m.setAttribute('aria-hidden','true');
    clearErrors();
    if (!document.querySelector('.modal-overlay.is-open')) document.body.classList.remove('modal-open');
  }

  function clearErrors() {
    ['err-passwordPrev','err-passwordOwner','err-passwordNew','err-passwordConfirm'].forEach(id => setErr(id,''));
    setText('passwordSettingsGeneralError','');
    ['passwordPrevInput','passwordOwnerInput','passwordNewInput','passwordConfirmInput'].forEach(id => $(id)?.classList.remove('input-error'));
  }

  function setLoading(btn, loading, label) {
    if (!btn) return;
    const span = btn.querySelector('.btn-label');
    if (!btn.dataset.originalLabel && span) btn.dataset.originalLabel = span.textContent;
    btn.disabled = !!loading;
    btn.classList.toggle('is-loading', !!loading);
    if (span) span.textContent = loading ? label : (btn.dataset.originalLabel || 'Save Password');
  }

  function renderStatus() {
    const label = $('passwordSettingsBtnLabel');
    const note = $('passwordSettingsStatusText');
    if (status.configured) {
      if (label) label.textContent = 'Change Password';
      if (note) note.textContent = `Global password is active${status.owner_name ? ` (owner: ${status.owner_name})` : ''}. Only history deletion is protected.`;
    } else {
      if (label) label.textContent = 'Set Password';
      if (note) note.textContent = 'Protect history deletion with a global password.';
    }
    const btn = $('btnOpenPasswordSettings');
    if (btn) btn.title = status.configured
      ? `Global password is active${status.owner_name ? ` (owner: ${status.owner_name})` : ''}`
      : 'Set a global password to protect history deletion';
  }

  function fillFormForStatus() {
    clearErrors();
    const configured = !!status.configured;
    setText('passwordSettingsEyebrow', configured ? 'Change global password' : 'Global protection');
    setText('passwordSettingsTitle', configured ? 'Change Password' : 'Set Password');
    setText('passwordSettingsMessage', configured
      ? 'Enter the previous password to change the global delete-protection password. The new password will replace the old one.'
      : 'Set a global password to protect history deletion across Food Management, Egg Management, and Notes.');
    show($('passwordPrevWrap'), configured);
    setText('passwordOwnerLabel', configured ? 'New name ' : 'Your name ');
    // re-add required marker
    $('passwordOwnerLabel').innerHTML = (configured ? 'New name' : 'Your name') + ' <span class="req">*</span>';
    $('passwordNewLabel').innerHTML = (configured ? 'New password' : 'Password') + ' <span class="req">*</span>';
    $('passwordConfirmLabel').innerHTML = (configured ? 'Confirm new password' : 'Confirm password') + ' <span class="req">*</span>';
    const badge = $('passwordCurrentOwnerBadge');
    if (badge) {
      if (configured && status.owner_name) { badge.textContent = `Current password owner: ${status.owner_name}`; badge.classList.remove('hidden'); }
      else { badge.textContent = ''; badge.classList.add('hidden'); }
    }
    $('passwordPrevInput').value = '';
    $('passwordOwnerInput').value = configured ? (status.owner_name || '') : '';
    $('passwordNewInput').value = '';
    $('passwordConfirmInput').value = '';
  }

  function validate() {
    clearErrors();
    let ok = true;
    const configured = !!status.configured;
    const prev = ($('passwordPrevInput')?.value || '').trim();
    const owner = ($('passwordOwnerInput')?.value || '').trim();
    const pw = ($('passwordNewInput')?.value || '').trim();
    const confirm = ($('passwordConfirmInput')?.value || '').trim();

    if (configured) {
      if (!prev) { setErr('err-passwordPrev','Previous password is required.'); ok = false; }
      else if (!PASSWORD_RE.test(prev)) { setErr('err-passwordPrev','Previous password format is invalid.'); ok = false; }
    }
    if (!owner) { setErr('err-passwordOwner', configured ? 'New name is required.' : 'Name is required.'); ok = false; }
    if (!pw) { setErr('err-passwordNew', configured ? 'New password is required.' : 'Password is required.'); ok = false; }
    else if (!PASSWORD_RE.test(pw)) { setErr('err-passwordNew','Use only English letters and numbers (max 6). No spaces or special characters.'); ok = false; }
    if (!confirm) { setErr('err-passwordConfirm','Please confirm the password.'); ok = false; }
    else if (pw && confirm !== pw) { setErr('err-passwordConfirm','Passwords do not match.'); ok = false; }

    return { ok, prev, owner, pw, confirm, configured };
  }

  async function loadStatus(force=false) {
    try {
      if (gate?.refreshStatus) status = await gate.refreshStatus(force);
      else status = await api.getGlobalPasswordStatus();
      if (!status || typeof status !== 'object') status = { configured:false, owner_name:null };
      status = { configured: !!status.configured, owner_name: status.owner_name || null };
      gate?.setStatusCache?.(status);
      renderStatus();
      return status;
    } catch (e) {
      // non-blocking; keep button usable for retry
      console.error('password status load failed', e);
      renderStatus();
      return status;
    }
  }

  async function openSettings() {
    await loadStatus(true);
    fillFormForStatus();
    openModal();
    setTimeout(() => { const first = status.configured ? $('passwordPrevInput') : $('passwordOwnerInput'); first?.focus(); }, 30);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const v = validate();
    if (!v.ok) return;
    const btn = $('btnSavePasswordSettings');
    setLoading(btn, true, 'Saving...');
    try {
      if (!v.configured) {
        const res = await api.setupGlobalPassword({ owner_name: v.owner, password: v.pw, confirm_password: v.confirm });
        status = { configured: true, owner_name: res?.owner_name || v.owner };
        gate?.setStatusCache?.(status);
        renderStatus();
        closeModal();
        showToast('Global password set successfully.', 'success');
      } else {
        const res = await api.changeGlobalPassword({
          previous_password: v.prev,
          new_owner_name: v.owner,
          new_password: v.pw,
          confirm_new_password: v.confirm,
        });
        status = { configured: true, owner_name: res?.owner_name || v.owner };
        gate?.setStatusCache?.(status);
        renderStatus();
        closeModal();
        showToast('Password changed successfully.', 'success');
      }
    } catch (err) {
      const msg = err?.message || 'Could not save password.';
      // Special required message for wrong previous password
      if (v.configured && /incorrect/i.test(msg) && /previous/i.test(msg)) {
        const owner = status.owner_name || 'the owner';
        const pretty = `The previous password was set by ${owner}. Please enter the same password to change it.`;
        setErr('err-passwordPrev', pretty);
        setText('passwordSettingsGeneralError', pretty);
      } else {
        setText('passwordSettingsGeneralError', msg);
        // map common errors
        if (/confirm/i.test(msg)) setErr('err-passwordConfirm', msg);
        else if (/name/i.test(msg)) setErr('err-passwordOwner', msg);
        else if (/previous/i.test(msg)) setErr('err-passwordPrev', msg);
        else if (/password/i.test(msg)) setErr('err-passwordNew', msg);
      }
    } finally {
      setLoading(btn, false, 'Save Password');
    }
  }

  function bind() {
    const openBtn = $('btnOpenPasswordSettings');
    if (!openBtn) return;
    openBtn.addEventListener('click', openSettings);
    $('btnCancelPasswordSettings')?.addEventListener('click', closeModal);
    $('passwordSettingsModal')?.addEventListener('click', (e) => { if (e.target.id === 'passwordSettingsModal') closeModal(); });
    $('passwordSettingsForm')?.addEventListener('submit', handleSubmit);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('passwordSettingsModal')?.classList.contains('is-open')) closeModal(); });
    // Prefetch status quietly
    loadStatus(false);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();
