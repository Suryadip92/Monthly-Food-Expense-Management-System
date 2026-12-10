/**
 * FoodLedger calculator/dashboard page logic.
 * Loads a saved period from the database, lets a participant calculate their
 * payable (server-side), shows the result modal, and renders charts/history.
 */
(function () {
  const api = window.FoodLedgerApi;
  const charts = window.FoodLedgerCharts;

  // ---------- State ----------
  let period = null;            // full period payload (with participants)
  let payables = [];            // submitted payable records for the period
  let selectedNickname = null;
  let lastCalculation = null;   // last CalculateResponse for the current user

  // ---------- Helpers ----------
  function $(id) { return document.getElementById(id); }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatMoney(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return "0.00";
    return num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function formatSignedMoney(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return "₹0.00";
    const sign = num < 0 ? "-" : "";
    return `${sign}₹${formatMoney(Math.abs(num))}`;
  }

  function formatDateDisplay(iso) {
    if (!iso) return "—";
    const d = new Date(iso + "T00:00:00");
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  }

  function formatDateRange(start, end) {
    return `${formatDateDisplay(start)} — ${formatDateDisplay(end)}`;
  }

  function formatDateTime(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString("en-IN", {
      day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit"
    });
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
    const inputId = id.replace(/^err-/, "");
    const input = $(inputId);
    if (input) {
      if (message) input.classList.add("input-error");
      else input.classList.remove("input-error");
    }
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

  function getQueryParam(name) {
    return new URLSearchParams(window.location.search).get(name);
  }

  function showPageLoading(show) {
    const el = $("pageLoading");
    if (!el) return;
    el.classList.toggle("hidden", !show);
  }

  function getCurrentParticipant() {
    if (!period || !selectedNickname) return null;
    return period.participants.find((p) => p.nickname === selectedNickname) || null;
  }

  function payableForParticipant(participantId) {
    return payables.find((r) => r.participant_id === participantId) || null;
  }

  function totalAlreadySpent() {
    if (!period) return 0;
    return period.participants.reduce((sum, p) => sum + Number(p.already_spent), 0);
  }

  function totalPresentUnits() {
    if (!period) return 0;
    return period.participants.reduce((sum, p) => sum + Number(p.present_meal_units || 0), 0);
  }

  function formatPresentFromUnits(units) {
    const days = Math.floor(units / 3);
    const meals = units % 3;
    const display = meals === 0 ? String(days) : meals === 1 ? `${days}.33` : `${days}.66`;
    return { days, meals, display };
  }

  // ---------- Rendering ----------
  function renderPeriodSummary() {
    if (!period) return;
    $("topbarPeriodValue").textContent = formatDateRange(period.start_date, period.end_date);
    $("sumDateRange").textContent = formatDateRange(period.start_date, period.end_date);
    $("sumTotalDays").textContent = `${period.total_days} day${period.total_days === 1 ? "" : "s"} (both dates included)`;
    $("sumParticipants").textContent = String(period.participants.length);
    $("sumCalculated").textContent = `${payables.length} of ${period.participants.length} calculated`;
    $("sumKaku").textContent = `₹${formatMoney(period.kaku_total_expense)}`;

    const spent = totalAlreadySpent();
    const kaku = Number(period.kaku_total_expense);
    $("sumAlreadySpent").textContent = `₹${formatMoney(spent)}`;
    $("sumTotalExpense").textContent = `Total expense: ₹${formatMoney(spent + kaku)}`;

    // breakdown static values
    $("bdTotalSpent").textContent = `₹${formatMoney(spent)}`;
    $("bdKaku").textContent = `₹${formatMoney(kaku)}`;
    $("bdTotalExpense").textContent = `₹${formatMoney(spent + kaku)}`;

    const tpu = totalPresentUnits();
    const t = formatPresentFromUnits(tpu);
    $("bdTotalPresent").textContent = `${t.display} (${t.days}d ${t.meals}m)`;

    // calculator static fields
    $("calcTotalDays").textContent = `${period.total_days} day${period.total_days === 1 ? "" : "s"}`;
    $("calcKaku").textContent = `₹${formatMoney(period.kaku_total_expense)}`;
  }

  function renderNicknameOptions() {
    const select = $("calcNickname");
    const current = selectedNickname;
    select.innerHTML = '<option value="">Select your nickname</option>';
    const sorted = [...period.participants].sort((a, b) => a.nickname.localeCompare(b.nickname));
    for (const p of sorted) {
      const opt = document.createElement("option");
      opt.value = p.nickname;
      opt.textContent = p.nickname;
      select.appendChild(opt);
    }
    if (current && sorted.some((p) => p.nickname === current)) {
      select.value = current;
    }
  }

  function renderCurrentUser() {
    const p = getCurrentParticipant();
    const nameEl = $("userName");
    const avatarEl = $("userAvatar");

    if (!p) {
      nameEl.textContent = "Guest";
      avatarEl.textContent = "?";
      $("calcPresent").textContent = "—";
      $("calcSpent").textContent = "—";
      $("calcStatusPill").innerHTML = '<span class="muted">Select your nickname</span>';
      $("bdYourPresent").textContent = "—";
      $("bdYourSpent").textContent = "—";
      $("bdYourShare").textContent = "—";
      $("bdFinal").textContent = "—";
      $("breakdownFootnote").textContent = "Calculate to see your personalized breakdown. Amounts are reconciled so totals match Kaku's expense exactly.";
      return;
    }

    nameEl.textContent = p.nickname;
    avatarEl.textContent = (p.nickname.trim()[0] || "?").toUpperCase();

    $("calcPresent").innerHTML = `<strong>${escapeHtml(p.present_display)}</strong> <span class="muted">(${p.present_days}d ${p.present_meals}m)</span>`;
    $("calcSpent").textContent = `₹${formatMoney(p.already_spent)}`;

    const rec = payableForParticipant(p.id);
    if (rec) {
      $("calcStatusPill").innerHTML = `<span class="status-pill status-pill-done">Calculated: ${escapeHtml(formatSignedMoney(rec.final_payable))}</span>`;
    } else {
      $("calcStatusPill").innerHTML = '<span class="status-pill status-pill-pending">Not calculated yet</span>';
    }

    $("bdYourPresent").textContent = `${p.present_display} (${p.present_days}d ${p.present_meals}m)`;
    $("bdYourSpent").textContent = `₹${formatMoney(p.already_spent)}`;

    // If we have a fresh calculation from this session for this user, show it.
    if (lastCalculation && lastCalculation.participant_id === p.id) {
      renderBreakdownFromCalculation(lastCalculation);
    } else if (rec) {
      // Show partial info from saved record (share not stored; show what we know)
      $("bdYourShare").textContent = "— (recalculate to see)";
      $("bdFinal").textContent = formatSignedMoney(rec.final_payable);
      $("bdFinal").className = "breakdown-value " + (Number(rec.final_payable) < 0 ? "text-positive" : "text-accent");
      $("breakdownFootnote").textContent = `Showing your last saved result from ${formatDateTime(rec.calculated_at)}. Click "Calculate & save" to recompute with the latest server values.`;
    } else {
      $("bdYourShare").textContent = "—";
      $("bdFinal").textContent = "—";
      $("bdFinal").className = "breakdown-value";
      $("breakdownFootnote").textContent = "Calculate to see your personalized breakdown. Amounts are reconciled so totals match Kaku's expense exactly.";
    }
  }

  function renderBreakdownFromCalculation(calc) {
    $("bdTotalSpent").textContent = `₹${formatMoney(calc.total_already_spent)}`;
    $("bdKaku").textContent = `₹${formatMoney(calc.kaku_total_expense)}`;
    $("bdTotalExpense").textContent = `₹${formatMoney(calc.total_expense)}`;

    const totalP = formatPresentFromUnits(calc.total_present_meal_units);
    $("bdTotalPresent").textContent = `${totalP.display} (${totalP.days}d ${totalP.meals}m)`;
    $("bdYourPresent").textContent = `${calc.present_display} (${formatPresentFromUnits(calc.present_meal_units).days}d ${formatPresentFromUnits(calc.present_meal_units).meals}m)`;
    $("bdYourShare").textContent = `₹${formatMoney(calc.individual_share)}`;
    $("bdYourSpent").textContent = `₹${formatMoney(calc.already_spent)}`;
    $("bdFinal").textContent = formatSignedMoney(calc.final_payable);
    $("bdFinal").className = "breakdown-value " + (Number(calc.final_payable) < 0 ? "text-positive" : "text-accent");
    $("breakdownFootnote").textContent = `Calculated on ${formatDateTime(calc.calculated_at)}. Your share = (Total expense × Your present) / Total present. Final payable = Your share − Your already spent.`;
  }

  function renderHistory() {
    const tbody = $("historyTableBody");
    if (!payables || payables.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="table-empty">No calculations submitted yet for this period.</td></tr>`;
      return;
    }
    const rows = [...payables].sort((a, b) => new Date(b.calculated_at) - new Date(a.calculated_at));
    tbody.innerHTML = rows.map((r) => {
      const amountClass = Number(r.final_payable) < 0 ? "amount-negative" : "amount-positive";
      return `
        <tr>
          <td data-label="Nickname">
            <div class="name-cell">
              <span class="name-avatar">${escapeHtml((r.nickname.trim()[0] || "?").toUpperCase())}</span>
              <span class="name-text">${escapeHtml(r.nickname)}</span>
            </div>
          </td>
          <td data-label="Present">${escapeHtml(r.present_display)} <span class="muted">(${r.present_days}d ${r.present_meals}m)</span></td>
          <td data-label="Already spent (₹)">₹${formatMoney(r.already_spent)}</td>
          <td data-label="Final payable (₹)" class="${amountClass}">${formatSignedMoney(r.final_payable)}</td>
          <td data-label="Calculated at" class="muted">${escapeHtml(formatDateTime(r.calculated_at))}</td>
        </tr>
      `;
    }).join("");
  }

  function renderParticipantsInfo() {
    const tbody = $("participantsInfoBody");
    if (!period || !period.participants || period.participants.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="table-empty">No participants found for this period.</td></tr>`;
      return;
    }
    const rows = [...period.participants].sort((a, b) => a.nickname.localeCompare(b.nickname));
    tbody.innerHTML = rows.map((p) => {
      const rec = payableForParticipant(p.id);
      const status = rec
        ? `<span class="status-pill status-pill-done">Calculated</span>`
        : `<span class="status-pill status-pill-pending">Pending</span>`;
      return `
        <tr>
          <td data-label="Nickname">
            <div class="name-cell">
              <span class="name-avatar">${escapeHtml((p.nickname.trim()[0] || "?").toUpperCase())}</span>
              <span class="name-text">${escapeHtml(p.nickname)}</span>
            </div>
          </td>
          <td data-label="Present (days + meals)">${p.present_days} day${p.present_days === 1 ? "" : "s"}, ${p.present_meals} meal${p.present_meals === 1 ? "" : "s"}</td>
          <td data-label="Present (display)"><strong>${escapeHtml(p.present_display)}</strong></td>
          <td data-label="Already spent (?)">?${formatMoney(p.already_spent)}</td>
          <td data-label="Payable status">${status}</td>
        </tr>
      `;
    }).join("");
  }

  function renderChartsIfVisible() {
    if ($("panel-current").classList.contains("is-active")) {
      charts.render(payables);
    }
  }

  function renderAll() {
    renderPeriodSummary();
    renderNicknameOptions();
    renderCurrentUser();
    renderHistory();
    renderParticipantsInfo();
    renderChartsIfVisible();
  }
  // ---------- Data loading ----------
  async function loadPeriod(periodId) {
    const [p, pays] = await Promise.all([
      api.getPeriod(periodId),
      api.listPayables(periodId),
    ]);
    period = p;
    payables = Array.isArray(pays) ? pays : [];
  }

  async function refreshPayablesAndRender() {
    if (!period) return;
    payables = await api.listPayables(period.id);
    renderPeriodSummary();
    renderCurrentUser();
    renderHistory();
    renderParticipantsInfo();
    renderChartsIfVisible();
  }

  // ---------- Actions ----------
  async function handleCalculate(e) {
    e.preventDefault();
    setError("err-calcNickname", "");
    setError("err-calcGeneral", "");

    if (!period) {
      setError("err-calcGeneral", "No period is loaded. Please go back and select a period.");
      return;
    }

    const nickname = $("calcNickname").value.trim();
    if (!nickname) {
      setError("err-calcNickname", "Please select your nickname.");
      return;
    }
    const participant = period.participants.find((p) => p.nickname === nickname);
    if (!participant) {
      setError("err-calcNickname", "This nickname does not belong to this period.");
      return;
    }

    const btn = $("btnCalculate");
    setButtonLoading(btn, true, "Calculating...");

    try {
      const result = await api.calculate(period.id, nickname);
      lastCalculation = result;

      // Refresh payables from DB so charts/history reflect the real saved state.
      payables = await api.listPayables(period.id);

      renderPeriodSummary();
      renderNicknameOptions();
      $("calcNickname").value = nickname;
      renderCurrentUser();
      renderHistory();
      renderParticipantsInfo();
      renderChartsIfVisible();

      showResultModal(result);
      showToast("Calculation saved successfully.", "success");
    } catch (err) {
      console.error(err);
      setError("err-calcGeneral", err.message || "Could not calculate the payable amount.");
      showToast(err.message || "Calculation failed.", "error");
    } finally {
      setButtonLoading(btn, false);
    }
  }

  function showResultModal(result) {
    const modal = $("resultModal");
    const amountEl = $("modalAmount");
    const messageEl = $("modalMessage");
    const detailsEl = $("modalDetails");

    amountEl.textContent = formatMoney(result.final_payable);
    // Color the amount
    amountEl.classList.toggle("amount-negative", Number(result.final_payable) < 0);
    amountEl.classList.toggle("amount-positive", Number(result.final_payable) >= 0);

    if (Number(result.final_payable) < 0) {
      messageEl.textContent = `You have a negative balance. You should receive ₹${formatMoney(Math.abs(Number(result.final_payable)))} back (based on what you already spent).`;
    } else {
      messageEl.textContent = "This amount has been saved for this period.";
    }

    detailsEl.innerHTML = `
      <div class="modal-detail-row"><span>Nickname</span><strong>${escapeHtml(result.nickname)}</strong></div>
      <div class="modal-detail-row"><span>Present</span><strong>${escapeHtml(result.present_display)} (${formatPresentFromUnits(result.present_meal_units).days}d ${formatPresentFromUnits(result.present_meal_units).meals}m)</strong></div>
      <div class="modal-detail-row"><span>Your share</span><strong>₹${formatMoney(result.individual_share)}</strong></div>
      <div class="modal-detail-row"><span>Already spent</span><strong>₹${formatMoney(result.already_spent)}</strong></div>
      <div class="modal-detail-row"><span>Kaku's total expense</span><strong>₹${formatMoney(result.kaku_total_expense)}</strong></div>
      <div class="modal-detail-row modal-detail-row-total"><span>Final payable</span><strong class="${Number(result.final_payable) < 0 ? "text-positive" : ""}">${formatSignedMoney(result.final_payable)}</strong></div>
    `;

    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
  }

  function closeModal() {
    const modal = $("resultModal");
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("modal-open");
  }

  // ---------- Navigation / sidebar ----------
  function switchPanel(panelId) {
    document.querySelectorAll(".nav-item[data-panel]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.panel === panelId);
    });
    document.querySelectorAll(".panel").forEach((panel) => {
      panel.classList.toggle("is-active", panel.id === panelId);
    });

    // Refresh charts only once their panel is visible; Chart.js cannot measure hidden canvases.
    if (panelId === "panel-current") {
      renderChartsIfVisible();
    } else if (panelId === "panel-history") {
      refreshPayablesAndRender().catch((e) => console.error(e));
    } else if (panelId === "panel-participants") {
      refreshPayablesAndRender().catch((e) => console.error(e));
    } else if (panelId === "panel-periods") {
      loadPeriodsList().catch((e) => console.error(e));
    }

    closeSidebar();
  }

  function openSidebar() {
    $("sidebar").classList.add("is-open");
    $("sidebarOverlay").classList.add("is-open");
  }
  function closeSidebar() {
    $("sidebar").classList.remove("is-open");
    $("sidebarOverlay").classList.remove("is-open");
  }

  // ---------- Previous periods ----------
  async function loadPeriodsList() {
    const container = $("periodList");
    container.innerHTML = '<div class="table-empty">Loading periods...</div>';
    try {
      const periods = await api.listPeriods();
      if (!periods || periods.length === 0) {
        container.innerHTML = '<div class="table-empty">No periods found yet.</div>';
        return;
      }
      container.innerHTML = periods.map((p) => {
        const isCurrent = period && p.id === period.id;
        const name = p.period_name || `${formatDateDisplay(p.start_date)} - ${formatDateDisplay(p.end_date)}`;
        return `
          <div class="period-item ${isCurrent ? "is-current" : ""}">
            <div class="period-item-main">
              <div class="period-item-title">
                <span class="period-range">${escapeHtml(name)}</span>
                ${isCurrent ? '<span class="badge badge-success badge-sm">Current</span>' : ""}
              </div>
              <p class="period-item-meta" style="margin-bottom:4px;">
                <span>${escapeHtml(formatDateDisplay(p.start_date))} - ${escapeHtml(formatDateDisplay(p.end_date))}</span>
              </p>
              <div class="period-item-meta">
                <span>${p.total_days} day${p.total_days === 1 ? "" : "s"}</span>
                <span class="meta-dot">•</span>
                <span>${p.participant_count} participant${p.participant_count === 1 ? "" : "s"}</span>
                <span class="meta-dot">•</span>
                <span>${p.calculated_count} calculated</span>
                <span class="meta-dot">•</span>
                <span>Kaku: ₹${formatMoney(p.kaku_total_expense)}</span>
              </div>
            </div>
            <div class="period-item-actions">
              <button class="btn btn-secondary btn-sm" data-open-period="${p.id}" data-start="${escapeHtml(p.start_date)}" data-end="${escapeHtml(p.end_date)}">
                ${isCurrent ? "Reload" : "Open"}
              </button>
            </div>
          </div>
        `;
      }).join("");

      container.querySelectorAll("[data-open-period]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const pid = Number(btn.getAttribute("data-open-period"));
          if (!pid) return;
          await openPeriodById(pid);
        });
      });
    } catch (err) {
      console.error(err);
      container.innerHTML = `<div class="table-empty text-danger">Could not load periods: ${escapeHtml(err.message || "Unknown error")}</div>`;
    }
  }

  async function openPeriodById(periodId) {
    showPageLoading(true);
    try {
      await loadPeriod(periodId);
      // When switching periods, keep nickname only if it exists in that period.
      const storedNick = sessionStorage.getItem("foodledger_nickname");
      if (storedNick && period.participants.some((p) => p.nickname === storedNick)) {
        selectedNickname = storedNick;
      } else {
        selectedNickname = period.participants.length > 0 ? period.participants[0].nickname : null;
      }
      lastCalculation = null;
      // Update URL without reload
      const url = new URL(window.location.href);
      url.searchParams.set("period_id", String(period.id));
      if (selectedNickname) url.searchParams.set("nickname", selectedNickname);
      else url.searchParams.delete("nickname");
      window.history.replaceState({}, "", url.toString());
      sessionStorage.setItem("foodledger_period_id", String(period.id));
      if (selectedNickname) sessionStorage.setItem("foodledger_nickname", selectedNickname);
      sessionStorage.setItem("foodledger_period_range", JSON.stringify({ start: period.start_date, end: period.end_date }));

      renderAll();
      switchPanel("panel-current");
      showToast("Period loaded.", "success");
    } catch (err) {
      console.error(err);
      showToast(err.message || "Could not load the selected period.", "error");
    } finally {
      showPageLoading(false);
    }
  }
  // ---------- Init ----------
  async function init() {
    // Wire UI events first
    $("calcForm").addEventListener("submit", handleCalculate);
    $("calcNickname").addEventListener("change", (e) => {
      selectedNickname = e.target.value || null;
      setError("err-calcNickname", "");
      if (selectedNickname) sessionStorage.setItem("foodledger_nickname", selectedNickname);
      // Reset lastCalculation display when switching users (but keep it cached)
      renderCurrentUser();
    });

    $("btnRefreshCharts").addEventListener("click", () => {
      refreshPayablesAndRender().then(() => showToast("Charts refreshed.", "success")).catch((e) => showToast(e.message, "error"));
    });
    $("btnRefreshHistory").addEventListener("click", () => {
      refreshPayablesAndRender().then(() => showToast("History refreshed.", "success")).catch((e) => showToast(e.message, "error"));
    });
    $("btnRefreshPeriods").addEventListener("click", () => {
      loadPeriodsList().then(() => showToast("Periods refreshed.", "success")).catch((e) => showToast(e.message, "error"));
    });

    // Sidebar / nav
    $("btnSidebarOpen").addEventListener("click", openSidebar);
    $("btnSidebarClose").addEventListener("click", closeSidebar);
    $("sidebarOverlay").addEventListener("click", closeSidebar);
    document.querySelectorAll(".nav-item[data-panel]").forEach((btn) => {
      btn.addEventListener("click", () => switchPanel(btn.dataset.panel));
    });

    // Modal
    $("btnCloseModal").addEventListener("click", closeModal);
    $("btnModalDone").addEventListener("click", closeModal);
    $("resultModal").addEventListener("click", (e) => {
      if (e.target === $("resultModal")) closeModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeModal();
    });

    // Determine which period to load
    const periodIdParam = getQueryParam("period_id");
    const nicknameParam = getQueryParam("nickname");
    const storedPeriodId = sessionStorage.getItem("foodledger_period_id");
    const storedNickname = sessionStorage.getItem("foodledger_nickname");

    const periodId = periodIdParam ? Number(periodIdParam) : (storedPeriodId ? Number(storedPeriodId) : null);
    const nickname = nicknameParam || storedNickname || null;

    if (!periodId || !Number.isFinite(periodId)) {
      showPageLoading(false);
      showToast("No period selected. Redirecting to setup...", "error");
      setTimeout(() => { window.location.href = "/"; }, 900);
      return;
    }

    showPageLoading(true);
    try {
      await loadPeriod(periodId);

      // Determine selected nickname
      if (nickname && period.participants.some((p) => p.nickname === nickname)) {
        selectedNickname = nickname;
      } else if (period.participants.length > 0) {
        // Don't guess silently if a nickname was provided but invalid
        if (nickname) {
          showToast("The nickname from the link was not found in this period. Please select your nickname.", "error");
        }
        // For history/open flows (no nickname), preselect the first participant for convenience.
        selectedNickname = nickname ? null : period.participants[0].nickname;
      } else {
        selectedNickname = null;
      }

      // Persist
      sessionStorage.setItem("foodledger_period_id", String(period.id));
      if (selectedNickname) sessionStorage.setItem("foodledger_nickname", selectedNickname);

      renderAll();

      // If we landed with a nickname, preselect it.
      if (selectedNickname) {
        $("calcNickname").value = selectedNickname;
        renderCurrentUser();
      }

      // If there was no nickname in URL but we have one selected, reflect in URL
      if (selectedNickname) {
        const url = new URL(window.location.href);
        url.searchParams.set("period_id", String(period.id));
        url.searchParams.set("nickname", selectedNickname);
        window.history.replaceState({}, "", url.toString());
      }
    } catch (err) {
      console.error(err);
      showToast(err.message || "Could not load the period.", "error");
      // Show a friendly inline error state
      $("sumDateRange").textContent = "Could not load period";
      $("calcStatusPill").innerHTML = '<span class="status-pill status-pill-pending">Load failed</span>';
      setError("err-calcGeneral", err.message || "Could not load period data. Make sure the backend is running and the period exists.");
    } finally {
      showPageLoading(false);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
