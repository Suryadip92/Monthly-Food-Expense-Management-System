/**
 * FoodLedger charts module.
 * Renders a bar chart and a doughnut chart from submitted payable records.
 * - Only participants with submitted calculations are shown.
 * - Negative values are shown in the bar chart but excluded from the pie chart
 *   (a pie slice cannot represent a negative contribution).
 */
(function () {
  const palette = [
    "#2EAF7D", "#4F8DF7", "#F2A93B", "#E76F6F", "#7C6AE6",
    "#2BB8C4", "#E07BA5", "#8BC34A", "#FF8A65", "#5C7CFA",
    "#26A69A", "#AB47BC"
  ];

  let barChart = null;
  let pieChart = null;
  let lastRenderedSnapshot = null;

  function colorFor(index) {
    return palette[index % palette.length];
  }

  function rgba(hex, alpha) {
    const clean = hex.replace("#", "");
    const bigint = parseInt(clean, 16);
    const r = (bigint >> 16) & 255;
    const g = (bigint >> 8) & 255;
    const b = bigint & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function formatMoney(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return "₹0.00";
    return num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function formatSignedMoney(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return "₹0.00";
    const sign = num < 0 ? "-" : "";
    return `${sign}₹${formatMoney(Math.abs(num))}`;
  }

  function buildTooltipLabel(context, records) {
    // context.dataIndex maps to our records array for that chart
    const record = records[context.dataIndex];
    if (!record) return context.label || "";
    return record.nickname;
  }

  function buildTooltipAfterBody(contextItems, records) {
    const item = contextItems[0];
    if (!item) return "";
    const record = records[item.dataIndex];
    if (!record) return "";
    const lines = [
      `Present: ${record.present_display} (${record.present_days}d ${record.present_meals}m)`,
      `Final payable: ${formatSignedMoney(record.final_payable)}`,
      `Already spent: ₹${formatMoney(record.already_spent)}`,
    ];
    return lines.join("\n");
  }

  function destroyIfExists(chart) {
    if (chart && typeof chart.destroy === "function") {
      chart.destroy();
    }
  }

  function showEmptyState(canvasId, emptyId, show) {
    const canvas = document.getElementById(canvasId);
    const empty = document.getElementById(emptyId);
    if (canvas) canvas.style.display = show ? "none" : "block";
    if (empty) empty.classList.toggle("hidden", !show);
  }

  function renderBar(records) {
    const canvas = document.getElementById("barChart");
    if (!canvas) return;
    destroyIfExists(barChart);

    if (!records || records.length === 0) {
      showEmptyState("barChart", "barEmpty", true);
      barChart = null;
      return;
    }
    showEmptyState("barChart", "barEmpty", false);

    const labels = records.map((r) => r.nickname);
    const values = records.map((r) => Number(r.final_payable));
    const colors = records.map((_, i) => colorFor(i));
    const bg = colors.map((c) => rgba(c, 0.82));
    const border = colors.map((c) => rgba(c, 1));

    barChart = new Chart(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: "Final payable (₹)",
            data: values,
            backgroundColor: bg,
            borderColor: border,
            borderWidth: 1.5,
            borderRadius: 8,
            borderSkipped: false,
            maxBarThickness: 64,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 300 },
        resizeDelay: 100,
        interaction: { mode: "nearest", intersect: false, axis: "x" },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "#1f2937",
            padding: 12,
            cornerRadius: 10,
            displayColors: true,
            caretSize: 6,
            callbacks: {
              title(items) {
                if (!items.length) return "";
                return buildTooltipLabel(items[0], records);
              },
              label(item) {
                return ` Final payable: ${formatSignedMoney(item.parsed.y)}`;
              },
              afterBody(items) {
                return "\n" + buildTooltipAfterBody(items, records);
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: "#5f6b7a", font: { family: "Manrope", size: 12 } },
            border: { color: "#e6ece8" },
          },
          y: {
            beginAtZero: true,
            grid: { color: "#edf2ef", drawBorder: false },
            ticks: {
              color: "#5f6b7a",
              font: { family: "Manrope", size: 12 },
              callback(value) {
                return "₹" + Number(value).toLocaleString("en-IN");
              },
            },
            border: { display: false },
          },
        },
      },
    });
  }

  function renderPie(allRecords) {
    const canvas = document.getElementById("pieChart");
    const note = document.getElementById("pieNote");
    if (!canvas) return;
    destroyIfExists(pieChart);

    const records = (allRecords || []).filter((r) => Number(r.final_payable) > 0);
    const excluded = (allRecords || []).filter((r) => Number(r.final_payable) <= 0);

    if (!records || records.length === 0) {
      showEmptyState("pieChart", "pieEmpty", true);
      if (note) {
        note.textContent = excluded.length > 0
          ? `Note: ${excluded.length} participant(s) with zero/negative balance are not shown in the pie chart but are visible in the bar chart and records.`
          : "";
        note.classList.toggle("hidden", excluded.length === 0);
      }
      pieChart = null;
      return;
    }
    showEmptyState("pieChart", "pieEmpty", false);

    const labels = records.map((r) => r.nickname);
    const values = records.map((r) => Number(r.final_payable));
    const colors = records.map((_, i) => colorFor(i));
    const bg = colors.map((c) => rgba(c, 0.86));
    const border = colors.map(() => "#ffffff");

    if (note) {
      if (excluded.length > 0) {
        const names = excluded.map((r) => `${r.nickname} (${formatSignedMoney(r.final_payable)})`).join(", ");
        note.textContent = `Not shown in pie (zero/negative): ${names}. They remain visible in the bar chart and records.`;
        note.classList.remove("hidden");
      } else {
        note.textContent = "";
        note.classList.add("hidden");
      }
    }

    pieChart = new Chart(canvas, {
      type: "doughnut",
      data: {
        labels,
        datasets: [
          {
            data: values,
            backgroundColor: bg,
            borderColor: border,
            borderWidth: 3,
            hoverOffset: 8,
            spacing: 2,
            radius: "92%",
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "62%",
        animation: { duration: 300 },
        resizeDelay: 100,
        interaction: { mode: "nearest", intersect: true },
        plugins: {
          legend: {
            position: "bottom",
            labels: {
              usePointStyle: true,
              pointStyle: "circle",
              padding: 14,
              boxWidth: 10,
              boxHeight: 10,
              color: "#44505d",
              font: { family: "Manrope", size: 12, weight: "500" },
            },
          },
          tooltip: {
            backgroundColor: "#1f2937",
            padding: 12,
            cornerRadius: 10,
            caretSize: 6,
            callbacks: {
              title(items) {
                if (!items.length) return "";
                return buildTooltipLabel(items[0], records);
              },
              label(item) {
                const total = item.dataset.data.reduce((a, b) => a + Number(b), 0);
                const val = Number(item.parsed);
                const pct = total > 0 ? ((val / total) * 100).toFixed(1) : "0.0";
                return ` Payable: ${formatSignedMoney(val)} (${pct}%)`;
              },
              afterBody(items) {
                return "\n" + buildTooltipAfterBody(items, records);
              },
            },
          },
        },
      },
    });
  }

  function render(records) {
    // Sort by nickname for stable display
    const sorted = [...(records || [])].sort((a, b) => a.nickname.localeCompare(b.nickname));
    const snapshot = JSON.stringify(sorted);
    if (snapshot === lastRenderedSnapshot) return;

    renderBar(sorted);
    renderPie(sorted);
    lastRenderedSnapshot = snapshot;
  }

  function destroy() {
    destroyIfExists(barChart);
    destroyIfExists(pieChart);
    barChart = null;
    pieChart = null;
    lastRenderedSnapshot = null;
  }

  window.FoodLedgerCharts = { render, destroy };
})();
