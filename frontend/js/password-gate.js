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
    openModal();
    setTimeout(() => { try { getInput()?.focus(); } catch(_){} }, 30);
  }

  function validateInput() {
    const inp = getInput();
    const err = getError();
    const val = (inp?.value || '').trim();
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

  function bind() {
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
