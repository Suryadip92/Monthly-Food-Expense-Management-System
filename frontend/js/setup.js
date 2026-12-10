/**
 * FoodLedger setup page logic.
 * Handles: date lookup, existing-period join flow, and new-period creation.
 */
(function () {
  const api = window.FoodLedgerApi;

  // ---------- State ----------
  let currentPeriod = null; // loaded existing period
  let lookupDates = { start: "", end: "" };

  // ---------- Elements ----------
  const lookupForm = document.getElementById("lookupForm");
  const startDateEl = document.getElementById("startDate");
  const endDateEl = document.getElementById("endDate");
  const totalDaysDisplay = document.getElementById("totalDaysDisplay");
  const periodStatusText = document.getElementById("periodStatusText");
  const periodStatusBadge = document.getElementById("periodStatusBadge");

  const joinPanel = document.getElementById("joinPanel");
  const joinForm = document.getElementById("joinForm");
  const joinNicknameEl = document.getElementById("joinNickname");
  const joinPersonPreview = document.getElementById("joinPersonPreview");
  const existingSummary = document.getElementById("existingSummary");

  const setupPanel = document.getElementById("setupPanel");
  const setupForm = document.getElementById("setupForm");
  const participantsBody = document.getElementById("participantsBody");
  const participantsHead = document.getElementById("participantsHead");
  const kakuExpenseEl = document.getElementById("kakuExpense");
  const setupSummaryPill = document.getElementById("setupSummaryPill");
  const participantsSubtitle = document.getElementById("participantsSubtitle");

  // ---------- Utilities ----------
  function $(id) { return document.getElementById(id); }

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

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function setError(id, message) {
    const el = $(id);
    if (el) el.textContent = message || "";
    // also mark the associated input if present
    const inputId = id.replace(/^err-/, "");
    const input = $(inputId);
    if (input) {
      if (message) input.classList.add("input-error");
      else input.classList.remove("input-error");
    }
  }

  function clearErrors(ids) {
    ids.forEach((id) => setError(id, ""));
  }

  function parseMoney(value) {
    if (value === "" || value === null || value === undefined) return null;
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    return Math.round(n * 100) / 100;
  }

  function formatMoney(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return "0.00";
    return num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function formatDateDisplay(iso) {
    if (!iso) return "—";
    const d = new Date(iso + "T00:00:00");
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  }

  function calcTotalDays(start, end) {
    if (!start || !end) return null;
    const s = new Date(start + "T00:00:00");
    const e = new Date(end + "T00:00:00");
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return null;
    const diff = Math.round((e - s) / (1000 * 60 * 60 * 24)) + 1;
    return diff;
  }

  function getSelectedMode() {
    const checked = document.querySelector('input[name="attendanceMode"]:checked');
    return checked ? checked.value : "absent";
  }

  function setButtonLoading(btn, loading, loadingText) {
    if (!btn) return;
    const label = btn.querySelector(".btn-label");
    if (loading) {
      btn.disabled = true;
      btn.dataset.originalText = label ? label.textContent : btn.textContent;
      if (label) label.textContent = loadingText || "Please wait...";
      else btn.textContent = loadingText || "Please wait...";
      btn.classList.add("is-loading");
    } else {
      btn.disabled = false;
      const original = btn.dataset.originalText;
      if (label && original) label.textContent = original;
      else if (original) btn.textContent = original;
      btn.classList.remove("is-loading");
    }
  }

  function scrollToEl(el) {
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ---------- Date / lookup logic ----------
  function updateTotalDaysUI() {
    const start = startDateEl.value;
    const end = endDateEl.value;
    const days = calcTotalDays(start, end);
    if (days === null) {
      totalDaysDisplay.textContent = "—";
      return null;
    }
    if (days < 1) {
      totalDaysDisplay.textContent = "Invalid range";
      totalDaysDisplay.classList.add("text-danger");
      return days;
    }
    totalDaysDisplay.textContent = `${days} day${days === 1 ? "" : "s"}`;
    totalDaysDisplay.classList.remove("text-danger");
    return days;
  }

  function validateDates() {
    let ok = true;
    clearErrors(["err-startDate", "err-endDate"]);
    const start = startDateEl.value;
    const end = endDateEl.value;

    if (!start) { setError("err-startDate", "Starting date is required."); ok = false; }
    if (!end) { setError("err-endDate", "Ending date is required."); ok = false; }
    if (start && end) {
      const days = calcTotalDays(start, end);
      if (days !== null && days < 1) {
        setError("err-endDate", "Ending date cannot be earlier than starting date.");
        ok = false;
      }
    }
    return ok;
  }

  function setPeriodStatus(text, kind) {
    periodStatusText.textContent = text;
    periodStatusText.className = `badge badge-${kind}`;
  }

  async function handleLookup(e) {
    e.preventDefault();
    hideJoinPanel();
    hideSetupPanel();

    if (!validateDates()) return;

    const start = startDateEl.value;
    const end = endDateEl.value;
    lookupDates = { start, end };

    const btn = $("btnCheckPeriod");
    setButtonLoading(btn, true, "Checking...");

    try {
      const result = await api.lookupPeriod(start, end);
      if (result.exists && result.period) {
        currentPeriod = result.period;
        setPeriodStatus("Existing period found", "success");
        showJoinPanel(result.period);
        showToast("Existing period found. Select your nickname to continue.", "success");
      } else {
        currentPeriod = null;
        setPeriodStatus("New period", "amber");
        showSetupPanel();
        showToast("No existing period found for these dates. You can set it up now.", "info");
      }
    } catch (err) {
      console.error(err);
      setPeriodStatus("Check failed", "danger");
      showToast(err.message || "Could not check the period. Please try again.", "error");
    } finally {
      setButtonLoading(btn, false);
    }
  }

  // ---------- Join panel ----------
  function hideJoinPanel() {
    joinPanel.classList.add("hidden");
    joinNicknameEl.innerHTML = '<option value="">Select your nickname</option>';
    joinPersonPreview.innerHTML = '<span class="muted">Select a nickname to see your details</span>';
    setError("err-joinNickname", "");
    setError("err-joinGeneral", "");
  }

  function showJoinPanel(period) {
    // summary
    const days = period.total_days;
    existingSummary.innerHTML = `
      <div class="summary-pills">
        <div class="summary-pill">
          <span class="summary-pill-label">Date range</span>
          <span class="summary-pill-value">${escapeHtml(formatDateDisplay(period.start_date))} → ${escapeHtml(formatDateDisplay(period.end_date))}</span>
        </div>
        <div class="summary-pill">
          <span class="summary-pill-label">Total days</span>
          <span class="summary-pill-value">${days} day${days === 1 ? "" : "s"}</span>
        </div>
        <div class="summary-pill">
          <span class="summary-pill-label">Participants</span>
          <span class="summary-pill-value">${period.participants.length}</span>
        </div>
        <div class="summary-pill">
          <span class="summary-pill-label">Kaku's total expense</span>
          <span class="summary-pill-value">₹${formatMoney(period.kaku_total_expense)}</span>
        </div>
      </div>
    `;

    // nickname options
    joinNicknameEl.innerHTML = '<option value="">Select your nickname</option>';
    const sorted = [...period.participants].sort((a, b) => a.nickname.localeCompare(b.nickname));
    for (const p of sorted) {
      const opt = document.createElement("option");
      opt.value = p.nickname;
      opt.textContent = p.nickname;
      joinNicknameEl.appendChild(opt);
    }

    joinPanel.classList.remove("hidden");
    setupPanel.classList.add("hidden");
    scrollToEl(joinPanel);
  }

  function handleJoinNicknameChange() {
    setError("err-joinNickname", "");
    const nick = joinNicknameEl.value;
    if (!currentPeriod || !nick) {
      joinPersonPreview.innerHTML = '<span class="muted">Select a nickname to see your details</span>';
      return;
    }
    const p = currentPeriod.participants.find((x) => x.nickname === nick);
    if (!p) {
      joinPersonPreview.innerHTML = '<span class="muted">Nickname not found in this period.</span>';
      return;
    }
    joinPersonPreview.innerHTML = `
      <div class="preview-inline">
        <span><strong>Present:</strong> ${escapeHtml(p.present_display)} (${p.present_days}d ${p.present_meals}m)</span>
        <span class="preview-sep">•</span>
        <span><strong>Already spent:</strong> ₹${formatMoney(p.already_spent)}</span>
      </div>
    `;
  }

  function handleJoinSubmit(e) {
    e.preventDefault();
    setError("err-joinNickname", "");
    setError("err-joinGeneral", "");

    if (!currentPeriod) {
      setError("err-joinGeneral", "No period loaded. Please check the date range again.");
      return;
    }
    const nickname = joinNicknameEl.value.trim();
    if (!nickname) {
      setError("err-joinNickname", "Please select your nickname to continue.");
      return;
    }
    const exists = currentPeriod.participants.some((p) => p.nickname === nickname);
    if (!exists) {
      setError("err-joinNickname", "This nickname does not belong to the selected period.");
      return;
    }

    // Persist selection for the dashboard.
    sessionStorage.setItem("foodledger_period_id", String(currentPeriod.id));
    sessionStorage.setItem("foodledger_nickname", nickname);
    sessionStorage.setItem("foodledger_period_range", JSON.stringify({
      start: currentPeriod.start_date,
      end: currentPeriod.end_date
    }));

    window.location.href = `/calculator?period_id=${encodeURIComponent(currentPeriod.id)}&nickname=${encodeURIComponent(nickname)}`;
  }
  // ---------- Setup panel (new period) ----------
  function hideSetupPanel() {
    setupPanel.classList.add("hidden");
    clearSetupErrors();
  }

  function showSetupPanel() {
    joinPanel.classList.add("hidden");
    setupPanel.classList.remove("hidden");
    ensureAtLeastOneRow();
    renderParticipantsTable();
    updateSetupSummary();
    scrollToEl(setupPanel);
  }

  function clearSetupErrors() {
    clearErrors(["err-kakuExpense", "err-participants", "err-setupGeneral"]);
    document.querySelectorAll(".cell-error").forEach((el) => { el.textContent = ""; });
    document.querySelectorAll(".input-error").forEach((el) => el.classList.remove("input-error"));
  }

  function getParticipantsDataFromForm() {
    const mode = getSelectedMode();
    const rows = Array.from(participantsBody.querySelectorAll("tr[data-row-id]"));
    return rows.map((row) => {
      const get = (name) => row.querySelector(`[data-field="${name}"]`);
      const nickname = (get("nickname")?.value || "").trim();
      const alreadySpentRaw = get("already_spent")?.value ?? "";
      const already_spent = parseMoney(alreadySpentRaw);

      const item = { nickname, already_spent, alreadySpentRaw };
      if (mode === "absent") {
        item.absent_days = get("absent_days")?.value ?? "";
        item.absent_meals = get("absent_meals")?.value ?? "";
      } else {
        item.present_days = get("present_days")?.value ?? "";
        item.present_meals = get("present_meals")?.value ?? "";
      }
      return item;
    });
  }

  function ensureAtLeastOneRow() {
    if (!participantsBody.querySelector("tr[data-row-id]")) {
      addParticipantRow();
      addParticipantRow();
    }
  }

  function addParticipantRow(prefill = {}) {
    const tr = document.createElement("tr");
    const rowId = `row_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    tr.dataset.rowId = rowId;
    tr.innerHTML = buildRowInner(prefill);
    participantsBody.appendChild(tr);
    wireRow(tr);
    updateRemoveButtons();
    refreshRowPresentPreview(tr);
  }

  function buildRowInner(prefill = {}) {
    const mode = getSelectedMode();
    const nick = escapeHtml(prefill.nickname || "");
    const spent = prefill.already_spent ?? "";

    const attendanceCells = mode === "absent"
      ? `
        <td data-label="Absent days">
          <input class="input input-sm" type="number" min="0" step="1" inputmode="numeric" data-field="absent_days" placeholder="0" value="${escapeHtml(prefill.absent_days ?? "")}" />
          <p class="cell-error" data-err="absent_days"></p>
        </td>
        <td data-label="Absent meals">
          <input class="input input-sm" type="number" min="0" max="2" step="1" inputmode="numeric" data-field="absent_meals" placeholder="0" value="${escapeHtml(prefill.absent_meals ?? "")}" />
          <p class="cell-error" data-err="absent_meals"></p>
        </td>
      `
      : `
        <td data-label="Present days">
          <input class="input input-sm" type="number" min="0" step="1" inputmode="numeric" data-field="present_days" placeholder="0" value="${escapeHtml(prefill.present_days ?? "")}" />
          <p class="cell-error" data-err="present_days"></p>
        </td>
        <td data-label="Present meals">
          <input class="input input-sm" type="number" min="0" max="2" step="1" inputmode="numeric" data-field="present_meals" placeholder="0" value="${escapeHtml(prefill.present_meals ?? "")}" />
          <p class="cell-error" data-err="present_meals"></p>
        </td>
      `;

    return `
      <td class="td-index" data-label="Participant"><span class="row-index"></span></td>
      <td data-label="Nickname">
        <input class="input input-sm" type="text" data-field="nickname" placeholder="e.g. Rahul" maxlength="60" value="${nick}" />
        <p class="cell-error" data-err="nickname"></p>
      </td>
      ${attendanceCells}
      <td data-label="${mode === 'absent' ? 'Present (auto)' : 'Present (preview)'}">
        <div class="present-preview" data-role="present-preview">—</div>
      </td>
      <td data-label="Already spent (₹)">
        <div class="input-affix-wrap input-affix-wrap-sm">
          <span class="input-affix">₹</span>
          <input class="input input-sm input-with-affix" type="number" min="0" step="0.01" inputmode="decimal" data-field="already_spent" placeholder="0.00" value="${escapeHtml(spent)}" />
        </div>
        <p class="cell-error" data-err="already_spent"></p>
      </td>
      <td class="td-actions" data-label="Action">
        <button type="button" class="icon-btn icon-btn-danger btn-remove-row" title="Remove participant" aria-label="Remove participant">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 6L18 18M18 6L6 18" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
        </button>
      </td>
    `;
  }

  function wireRow(tr) {
    tr.querySelector(".btn-remove-row").addEventListener("click", () => {
      const rows = participantsBody.querySelectorAll("tr[data-row-id]");
      if (rows.length <= 1) {
        showToast("At least one participant is required.", "error");
        return;
      }
      tr.remove();
      renumberRows();
      updateRemoveButtons();
      updateSetupSummary();
    });

    tr.querySelectorAll("input").forEach((input) => {
      input.addEventListener("input", () => {
        // clear field-level error on edit
        const field = input.dataset.field;
        const err = tr.querySelector(`[data-err="${field}"]`);
        if (err) err.textContent = "";
        input.classList.remove("input-error");
        setError("err-participants", "");
        if (["absent_days", "absent_meals", "present_days", "present_meals"].includes(field)) {
          refreshRowPresentPreview(tr);
        }
        updateSetupSummary();
      });
    });
  }

  function renumberRows() {
    Array.from(participantsBody.querySelectorAll("tr[data-row-id]")).forEach((tr, i) => {
      const idx = tr.querySelector(".row-index");
      if (idx) idx.textContent = String(i + 1);
    });
  }

  function updateRemoveButtons() {
    const rows = participantsBody.querySelectorAll("tr[data-row-id]");
    rows.forEach((tr) => {
      const btn = tr.querySelector(".btn-remove-row");
      if (btn) btn.disabled = rows.length <= 1;
    });
    renumberRows();
  }

  function renderParticipantsTable() {
    const mode = getSelectedMode();
    // header
    if (mode === "absent") {
      participantsHead.innerHTML = `
        <tr>
          <th class="th-index">#</th>
          <th>Nickname <span class="req">*</span></th>
          <th>Absent days <span class="req">*</span></th>
          <th>Absent meals <span class="req">*</span></th>
          <th>Present (auto)</th>
          <th>Already spent (₹) <span class="req">*</span></th>
          <th class="th-actions"></th>
        </tr>
      `;
      participantsSubtitle.textContent = "Enter each person's nickname, absent days/meals, and already spent amount. Present will be calculated automatically.";
    } else {
      participantsHead.innerHTML = `
        <tr>
          <th class="th-index">#</th>
          <th>Nickname <span class="req">*</span></th>
          <th>Present days <span class="req">*</span></th>
          <th>Present meals <span class="req">*</span></th>
          <th>Present (preview)</th>
          <th>Already spent (₹) <span class="req">*</span></th>
          <th class="th-actions"></th>
        </tr>
      `;
      participantsSubtitle.textContent = "Enter each person's nickname, present days/meals, and already spent amount.";
    }

    // Rebuild rows but preserve entered values where possible.
    const existing = getParticipantsDataFromForm();
    participantsBody.innerHTML = "";
    if (existing.length === 0) {
      addParticipantRow();
      addParticipantRow();
    } else {
      existing.forEach((p) => addParticipantRow(p));
    }
    renumberRows();
  }

  function refreshRowPresentPreview(tr) {
    const mode = getSelectedMode();
    const preview = tr.querySelector('[data-role="present-preview"]');
    if (!preview) return;

    const total = calcTotalDays(startDateEl.value, endDateEl.value);
    if (!total || total < 1) {
      preview.innerHTML = '<span class="muted">Set dates first</span>';
      return;
    }

    const toInt = (v) => {
      if (v === "" || v === null || v === undefined) return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };

    if (mode === "absent") {
      const ad = toInt(tr.querySelector('[data-field="absent_days"]')?.value);
      const am = toInt(tr.querySelector('[data-field="absent_meals"]')?.value);
      if (ad === null || am === null) { preview.innerHTML = '<span class="muted">—</span>'; return; }
      if (am < 0 || am > 2) { preview.innerHTML = '<span class="text-danger">Meals: 0-2</span>'; return; }
      if (ad < 0 || ad > total) { preview.innerHTML = '<span class="text-danger">Days out of range</span>'; return; }
      const totalUnits = total * 3;
      const absentUnits = ad * 3 + am;
      const presentUnits = totalUnits - absentUnits;
      if (presentUnits <= 0) { preview.innerHTML = '<span class="text-danger">Must be &gt; 0</span>'; return; }
      const pDays = Math.floor(presentUnits / 3);
      const pMeals = presentUnits % 3;
      const display = formatPresentDisplay(pDays, pMeals);
      preview.innerHTML = `<span class="preview-value">${escapeHtml(display)}</span> <span class="preview-meta">(${pDays}d ${pMeals}m)</span>`;
    } else {
      const pd = toInt(tr.querySelector('[data-field="present_days"]')?.value);
      const pm = toInt(tr.querySelector('[data-field="present_meals"]')?.value);
      if (pd === null || pm === null) { preview.innerHTML = '<span class="muted">—</span>'; return; }
      if (pm < 0 || pm > 2) { preview.innerHTML = '<span class="text-danger">Meals: 0-2</span>'; return; }
      if (pd < 0) { preview.innerHTML = '<span class="text-danger">Invalid</span>'; return; }
      const presentUnits = pd * 3 + pm;
      const totalUnits = total * 3;
      if (presentUnits <= 0) { preview.innerHTML = '<span class="text-danger">Must be &gt; 0</span>'; return; }
      if (presentUnits > totalUnits) { preview.innerHTML = '<span class="text-danger">Exceeds period</span>'; return; }
      const display = formatPresentDisplay(pd, pm);
      preview.innerHTML = `<span class="preview-value">${escapeHtml(display)}</span> <span class="preview-meta">(${pd}d ${pm}m)</span>`;
    }
  }

  function formatPresentDisplay(days, meals) {
    if (meals === 0) return String(days);
    if (meals === 1) return `${days}.33`;
    return `${days}.66`;
  }

  function refreshAllRowPreviews() {
    participantsBody.querySelectorAll("tr[data-row-id]").forEach(refreshRowPresentPreview);
  }

  function updateSetupSummary() {
    const rows = participantsBody.querySelectorAll("tr[data-row-id]");
    const count = rows.length;
    const days = calcTotalDays(startDateEl.value, endDateEl.value);
    const kaku = parseMoney(kakuExpenseEl.value);

    const parts = [];
    parts.push(`<strong>${count}</strong> participant${count === 1 ? "" : "s"}`);
    if (days && days > 0) parts.push(`<strong>${days}</strong> day${days === 1 ? "" : "s"}`);
    if (kaku !== null && kaku >= 0) parts.push(`Kaku: <strong>₹${formatMoney(kaku)}</strong>`);

    setupSummaryPill.innerHTML = parts.length
      ? `<span>${parts.join('<span class="preview-sep">•</span>')}</span>`
      : '<span class="muted">Enter dates and participants to see a summary</span>';
  }
  // ---------- Setup validation & submit ----------
  function validateSetupForm() {
    clearSetupErrors();
    let ok = true;

    // Dates must still be valid
    if (!validateDates()) {
      ok = false;
      showToast("Please fix the date range before saving.", "error");
    }
    const start = startDateEl.value;
    const end = endDateEl.value;
    const totalDays = calcTotalDays(start, end);
    if (!totalDays || totalDays < 1) ok = false;

    // Kaku expense
    const kakuRaw = kakuExpenseEl.value;
    const kaku = parseMoney(kakuRaw);
    if (kakuRaw === "" || kakuRaw === null || kakuRaw === undefined) {
      setError("err-kakuExpense", "Kaku's total expense is required.");
      ok = false;
    } else if (kaku === null || Number.isNaN(kaku)) {
      setError("err-kakuExpense", "Enter a valid amount.");
      ok = false;
    } else if (kaku < 0) {
      setError("err-kakuExpense", "Amount cannot be negative.");
      ok = false;
    }

    const mode = getSelectedMode();
    const rows = Array.from(participantsBody.querySelectorAll("tr[data-row-id]"));
    if (rows.length === 0) {
      setError("err-participants", "Add at least one participant.");
      ok = false;
    }

    const seen = new Set();
    let totalPresentUnits = 0;

    rows.forEach((row, index) => {
      const rowNum = index + 1;
      const get = (name) => row.querySelector(`[data-field="${name}"]`);
      const getErr = (name) => row.querySelector(`[data-err="${name}"]`);
      const setCellError = (name, msg) => {
        const err = getErr(name);
        const input = get(name);
        if (err) err.textContent = msg || "";
        if (input) {
          if (msg) input.classList.add("input-error");
          else input.classList.remove("input-error");
        }
      };

      // nickname
      const nickname = (get("nickname")?.value || "").trim();
      if (!nickname) {
        setCellError("nickname", "Required.");
        ok = false;
      } else {
        const key = nickname.toLowerCase();
        if (seen.has(key)) {
          setCellError("nickname", "Duplicate nickname.");
          ok = false;
        } else {
          seen.add(key);
          setCellError("nickname", "");
        }
      }

      // money
      const spentRaw = get("already_spent")?.value ?? "";
      const spent = parseMoney(spentRaw);
      if (spentRaw === "") {
        setCellError("already_spent", "Required.");
        ok = false;
      } else if (spent === null || spent < 0) {
        setCellError("already_spent", "Must be 0 or more.");
        ok = false;
      } else {
        setCellError("already_spent", "");
      }

      // attendance
      const readInt = (name) => {
        const raw = get(name)?.value;
        if (raw === "" || raw === null || raw === undefined) return { raw, value: null };
        const n = Number(raw);
        if (!Number.isFinite(n) || !Number.isInteger(n)) return { raw, value: NaN };
        return { raw, value: n };
      };

      if (mode === "absent") {
        const ad = readInt("absent_days");
        const am = readInt("absent_meals");

        if (ad.raw === "") { setCellError("absent_days", "Required."); ok = false; }
        else if (ad.value === null || Number.isNaN(ad.value) || ad.value < 0) { setCellError("absent_days", "Invalid."); ok = false; }
        else if (totalDays && ad.value > totalDays) { setCellError("absent_days", `Max ${totalDays}.`); ok = false; }
        else { setCellError("absent_days", ""); }

        if (am.raw === "") { setCellError("absent_meals", "Required."); ok = false; }
        else if (am.value === null || Number.isNaN(am.value) || am.value < 0) { setCellError("absent_meals", "Invalid."); ok = false; }
        else if (am.value > 2) {
          setCellError("absent_meals", "Use 0-2.");
          // Show the exact required message near the field too
          const errEl = getErr("absent_meals");
          if (errEl) errEl.textContent = "If you are absent for 3 or more meals, add them to the Days section.";
          ok = false;
        } else { setCellError("absent_meals", ""); }

        if (ok || (ad.value !== null && am.value !== null && !Number.isNaN(ad.value) && !Number.isNaN(am.value))) {
          if (ad.value !== null && am.value !== null && ad.value >= 0 && am.value >= 0 && am.value <= 2 && totalDays) {
            const presentUnits = (totalDays * 3) - (ad.value * 3 + am.value);
            if (presentUnits <= 0) {
              setCellError("absent_days", "Present becomes 0.");
              ok = false;
            } else {
              totalPresentUnits += presentUnits;
            }
          }
        }
      } else {
        const pd = readInt("present_days");
        const pm = readInt("present_meals");

        if (pd.raw === "") { setCellError("present_days", "Required."); ok = false; }
        else if (pd.value === null || Number.isNaN(pd.value) || pd.value < 0) { setCellError("present_days", "Invalid."); ok = false; }
        else { setCellError("present_days", ""); }

        if (pm.raw === "") { setCellError("present_meals", "Required."); ok = false; }
        else if (pm.value === null || Number.isNaN(pm.value) || pm.value < 0) { setCellError("present_meals", "Invalid."); ok = false; }
        else if (pm.value > 2) {
          setCellError("present_meals", "If you are present for 3 or more meals, add them to the Days section.");
          ok = false;
        } else { setCellError("present_meals", ""); }

        if (pd.value !== null && pm.value !== null && pd.value >= 0 && pm.value >= 0 && pm.value <= 2 && totalDays) {
          const presentUnits = pd.value * 3 + pm.value;
          const totalUnits = totalDays * 3;
          if (presentUnits <= 0) {
            setCellError("present_days", "Present must be > 0.");
            ok = false;
          } else if (presentUnits > totalUnits) {
            setCellError("present_days", `Max ${totalDays} days.`);
            ok = false;
          } else {
            totalPresentUnits += presentUnits;
          }
        }
      }
    });

    if (ok && totalPresentUnits <= 0) {
      setError("err-participants", "Total present meal units must be greater than zero.");
      ok = false;
    }

    if (!ok) {
      setError("err-setupGeneral", "Please fix the highlighted fields before continuing.");
    }

    return ok;
  }

  function collectSetupPayload() {
    const mode = getSelectedMode();
    const rows = Array.from(participantsBody.querySelectorAll("tr[data-row-id]"));
    const participants = rows.map((row) => {
      const get = (name) => row.querySelector(`[data-field="${name}"]`);
      const nickname = (get("nickname")?.value || "").trim();
      const already_spent = Number(parseMoney(get("already_spent")?.value).toFixed(2));
      const base = { nickname, already_spent };
      if (mode === "absent") {
        base.absent_days = Number(get("absent_days").value);
        base.absent_meals = Number(get("absent_meals").value);
      } else {
        base.present_days = Number(get("present_days").value);
        base.present_meals = Number(get("present_meals").value);
      }
      return base;
    });

    return {
      start_date: startDateEl.value,
      end_date: endDateEl.value,
      mode,
      kaku_total_expense: Number(parseMoney(kakuExpenseEl.value).toFixed(2)),
      participants,
    };
  }

  async function handleSetupSubmit(e) {
    e.preventDefault();
    setError("err-setupGeneral", "");

    if (!validateSetupForm()) {
      // scroll to first error
      const firstErr = setupPanel.querySelector(".field-error:not(:empty), .cell-error:not(:empty), .form-error-general:not(:empty)");
      if (firstErr) scrollToEl(firstErr);
      return;
    }

    const payload = collectSetupPayload();
    const btn = $("btnCreatePeriod");
    setButtonLoading(btn, true, "Saving...");

    try {
      const period = await api.createPeriod(payload);
      // Success: store and redirect. Default nickname = first participant? No, let them pick.
      sessionStorage.setItem("foodledger_period_id", String(period.id));
      sessionStorage.setItem("foodledger_period_range", JSON.stringify({
        start: period.start_date,
        end: period.end_date
      }));
      // Preselect the first participant for convenience (the creator)
      if (period.participants && period.participants.length > 0) {
        sessionStorage.setItem("foodledger_nickname", period.participants[0].nickname);
        window.location.href = `/calculator?period_id=${encodeURIComponent(period.id)}&nickname=${encodeURIComponent(period.participants[0].nickname)}`;
      } else {
        window.location.href = `/calculator?period_id=${encodeURIComponent(period.id)}`;
      }
    } catch (err) {
      console.error(err);
      setError("err-setupGeneral", err.message || "Could not save the period. Please try again.");
      showToast(err.message || "Could not save the period.", "error");
    } finally {
      setButtonLoading(btn, false);
    }
  }

  // ---------- Wiring ----------
  function init() {
    wireHistoryModal();
    // Date changes
    startDateEl.addEventListener("change", () => {
      updateTotalDaysUI();
      clearErrors(["err-startDate", "err-endDate"]);
      hideJoinPanel();
      hideSetupPanel();
      setPeriodStatus("New period check", "neutral");
      refreshAllRowPreviews();
      updateSetupSummary();
    });
    endDateEl.addEventListener("change", () => {
      updateTotalDaysUI();
      clearErrors(["err-startDate", "err-endDate"]);
      hideJoinPanel();
      hideSetupPanel();
      setPeriodStatus("New period check", "neutral");
      refreshAllRowPreviews();
      updateSetupSummary();
    });

    lookupForm.addEventListener("submit", handleLookup);

    // Join
    joinNicknameEl.addEventListener("change", handleJoinNicknameChange);
    joinForm.addEventListener("submit", handleJoinSubmit);
    $("btnJoinBack").addEventListener("click", () => {
      hideJoinPanel();
      setPeriodStatus("New period check", "neutral");
      scrollToEl(lookupForm);
    });

    // Setup
    document.querySelectorAll('input[name="attendanceMode"]').forEach((radio) => {
      radio.addEventListener("change", () => {
        renderParticipantsTable();
        updateSetupSummary();
      });
    });
    $("btnAddParticipant").addEventListener("click", () => {
      addParticipantRow();
      updateSetupSummary();
      // focus the new row's nickname
      const rows = participantsBody.querySelectorAll("tr[data-row-id]");
      const last = rows[rows.length - 1];
      const nick = last?.querySelector('[data-field="nickname"]');
      if (nick) nick.focus();
    });
    kakuExpenseEl.addEventListener("input", () => {
      setError("err-kakuExpense", "");
      updateSetupSummary();
    });
    setupForm.addEventListener("submit", handleSetupSubmit);
    $("btnSetupBack").addEventListener("click", () => {
      hideSetupPanel();
      setPeriodStatus("New period check", "neutral");
      scrollToEl(lookupForm);
    });

    // Pre-fill from query params (when coming back)
    const params = new URLSearchParams(window.location.search);
    const start = params.get("start_date");
    const end = params.get("end_date");
    if (start) startDateEl.value = start;
    if (end) endDateEl.value = end;
    if (start || end) updateTotalDaysUI();

    // If dates provided, auto-run lookup for convenience.
    if (start && end) {
      handleLookup({ preventDefault() {} });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  // ---------- History modal (home page) ----------
  const historyModal = $("historyModal");
  const deleteConfirmModal = $("deleteConfirmModal");
  const historyListEl = $("historyList");
  const historyCountEl = $("historyCount");
  let historyItems = [];
  let pendingDeletePeriodId = null;
  let pendingDeleteButton = null;
  let pendingDeletePassword = null;

  function openModal(modal) {
    if (!modal) return;
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
  }

  function closeModal(modal) {
    if (!modal) return;
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    // only remove body lock if no other modals open
    if (!document.querySelector(".modal-overlay.is-open")) {
      document.body.classList.remove("modal-open");
    }
  }

  function formatCreatedDate(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  }

  function defaultPeriodName(start, end) {
    return `${formatDateDisplay(start)} - ${formatDateDisplay(end)}`;
  }

  function renderHistoryList() {
    if (!historyItems || historyItems.length === 0) {
      historyCountEl.textContent = "0 saved periods";
      historyListEl.innerHTML = `
        <div class="history-empty">
          <div class="history-empty-icon" aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><path d="M12 8V12L14.5 14.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.7"/></svg>
          </div>
          <p class="history-empty-title">No previous history found.</p>
          <p class="history-empty-text">When you create a period, it will appear here so you can reopen it anytime.</p>
        </div>
      `;
      return;
    }

    historyCountEl.textContent = `${historyItems.length} saved period${historyItems.length === 1 ? "" : "s"}`;

    historyListEl.innerHTML = historyItems.map((p) => {
      const name = p.period_name || defaultPeriodName(p.start_date, p.end_date);
      const created = formatCreatedDate(p.created_at);
      const dateRange = `${formatDateDisplay(p.start_date)} - ${formatDateDisplay(p.end_date)}`;
      const meta = `${p.total_days} day${p.total_days === 1 ? "" : "s"} • ${p.participant_count} participant${p.participant_count === 1 ? "" : "s"} • ${p.calculated_count} calculated`;
      return `
        <div class="history-item" data-period-id="${p.id}">
          <button type="button" class="history-item-open" data-action="open" data-period-id="${p.id}" aria-label="Open ${escapeHtml(name)}">
            <div class="history-item-main">
              <div class="history-item-top">
                <h3 class="history-item-name" id="history-name-${p.id}">${escapeHtml(name)}</h3>
                <span class="history-item-date">${escapeHtml(created)}</span>
              </div>
              <p class="history-item-range">
                <span class="history-range-label">Period:</span>
                <span>${escapeHtml(dateRange)}</span>
              </p>
              <p class="history-item-meta">
                <span>Created: ${escapeHtml(created)}</span>
                <span class="meta-dot">•</span>
                <span>${escapeHtml(meta)}</span>
              </p>
            </div>
          </button>

          <div class="history-item-actions">
            <button type="button" class="icon-btn history-action-btn" data-action="rename" data-period-id="${p.id}" title="Rename period" aria-label="Rename ${escapeHtml(name)}">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 20H20" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M15.5 4.5L19.5 8.5L8.5 19.5H4.5V15.5L15.5 4.5Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>
            </button>
            <button type="button" class="icon-btn icon-btn-danger history-action-btn" data-action="delete" data-period-id="${p.id}" title="Delete period" aria-label="Delete ${escapeHtml(name)}">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 7H19" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M9 7V5H15V7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M7 7L8 19H16L17 7" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M10 11V16M14 11V16" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
            </button>
          </div>

          <div class="history-rename" id="history-rename-${p.id}" aria-hidden="true">
            <label class="label history-rename-label" for="history-rename-input-${p.id}">Period name</label>
            <div class="history-rename-row">
              <input class="input input-sm" type="text" id="history-rename-input-${p.id}" maxlength="120" value="${escapeHtml(name)}" placeholder="Enter period name" />
              <div class="history-rename-actions">
                <button type="button" class="btn btn-primary btn-sm" data-action="save-rename" data-period-id="${p.id}">Save</button>
                <button type="button" class="btn btn-ghost btn-sm" data-action="cancel-rename" data-period-id="${p.id}">Cancel</button>
              </div>
            </div>
            <p class="field-error" id="history-rename-err-${p.id}" aria-live="polite"></p>
          </div>
        </div>
      `;
    }).join("");
  }

  async function loadHistory() {
    historyCountEl.textContent = "Loading...";
    historyListEl.innerHTML = '<div class="table-empty">Loading history...</div>';
    try {
      const items = await api.listPeriods();
      historyItems = Array.isArray(items) ? items : [];
      // API already returns newest first; keep stable sort as safeguard.
      historyItems.sort((a, b) => {
        const da = new Date(a.start_date).getTime();
        const db = new Date(b.start_date).getTime();
        if (db !== da) return db - da;
        return (b.id || 0) - (a.id || 0);
      });
      renderHistoryList();
    } catch (err) {
      console.error(err);
      historyCountEl.textContent = "Could not load history";
      historyListEl.innerHTML = `<div class="table-empty text-danger">Could not load history: ${escapeHtml(err.message || "Unknown error")}</div>`;
    }
  }

  function openHistoryModal() {
    openModal(historyModal);
    loadHistory();
  }

  function closeHistoryModal() {
    closeModal(historyModal);
  }

  function startRename(periodId) {
    // close any other open rename rows
    historyListEl.querySelectorAll(".history-rename.is-open").forEach((el) => {
      el.classList.remove("is-open");
      el.setAttribute("aria-hidden", "true");
    });
    const row = historyListEl.querySelector(`#history-rename-${periodId}`);
    const input = historyListEl.querySelector(`#history-rename-input-${periodId}`);
    const err = historyListEl.querySelector(`#history-rename-err-${periodId}`);
    if (err) err.textContent = "";
    if (row) {
      row.classList.add("is-open");
      row.setAttribute("aria-hidden", "false");
      if (input) {
        const item = historyItems.find((p) => p.id === periodId);
        if (item) input.value = item.period_name || defaultPeriodName(item.start_date, item.end_date);
        input.focus();
        input.select();
      }
    }
  }

  function cancelRename(periodId) {
    const row = historyListEl.querySelector(`#history-rename-${periodId}`);
    const err = historyListEl.querySelector(`#history-rename-err-${periodId}`);
    if (err) err.textContent = "";
    if (row) {
      row.classList.remove("is-open");
      row.setAttribute("aria-hidden", "true");
    }
  }

  async function saveRename(periodId, btn) {
    const input = historyListEl.querySelector(`#history-rename-input-${periodId}`);
    const err = historyListEl.querySelector(`#history-rename-err-${periodId}`);
    if (err) err.textContent = "";
    if (!input) return;
    const name = input.value.trim();
    if (!name) {
      if (err) err.textContent = "Period name cannot be empty.";
      input.focus();
      return;
    }
    setButtonLoading(btn, true, "Saving...");
    try {
      const updated = await api.renamePeriod(periodId, name);
      const idx = historyItems.findIndex((p) => p.id === periodId);
      if (idx !== -1) {
        historyItems[idx] = { ...historyItems[idx], ...updated, period_name: updated.period_name || name };
      }
      renderHistoryList();
      showToast("Period name updated.", "success");
    } catch (e) {
      console.error(e);
      if (err) err.textContent = e.message || "Could not rename this period.";
      showToast(e.message || "Could not rename this period.", "error");
    } finally {
      setButtonLoading(btn, false);
    }
  }

  function openDeleteConfirm(periodId) {
    const item = historyItems.find((p) => p.id === periodId);
    pendingDeletePeriodId = periodId;
    const msg = $("deleteConfirmMessage");
    if (msg) {
      const name = item ? (item.period_name || defaultPeriodName(item.start_date, item.end_date)) : "this period";
      msg.textContent = `Are you sure you want to delete "${name}"? This action cannot be undone.`;
    }
    openModal(deleteConfirmModal);
  }

  async function requestDeleteConfirm(periodId) {
    const gate = window.FoodLedgerPasswordGate;
    const open = () => openDeleteConfirm(periodId);
    if (gate && typeof gate.requestDeletePassword === 'function') {
      try {
        await gate.requestDeletePassword(async (password) => {
          pendingDeletePassword = password || null;
          open();
        });
        return;
      } catch (err) {
        console.error(err);
        showToast(err.message || 'Could not verify password.', 'error');
        return;
      }
    }
    pendingDeletePassword = null;
    open();
  }

  function closeDeleteConfirm() {
    pendingDeletePeriodId = null;
    pendingDeleteButton = null;
    pendingDeletePassword = null;
    closeModal(deleteConfirmModal);
  }

  async function confirmDelete() {
    if (!pendingDeletePeriodId) {
      closeDeleteConfirm();
      return;
    }
    const periodId = pendingDeletePeriodId;
    const btn = $("btnConfirmDelete");
    setButtonLoading(btn, true, "Deleting...");
    try {
      await api.deletePeriod(periodId, pendingDeletePassword);
      historyItems = historyItems.filter((p) => p.id !== periodId);
      renderHistoryList();
      closeDeleteConfirm();
      // If the deleted period is the one stored in session, clear it.
      const stored = sessionStorage.getItem("foodledger_period_id");
      if (stored && String(stored) === String(periodId)) {
        sessionStorage.removeItem("foodledger_period_id");
        sessionStorage.removeItem("foodledger_nickname");
        sessionStorage.removeItem("foodledger_period_range");
      }
      showToast("History deleted successfully.", "success");
    } catch (err) {
      console.error(err);
      showToast(err.message || "Could not delete this history.", "error");
      // keep record visible and modal open so user can retry/cancel
    } finally {
      setButtonLoading(btn, false);
    }
  }

  function openPeriodFromHistory(periodId) {
    const item = historyItems.find((p) => p.id === periodId);
    if (!item) return;
    // Store context and navigate to calculator dashboard (no new period creation).
    sessionStorage.setItem("foodledger_period_id", String(item.id));
    // Clear nickname so calculator asks/selects appropriately (do not guess wrong user).
    sessionStorage.removeItem("foodledger_nickname");
    sessionStorage.setItem("foodledger_period_range", JSON.stringify({ start: item.start_date, end: item.end_date }));
    window.location.href = `/calculator?period_id=${encodeURIComponent(item.id)}`;
  }

  function wireHistoryModal() {
    const openBtn = $("btnOpenHistory");
    const closeBtn = $("btnCloseHistory");
    const refreshBtn = $("btnRefreshHistoryModal");
    if (openBtn) openBtn.addEventListener("click", openHistoryModal);
    if (closeBtn) closeBtn.addEventListener("click", closeHistoryModal);
    if (refreshBtn) refreshBtn.addEventListener("click", loadHistory);

    // Click outside to close (history modal)
    if (historyModal) {
      historyModal.addEventListener("click", (e) => {
        if (e.target === historyModal) closeHistoryModal();
      });
    }
    if (deleteConfirmModal) {
      deleteConfirmModal.addEventListener("click", (e) => {
        if (e.target === deleteConfirmModal) closeDeleteConfirm();
      });
    }

    $("btnCancelDelete").addEventListener("click", closeDeleteConfirm);
    $("btnConfirmDelete").addEventListener("click", confirmDelete);

    // Event delegation for history list actions
    historyListEl.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action]");
      if (!btn) return;
      const action = btn.getAttribute("data-action");
      const periodId = Number(btn.getAttribute("data-period-id"));
      if (!periodId) return;

      if (action === "open") {
        openPeriodFromHistory(periodId);
      } else if (action === "rename") {
        e.preventDefault();
        e.stopPropagation();
        startRename(periodId);
      } else if (action === "delete") {
        e.preventDefault();
        e.stopPropagation();
        requestDeleteConfirm(periodId);
      } else if (action === "save-rename") {
        e.preventDefault();
        saveRename(periodId, btn);
      } else if (action === "cancel-rename") {
        e.preventDefault();
        cancelRename(periodId);
      }
    });

    // Escape closes topmost modal
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (deleteConfirmModal.classList.contains("is-open")) {
        closeDeleteConfirm();
        return;
      }
      if (historyModal.classList.contains("is-open")) {
        closeHistoryModal();
      }
    });
  }
})();
