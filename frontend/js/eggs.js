/**
 * FoodLedger Egg Management page logic.
 * Separate from Food Management. Uses existing backend /api endpoints.
 */
(function () {
  const api = window.FoodLedgerApi;

  let currentPeriodId = null; // null = new history
  let periodsCache = [];
  let pendingDeleteId = null;
  let pendingDeletePassword = null;

  function $(id) { return document.getElementById(id); }
  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  function showToast(message, type = "info") {
    const container = $("toastContainer");
    const el = document.createElement("div");
    el.className = `toast toast-${type}`;
    el.innerHTML = `
      <span class="toast-dot" aria-hidden="true"></span>
      <span class="toast-msg">${escapeHtml(message)}</span>
      <button class="toast-close" aria-label="Dismiss">&times;</button>
    `;
    el.querySelector(".toast-close").addEventListener("click", () => el.remove());
    container.appendChild(el);
    setTimeout(() => { el.classList.add("toast-out"); setTimeout(() => el.remove(), 250); }, 4200);
  }
  function setError(id, message) {
    const el = $(id);
    if (el) el.textContent = message || "";
    const map = { "err-eggStartingDate": "eggStartingDate", "err-eggTotalPrice": "eggTotalPrice", "err-eggTotalCount": "eggTotalCount" };
    const input = $(map[id]);
    if (input) input.classList.toggle("input-error", !!message);
  }
  function clearErrors() {
    ["err-eggStartingDate","err-eggTotalPrice","err-eggTotalCount","err-eggParticipants","err-eggGeneral"].forEach(id => setError(id, ""));
    document.querySelectorAll(".cell-error[data-egg-error]").forEach(el => { el.textContent = ""; });
    document.querySelectorAll(".egg-nickname.input-error").forEach(el => el.classList.remove("input-error"));
  }
  function setButtonLoading(btn, loading, label) {
    if (!btn) return;
    const span = btn.querySelector(".btn-label");
    if (loading) { btn.disabled = true; btn.dataset.orig = span ? span.textContent : btn.textContent; if (span) span.textContent = label; btn.classList.add("is-loading"); }
    else { btn.disabled = false; if (span && btn.dataset.orig) span.textContent = btn.dataset.orig; btn.classList.remove("is-loading"); }
  }
  function money(v) { const n = Number(v); return Number.isFinite(n) ? n.toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2}) : '0.00'; }
  function fmtDate(iso) {
    if (!iso) return '-';
    const d = new Date(iso + 'T00:00:00');
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-IN', { day:'2-digit', month:'short', year:'numeric' });
  }

  function getParticipants() {
    return Array.from(document.querySelectorAll('.egg-participant-row')).map(row => {
      const nickname = row.querySelector('.egg-nickname').value.trim();
      const eggs = Number(row.querySelector('.egg-count').value || 0);
      return { nickname, eggs_consumed: Number.isFinite(eggs) ? Math.max(0, Math.trunc(eggs)) : 0, row };
    });
  }

  function totalConsumed() {
    return getParticipants().reduce((s, p) => s + (Number(p.eggs_consumed) || 0), 0);
  }
  function getTotalEggs() {
    const raw = $("eggTotalCount").value;
    const n = Number(raw);
    if (!raw || !Number.isFinite(n) || n < 0) return 0;
    return Math.trunc(n);
  }

  function updateRemaining() {
    const total = getTotalEggs();
    const consumed = totalConsumed();
    const remaining = total - consumed;
    const valueEl = $("remainingEggsValue");
    valueEl.textContent = String(remaining);
    valueEl.classList.toggle("is-negative", remaining < 0);
    $("eggSummaryTotal").textContent = total > 0 ? String(total) : '-';
    $("eggSummaryConsumed").textContent = String(consumed);
    $("eggSummaryRemaining").textContent = total > 0 ? String(remaining) : '-';
    // disable plus buttons when no remaining
    document.querySelectorAll('.egg-participant-row').forEach(row => {
      const plus = row.querySelector('[data-egg-plus]');
      if (plus) plus.disabled = (total > 0 ? remaining <= 0 : false);
    });
    return remaining;
  }

  function setCount(row, next) {
    const total = getTotalEggs();
    const input = row.querySelector('.egg-count');
    const current = Math.max(0, Math.trunc(Number(input.value || 0)));
    const other = totalConsumed() - current;
    let val = Math.max(0, Math.trunc(Number(next)));
    if (total > 0) {
      const maxForRow = Math.max(0, total - other);
      if (val > maxForRow) {
        val = maxForRow;
        const err = row.querySelector('[data-egg-error]');
        if (err) err.textContent = `Only ${maxForRow} egg(s) available for this person.`;
      } else {
        const err = row.querySelector('[data-egg-error]');
        if (err) err.textContent = '';
      }
    }
    input.value = String(val);
    updateRemaining();
  }

  function renumber() {
    document.querySelectorAll('.egg-participant-row').forEach((row, i) => {
      const idx = row.querySelector('.row-index');
      if (idx) idx.textContent = String(i + 1);
    });
  }

  function bindRow(row) {
    row.querySelector('[data-egg-plus]').addEventListener('click', () => {
      const input = row.querySelector('.egg-count');
      setCount(row, Math.trunc(Number(input.value || 0)) + 1);
    });
    row.querySelector('[data-egg-minus]').addEventListener('click', () => {
      const input = row.querySelector('.egg-count');
      setCount(row, Math.trunc(Number(input.value || 0)) - 1);
    });
    row.querySelector('.egg-count').addEventListener('input', () => {
      const input = row.querySelector('.egg-count');
      setCount(row, input.value === '' ? 0 : Number(input.value));
    });
    row.querySelector('.egg-nickname').addEventListener('input', () => {
      row.querySelector('.egg-nickname').classList.remove('input-error');
      const err = row.querySelector('[data-name-error]');
      if (err) err.textContent = '';
    });
    row.querySelector('[data-remove-egg]').addEventListener('click', () => {
      const rows = document.querySelectorAll('.egg-participant-row');
      if (rows.length <= 1) {
        row.querySelector('.egg-nickname').value = '';
        row.querySelector('.egg-count').value = '0';
        row.querySelector('[data-name-error]').textContent = '';
        row.querySelector('[data-egg-error]').textContent = '';
        updateRemaining();
        return;
      }
      row.remove();
      renumber();
      updateRemaining();
    });
  }

  function createRow(data = {}) {
    const row = document.createElement('div');
    row.className = 'egg-participant-row';
    row.innerHTML = `
      <div class="egg-row-index"><span class="row-index">1</span></div>
      <div class="field egg-field-name">
        <label class="label">Nickname <span class="req">*</span></label>
        <input type="text" class="input egg-nickname" maxlength="60" placeholder="e.g. Suman" value="${escapeHtml(data.nickname || '')}" />
        <p class="field-error cell-error" data-name-error></p>
      </div>
      <div class="field egg-field-count">
        <label class="label">Eggs consumed</label>
        <div class="egg-counter">
          <button type="button" class="egg-counter-btn" data-egg-minus aria-label="Decrease eggs">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M5 12H19" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
          </button>
          <input type="number" min="0" step="1" class="input egg-count" value="${Number.isFinite(Number(data.eggs_consumed)) ? Math.trunc(Number(data.eggs_consumed)) : 0}" />
          <button type="button" class="egg-counter-btn" data-egg-plus aria-label="Increase eggs">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M12 5V19M5 12H19" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
          </button>
        </div>
        <p class="field-error cell-error" data-egg-error></p>
      </div>
      <div class="egg-row-actions">
        <label class="label egg-actions-label">Action</label>
        <button type="button" class="icon-btn icon-btn-danger" data-remove-egg aria-label="Remove participant">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M6 7L7 19C7.1 20.1 8 21 9.1 21H14.9C16 21 16.9 20.1 17 19L18 7M10 11V16M14 11V16M9 7V5C9 4.44772 9.44772 4 10 4H14C14.5523 4 15 4.44772 15 5V7M4 7H20" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
        </button>
      </div>
    `;
    bindRow(row);
    return row;
  }

  function renderParticipants(list) {
    const container = $("eggParticipantsList");
    container.innerHTML = '';
    const items = (list && list.length) ? list : [{ nickname: '', eggs_consumed: 0 }];
    items.forEach(item => container.appendChild(createRow(item)));
    renumber();
    updateRemaining();
  }

  function collectPayload(validateForSave) {
    clearErrors();
    const starting_date = $("eggStartingDate").value;
    const totalEggsRaw = $("eggTotalCount").value;
    const priceRaw = $("eggTotalPrice").value;
    const total_eggs = totalEggsRaw === '' ? NaN : Number(totalEggsRaw);
    const total_egg_price = priceRaw === '' ? NaN : Number(priceRaw);
    let ok = true;

    if (!starting_date) { setError('err-eggStartingDate', 'Starting date is required.'); ok = false; }
    if (!Number.isFinite(total_egg_price) || total_egg_price < 0) { setError('err-eggTotalPrice', 'Enter a valid total egg price (0 or more).'); ok = false; }
    if (!Number.isFinite(total_eggs) || !Number.isInteger(total_eggs) || total_eggs <= 0) { setError('err-eggTotalCount', 'Enter a valid total eggs purchased (whole number greater than 0).'); ok = false; }

    const participants = getParticipants();
    const seen = new Set();
    let consumed = 0;
    participants.forEach((p) => {
      const row = p.row;
      const nameErr = row.querySelector('[data-name-error]');
      const eggErr = row.querySelector('[data-egg-error]');
      nameErr.textContent = ''; eggErr.textContent = '';
      const hasAny = p.nickname || p.eggs_consumed > 0;
      if (!hasAny && participants.length === 1 && !validateForSave) {
        // allow empty single row before save? better require for save.
      }
      if (validateForSave && !p.nickname) {
        nameErr.textContent = 'Nickname is required.';
        row.querySelector('.egg-nickname').classList.add('input-error');
        ok = false;
      } else if (p.nickname) {
        const key = p.nickname.toLowerCase();
        if (seen.has(key)) { nameErr.textContent = 'Duplicate nickname.'; row.querySelector('.egg-nickname').classList.add('input-error'); ok = false; }
        seen.add(key);
      }
      if (!Number.isInteger(p.eggs_consumed) || p.eggs_consumed < 0) { eggErr.textContent = 'Eggs consumed must be 0 or more.'; ok = false; }
      if (Number.isInteger(total_eggs) && total_eggs > 0 && p.eggs_consumed > total_eggs) { eggErr.textContent = 'Cannot exceed total eggs purchased.'; ok = false; }
      consumed += p.eggs_consumed || 0;
    });

    if (validateForSave && participants.filter(p => p.nickname).length === 0) {
      setError('err-eggParticipants', 'Add at least one participant nickname.');
      ok = false;
    }
    if (Number.isInteger(total_eggs) && consumed > total_eggs) {
      setError('err-eggParticipants', `Total consumed eggs (${consumed}) cannot exceed total eggs purchased (${total_eggs}).`);
      ok = false;
    }

    return {
      ok,
      payload: {
        starting_date,
        total_egg_price: Number.isFinite(total_egg_price) ? total_egg_price.toFixed(2) : priceRaw,
        total_eggs: Number.isInteger(total_eggs) ? total_eggs : totalEggsRaw,
        participants: participants.filter(p => p.nickname || p.eggs_consumed > 0).map(p => ({ nickname: p.nickname, eggs_consumed: p.eggs_consumed }))
      }
    };
  }

  function setStatusBadge() {
    const badge = $("eggStatusBadge");
    if (currentPeriodId) badge.innerHTML = '<span class="badge badge-success">Editing saved egg history</span>';
    else badge.innerHTML = '<span class="badge badge-neutral">New egg history</span>';
  }

  function fillForm(period) {
    currentPeriodId = period.id;
    $("eggStartingDate").value = period.starting_date || '';
    $("eggTotalPrice").value = period.total_egg_price != null ? Number(period.total_egg_price).toFixed(2) : '';
    $("eggTotalCount").value = period.total_eggs != null ? String(period.total_eggs) : '';
    renderParticipants((period.participants || []).map(p => ({ nickname: p.nickname, eggs_consumed: p.eggs_consumed })));
    setStatusBadge();
    renderResults(period);
    updateRemaining();
  }

  function resetForm() {
    currentPeriodId = null;
    $("eggForm").reset();
    clearErrors();
    renderParticipants([{ nickname: '', eggs_consumed: 0 }]);
    $("eggResultsBody").innerHTML = '<tr><td colspan="3" class="table-empty">No calculation yet. Add participants and click Calculate.</td></tr>';
    $("eggPricePerEgg").textContent = '-';
    setStatusBadge();
    updateRemaining();
  }

  function renderResults(period) {
    const rows = (period.participants || []);
    $("eggPricePerEgg").textContent = period.price_per_egg != null ? `\u20B9${money(period.price_per_egg)}` : '-';
    $("eggSummaryTotal").textContent = period.total_eggs != null ? String(period.total_eggs) : '-';
    $("eggSummaryConsumed").textContent = period.consumed_eggs != null ? String(period.consumed_eggs) : String(rows.reduce((s,p)=>s+Number(p.eggs_consumed||0),0));
    $("eggSummaryRemaining").textContent = period.remaining_eggs != null ? String(period.remaining_eggs) : '-';
    if (!rows.length) {
      $("eggResultsBody").innerHTML = '<tr><td colspan="3" class="table-empty">No participants to show.</td></tr>';
      return;
    }
    $("eggResultsBody").innerHTML = rows.map(p => `
      <tr>
        <td data-label="Nickname"><div class="name-cell"><span class="name-avatar">${escapeHtml((p.nickname || '?').trim()[0].toUpperCase())}</span><span class="name-text">${escapeHtml(p.nickname)}</span></div></td>
        <td data-label="Eggs consumed">${Number(p.eggs_consumed || 0)}</td>
        <td data-label="Payable (\u20B9)">${p.payable_amount != null ? `\u20B9${money(p.payable_amount)}` : '<span class="muted">Not calculated</span>'}</td>
      </tr>
    `).join('');
  }

  async function handleSave(e) {
    e.preventDefault();
    const { ok, payload } = collectPayload(true);
    if (!ok) { showToast('Please fix the highlighted fields.', 'error'); return; }
    const btn = $("btnSaveEgg");
    setButtonLoading(btn, true, 'Saving...');
    try {
      const saved = currentPeriodId
        ? await api.updateEggPeriod(currentPeriodId, payload)
        : await api.createEggPeriod(payload);
      fillForm(saved);
      showToast('Egg history saved successfully.', 'success');
      loadEggHistory().catch(() => {});
    } catch (err) {
      console.error(err);
      setError('err-eggGeneral', err.message || 'Could not save egg history.');
      showToast(err.message || 'Could not save egg history.', 'error');
    } finally {
      setButtonLoading(btn, false);
    }
  }

  async function handleCalculate() {
    const { ok, payload } = collectPayload(true);
    if (!ok) { showToast('Please fix the highlighted fields before calculating.', 'error'); return; }
    const btn = $("btnCalculateEgg");
    setButtonLoading(btn, true, 'Calculating...');
    try {
      // Save first so backend calculates from stored DB values for this same history.
      const saved = currentPeriodId
        ? await api.updateEggPeriod(currentPeriodId, payload)
        : await api.createEggPeriod(payload);
      currentPeriodId = saved.id;
      const result = await api.calculateEggPeriod(saved.id);
      // normalize result shape for renderer
      const merged = {
        ...saved,
        ...result,
        participants: result.participants || saved.participants || [],
        price_per_egg: result.price_per_egg,
        consumed_eggs: result.consumed_eggs,
        remaining_eggs: result.remaining_eggs,
      };
      fillForm(merged);
      showToast('Calculation completed.', 'success');
      loadEggHistory().catch(() => {});
    } catch (err) {
      console.error(err);
      setError('err-eggGeneral', err.message || 'Could not calculate egg payable amounts.');
      showToast(err.message || 'Calculation failed.', 'error');
    } finally {
      setButtonLoading(btn, false);
    }
  }

  // ---------- History ----------
  function openEggHistoryModal() {
    $("eggHistoryModal").classList.add('is-open');
    $("eggHistoryModal").setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    loadEggHistory();
  }
  function closeEggHistoryModal() {
    $("eggHistoryModal").classList.remove('is-open');
    $("eggHistoryModal").setAttribute('aria-hidden', 'true');
    if (!$("eggDeleteModal").classList.contains('is-open')) document.body.classList.remove('modal-open');
  }
  function openDeleteModal(period) {
    pendingDeleteId = period.id;
    $("eggDeleteMessage").textContent = `This will permanently delete "${period.period_name || fmtDate(period.starting_date)}" and its participant records. Food Management data will not be affected.`;
    $("eggDeleteModal").classList.add('is-open');
    $("eggDeleteModal").setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
  }

  async function requestDeleteEgg(period) {
    const gate = window.FoodLedgerPasswordGate;
    if (gate && typeof gate.requestDeletePassword === 'function') {
      try {
        await gate.requestDeletePassword(async (password) => {
          pendingDeletePassword = password || null;
          openDeleteModal(period);
        });
        return;
      } catch (err) {
        console.error(err);
        showToast(err.message || 'Could not verify password.', 'error');
        return;
      }
    }
    pendingDeletePassword = null;
    openDeleteModal(period);
  }

  function closeDeleteModal() {
    pendingDeleteId = null;
    pendingDeletePassword = null;
    $("eggDeleteModal").classList.remove('is-open');
    $("eggDeleteModal").setAttribute('aria-hidden', 'true');
    if (!$("eggHistoryModal").classList.contains('is-open')) document.body.classList.remove('modal-open');
  }

  function renderEggHistory() {
    const list = $("eggHistoryList");
    const count = $("eggHistoryCount");
    count.textContent = `${periodsCache.length} saved ${periodsCache.length === 1 ? 'record' : 'records'}`;
    if (!periodsCache.length) {
      list.innerHTML = `<div class="history-empty"><div class="history-empty-icon" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M12 3.5C8.2 3.5 5.5 7.6 5.5 12.1C5.5 16.1 8.2 19.5 12 19.5C15.8 19.5 18.5 16.1 18.5 12.1C18.5 7.6 15.8 3.5 12 3.5Z" stroke="currentColor" stroke-width="1.6"/></svg></div><p class="history-empty-title">No egg history yet</p><p class="history-empty-text">Save an egg record and it will appear here.</p></div>`;
      return;
    }
    list.innerHTML = periodsCache.map(p => {
      const name = p.period_name || `Eggs ${fmtDate(p.starting_date)}`;
      return `
        <div class="history-item" data-egg-id="${p.id}">
          <button type="button" class="history-item-open" data-egg-open="${p.id}">
            <div class="history-item-main">
              <div class="history-item-top">
                <h3 class="history-item-name">${escapeHtml(name)}</h3>
                <span class="history-item-date">${escapeHtml(fmtDate(p.starting_date))}</span>
              </div>
              <p class="history-item-range"><span class="history-range-label">Starting date:</span> ${escapeHtml(fmtDate(p.starting_date))}</p>
              <p class="history-item-meta">
                <span>Total eggs: ${Number(p.total_eggs || 0)}</span>
                <span class="meta-dot">&bull;</span>
                <span>Consumed: ${Number(p.consumed_eggs || 0)}</span>
                <span class="meta-dot">&bull;</span>
                <span>Remaining: ${Number(p.remaining_eggs || 0)}</span>
              </p>
            </div>
          </button>
          <div class="history-item-actions">
            <button type="button" class="icon-btn history-action-btn" data-egg-rename-btn="${p.id}" aria-label="Rename history">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><path d="M4 20H20" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M15.5 4.5L19.5 8.5L8.5 19.5H4.5V15.5L15.5 4.5Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>
            </button>
            <button type="button" class="icon-btn icon-btn-danger history-action-btn" data-egg-delete-btn="${p.id}" aria-label="Delete history">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><path d="M5 7H19" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M9 7V5H15V7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M8 7L9 19H15L16 7" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>
            </button>
          </div>
          <div class="history-rename" id="egg-rename-${p.id}">
            <label class="label history-rename-label" for="egg-rename-input-${p.id}">History name</label>
            <div class="history-rename-row">
              <input class="input" id="egg-rename-input-${p.id}" type="text" maxlength="120" value="${escapeHtml(name)}" />
              <div class="history-rename-actions">
                <button type="button" class="btn btn-ghost btn-sm" data-egg-rename-cancel="${p.id}">Cancel</button>
                <button type="button" class="btn btn-primary btn-sm" data-egg-rename-save="${p.id}">Save</button>
              </div>
            </div>
            <p class="field-error" id="egg-rename-err-${p.id}" aria-live="polite"></p>
          </div>
        </div>`;
    }).join('');

    list.querySelectorAll('[data-egg-open]').forEach(btn => btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-egg-open'));
      try {
        const period = await api.getEggPeriod(id);
        fillForm(period);
        closeEggHistoryModal();
        showToast('Egg history loaded.', 'success');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (err) { console.error(err); showToast(err.message || 'Could not open egg history.', 'error'); }
    }));
    list.querySelectorAll('[data-egg-rename-btn]').forEach(btn => btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-egg-rename-btn');
      const box = $(`egg-rename-${id}`);
      const isOpen = box.classList.contains('is-open');
      list.querySelectorAll('.history-rename').forEach(el => el.classList.remove('is-open'));
      if (!isOpen) { box.classList.add('is-open'); const input = $(`egg-rename-input-${id}`); input && input.focus(); }
    }));
    list.querySelectorAll('[data-egg-rename-cancel]').forEach(btn => btn.addEventListener('click', () => {
      const box = $(`egg-rename-${btn.getAttribute('data-egg-rename-cancel')}`); if (box) box.classList.remove('is-open');
    }));
    list.querySelectorAll('[data-egg-rename-save]').forEach(btn => btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-egg-rename-save'));
      const input = $(`egg-rename-input-${id}`);
      const err = $(`egg-rename-err-${id}`);
      const name = (input.value || '').trim();
      if (!name) { err.textContent = 'History name cannot be empty.'; return; }
      err.textContent = '';
      btn.disabled = true;
      try {
        await api.renameEggPeriod(id, name);
        await loadEggHistory();
        if (currentPeriodId === id) setStatusBadge();
        showToast('History renamed.', 'success');
      } catch (e) { console.error(e); err.textContent = e.message || 'Could not rename history.'; showToast(e.message || 'Could not rename history.', 'error'); }
      finally { btn.disabled = false; }
    }));
    list.querySelectorAll('[data-egg-delete-btn]').forEach(btn => btn.addEventListener('click', () => {
      const id = Number(btn.getAttribute('data-egg-delete-btn'));
      const p = periodsCache.find(x => x.id === id);
      if (p) requestDeleteEgg(p);
    }));
  }

  async function loadEggHistory() {
    const list = $("eggHistoryList");
    const count = $("eggHistoryCount");
    count.textContent = 'Loading...';
    list.innerHTML = '<div class="table-empty">Loading histories...</div>';
    try {
      periodsCache = await api.listEggPeriods();
      renderEggHistory();
    } catch (err) {
      console.error(err);
      count.textContent = 'Could not load';
      list.innerHTML = `<div class="table-empty text-danger">Could not load egg history: ${escapeHtml(err.message || 'Unknown error')}</div>`;
    }
  }

  async function handleDelete() {
    if (!pendingDeleteId) return;
    const btn = $("btnConfirmEggDelete");
    btn.disabled = true; btn.textContent = 'Deleting...';
    try {
      await api.deleteEggPeriod(pendingDeleteId, pendingDeletePassword);
      if (currentPeriodId === pendingDeleteId) resetForm();
      closeDeleteModal();
      showToast('Egg history deleted.', 'success');
      await loadEggHistory();
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Could not delete egg history.', 'error');
    } finally {
      btn.disabled = false; btn.textContent = 'Delete';
    }
  }

  function bind() {
    $("eggForm").addEventListener('submit', handleSave);
    $("btnCalculateEgg").addEventListener('click', handleCalculate);
    $("btnAddEggParticipant").addEventListener('click', () => { $("eggParticipantsList").appendChild(createRow({})); renumber(); updateRemaining(); });
    $("btnResetEggForm").addEventListener('click', resetForm);
    ['eggStartingDate','eggTotalPrice','eggTotalCount'].forEach(id => $(id).addEventListener('input', () => { clearErrors(); updateRemaining(); }));

    $("btnOpenEggHistory").addEventListener('click', openEggHistoryModal);
    $("btnCloseEggHistory").addEventListener('click', closeEggHistoryModal);
    $("btnRefreshEggHistory").addEventListener('click', loadEggHistory);
    $("eggHistoryModal").addEventListener('click', (e) => { if (e.target === $("eggHistoryModal")) closeEggHistoryModal(); });

    $("btnCancelEggDelete").addEventListener('click', closeDeleteModal);
    $("btnConfirmEggDelete").addEventListener('click', handleDelete);
    $("eggDeleteModal").addEventListener('click', (e) => { if (e.target === $("eggDeleteModal")) closeDeleteModal(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if ($("eggDeleteModal").classList.contains('is-open')) closeDeleteModal();
        else if ($("eggHistoryModal").classList.contains('is-open')) closeEggHistoryModal();
      }
    });
  }

  function init() {
    bind();
    renderParticipants([{ nickname: '', eggs_consumed: 0 }]);
    setStatusBadge();
    updateRemaining();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
