/**
 * FoodLedger API client.
 * Uses same-origin /api by default (works when served by FastAPI).
 * If opened from a different origin (e.g. Live Server), falls back to localhost:8000.
 */
(function () {
  const DEFAULT_API_BASE = "http://127.0.0.1:8000/api";

  function detectApiBase() {
    // Allow explicit override.
    if (window.FOODLEDGER_API_BASE) return window.FOODLEDGER_API_BASE.replace(/\/$/, "");

    const { protocol, hostname, port, origin } = window.location;

    // Served by FastAPI (same origin) or any http origin that also hosts /api.
    if (protocol === "http:" || protocol === "https:") {
      // Supported FastAPI dev ports / same-origin deployment.
      if (port === "8000" || port === "8001" || port === "" || port === "80" || port === "443") {
        return origin + "/api";
      }
      // For other dev servers (e.g. Live Server 5500), assume backend on 8000.
      return `${protocol}//${hostname}:8000/api`;
    }

    // file:// fallback
    return DEFAULT_API_BASE;
  }

  const API_BASE = detectApiBase();

  class ApiError extends Error {
    constructor(message, status, payload) {
      super(message);
      this.name = "ApiError";
      this.status = status;
      this.payload = payload;
    }
  }

  async function request(path, options = {}) {
    const url = API_BASE + path;
    const opts = {
      headers: { "Accept": "application/json", ...(options.body ? { "Content-Type": "application/json" } : {}) },
      ...options,
    };

    let res;
    try {
      res = await fetch(url, opts);
    } catch (err) {
      throw new ApiError(
        "Could not connect to the FoodLedger server. Make sure the FastAPI backend is running.",
        0,
        null
      );
    }

    const contentType = res.headers.get("content-type") || "";
    const isJson = contentType.includes("application/json");
    const data = isJson ? await res.json().catch(() => null) : await res.text().catch(() => null);

    if (!res.ok) {
      let message = "Something went wrong. Please try again.";
      if (data && typeof data === "object") {
        // FastAPI HTTPException detail or validation errors.
        if (typeof data.detail === "string") {
          message = data.detail;
        } else if (Array.isArray(data.detail)) {
          // Pydantic validation error list
          message = data.detail.map((d) => d.msg || JSON.stringify(d)).join(" ");
        } else if (data.message) {
          message = data.message;
        }
      } else if (typeof data === "string" && data.trim()) {
        message = data.slice(0, 200);
      }
      throw new ApiError(message, res.status, data);
    }

    return data;
  }

  const api = {
    base: API_BASE,

    health() {
      return request("/health");
    },

    lookupPeriod(startDate, endDate) {
      const params = new URLSearchParams({ start_date: startDate, end_date: endDate });
      return request(`/periods/lookup?${params.toString()}`);
    },

    createPeriod(payload) {
      return request("/periods", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },

    listPeriods() {
      return request("/periods");
    },

    getPeriod(periodId) {
      return request(`/periods/${encodeURIComponent(periodId)}`);
    },

    getPeriodDetails(periodId) {
      return request(`/periods/${encodeURIComponent(periodId)}/details`);
    },

    renamePeriod(periodId, periodName) {
      return request(`/periods/${encodeURIComponent(periodId)}`, {
        method: "PATCH",
        body: JSON.stringify({ period_name: periodName }),
      });
    },

    getGlobalPasswordStatus() {
      return request("/global-password/status");
    },

    setupGlobalPassword(payload) {
      return request("/global-password/setup", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },

    changeGlobalPassword(payload) {
      return request("/global-password/change", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },

    verifyGlobalPassword(password) {
      return request("/global-password/verify", {
        method: "POST",
        body: JSON.stringify({ password }),
      });
    },

    viewGlobalPassword(payload) {
      return request("/global-password/view", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },

    deletePeriod(periodId, password) {
      return request(`/periods/${encodeURIComponent(periodId)}`, {
        method: "DELETE",
        body: JSON.stringify(password ? { password } : {}),
      });
    },

    listParticipants(periodId) {
      return request(`/periods/${encodeURIComponent(periodId)}/participants`);
    },

    getParticipantByNickname(periodId, nickname) {
      return request(`/periods/${encodeURIComponent(periodId)}/participants/by-nickname/${encodeURIComponent(nickname)}`);
    },

    calculate(periodId, nickname) {
      return request(`/periods/${encodeURIComponent(periodId)}/calculate`, {
        method: "POST",
        body: JSON.stringify({ nickname }),
      });
    },

    listPayables(periodId) {
      return request(`/periods/${encodeURIComponent(periodId)}/payables`);
    },

    listHistory(periodId) {
      return request(`/periods/${encodeURIComponent(periodId)}/history`);
    },

    // ---------- Egg Management ----------
    listEggPeriods() {
      return request("/egg-periods");
    },
    getEggPeriod(periodId) {
      return request(`/egg-periods/${encodeURIComponent(periodId)}`);
    },
    createEggPeriod(payload) {
      return request("/egg-periods", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    updateEggPeriod(periodId, payload) {
      return request(`/egg-periods/${encodeURIComponent(periodId)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
    },
    renameEggPeriod(periodId, periodName) {
      return request(`/egg-periods/${encodeURIComponent(periodId)}`, {
        method: "PATCH",
        body: JSON.stringify({ period_name: periodName }),
      });
    },
    deleteEggPeriod(periodId, password) {
      return request(`/egg-periods/${encodeURIComponent(periodId)}`, {
        method: "DELETE",
        body: JSON.stringify(password ? { password } : {}),
      });
    },
    calculateEggPeriod(periodId) {
      return request(`/egg-periods/${encodeURIComponent(periodId)}/calculate`, {
        method: "POST",
      });
    },

    // ---------- Shared Notes ----------
    listNotes() {
      return request("/notes");
    },
    createNote(payload = {}) {
      return request("/notes", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    getNote(noteId) {
      return request(`/notes/${encodeURIComponent(noteId)}`);
    },
    updateNote(noteId, payload) {
      return request(`/notes/${encodeURIComponent(noteId)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
    },
    deleteNote(noteId) {
      return request(`/notes/${encodeURIComponent(noteId)}`, {
        method: "DELETE",
      });
    },
  };

  window.FoodLedgerApi = api;
  window.FoodLedgerApiError = ApiError;
})();
