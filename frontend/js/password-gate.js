/**
 * Global password gate for history deletions (shared).
 * - No password configured: allow delete flow unchanged.
 * - Password configured: verify password first, then run onVerified() which should open existing confirmation.
 */
(function () {
  const api = window.FoodLedgerApi;
  if (!api) return;

  const PASSWORD_RE = /^[A-Za-z0-9]{1,6}$/;
  let statusCache = null; // {configured, owner_name}
  let statusPromise = null;
  let pendingOnVerified = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }

  function getModal() { return $('passwordVerifyModal'); }
  function getInput() { return $('passwordVerifyInput'); }
  function getError() { return $('passwordVerifyError'); }
  function getMsg() { return $('passwordVerifyMessage'); }

  function openModal() {
    const m = getModal(); if (!m) return;
    m.classList.add('is-open');
    m.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
  }
  function closeModal() {
    const m = getModal(); if (!m) return;
    m.classList.remove('is-open');
    m.setAttribute('aria-hidden', 'true');
    const err = getError(); if (err) err.textContent = '';
    const inp = getInput(); if (inp) { inp.value=''; inp.classList.remove('input-error'); }
    resetEyeToggles(m);
    pendingOnVerified = null;
    if (!document.querySelector('.modal-overlay.is-open')) document.body.classList.remove('modal-open');
  }

  function setLoading(btn, loading, label) {
    if (!btn) return;
    const span = btn.querySelector('.btn-label');
    if (!btn.dataset.originalLabel && span) btn.dataset.originalLabel = span.textContent;
    btn.disabled = !!loading;
    btn.classList.toggle('is-loading', !!loading);
    if (span) span.textContent = loading ? label : (btn.dataset.originalLabel || 'Continue');
  }

  async function refreshStatus(force=false) {
    if (!force && statusCache) return statusCache;
    if (!force && statusPromise) return statusPromise;
    statusPromise = api.getGlobalPasswordStatus()
      .then((s) => { statusCache = { configured: !!s.configured, owner_name: s.owner_name || null }; return statusCache; })
      .finally(() => { statusPromise = null; });
    return statusPromise;
  }

  function setStatusCache(next) {
    statusCache = { configured: !!next?.configured, owner_name: next?.owner_name || null };
    return statusCache;
  }

  async function requestDeletePassword(onVerified, opts={}) {
    const status = await refreshStatus(!!opts.forceRefresh);
    if (!status.configured) {
      await onVerified(null); // no password needed
      return;
    }
    const msg = getMsg();
    if (msg) msg.textContent = opts.message || 'Enter the global password to continue with deletion.';
    const err = getError(); if (err) err.textContent='';
    const inp = getInput(); if (inp) { inp.value=''; inp.classList.remove('input-error'); }
    pendingOnVerified = onVerified;
    resetEyeToggles(getModal());
    openModal();
    setTimeout(() => { try { getInput()?.focus(); } catch(_){} }, 30);
  }

  function validateInput() {
    const inp = getInput();
    const err = getError();
    const val = inp?.value || '';
    if (!val) { if (err) err.textContent='Password is required.'; inp?.classList.add('input-error'); return null; }
    if (!PASSWORD_RE.test(val)) { if (err) err.textContent='Password must use only English letters and numbers (max 6).'; inp?.classList.add('input-error'); return null; }
    if (err) err.textContent='';
    inp?.classList.remove('input-error');
    return val;
  }

  async function handleVerify() {
    const pw = validateInput();
    if (!pw) return;
    const btn = $('btnConfirmPasswordVerify');
    setLoading(btn, true, 'Checking...');
    try {
      await api.verifyGlobalPassword(pw);
      const fn = pendingOnVerified;
      closeModal();
      if (typeof fn === 'function') await fn(pw);
    } catch (e) {
      const err = getError();
      if (err) err.textContent = e?.message || 'Incorrect password.';
      getInput()?.classList.add('input-error');
      // do NOT open delete confirmation on failure
    } finally {
      setLoading(btn, false, 'Continue');
    }
  }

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
      const input = document.getElementById(btn.getAttribute('data-toggle-password'));
      if (!input) return;
      syncEyeButton(btn, input);
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        input.type = input.type === 'password' ? 'text' : 'password';
        syncEyeButton(btn, input);
        try { input.focus({ preventScroll: true }); const len = input.value.length; input.setSelectionRange(len, len); } catch(_) {}
      });
    });
  }
  function resetEyeToggles(scope) {
    (scope || document).querySelectorAll('[data-toggle-password]').forEach(btn => {
      const input = document.getElementById(btn.getAttribute('data-toggle-password'));
      if (input) input.type = 'password';
      syncEyeButton(btn, input);
    });
  }

  function bind() {
    bindEyeToggles(document);
    const modal = getModal();
    if (!modal) return;
    $('btnCancelPasswordVerify')?.addEventListener('click', closeModal);
    $('btnConfirmPasswordVerify')?.addEventListener('click', handleVerify);
    modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
    getInput()?.addEventListener('input', () => { const err=getError(); if(err) err.textContent=''; getInput()?.classList.remove('input-error'); });
    getInput()?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); handleVerify(); } });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal.classList.contains('is-open')) {
        // let other handlers run? we should close this top modal
        e.stopPropagation();
        closeModal();
      }
    }, true);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();

  window.FoodLedgerPasswordGate = {
    refreshStatus,
    setStatusCache,
    requestDeletePassword,
    _validateFormat: (v) => PASSWORD_RE.test((v||'').trim()),
  };
})();
