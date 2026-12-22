(() => {
  "use strict";

  const MONTH_NAMES = [
    "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
    "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
  ];
  const MONTH_SHORT = [
    "Ene", "Feb", "Mar", "Abr", "May", "Jun",
    "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"
  ];

  const CYAN = "#2CBCD4";
  const BLUE = "#072ECA";
  const CYAN_DIM = "rgba(44, 188, 212, 0.28)";
  const DONUT_COLORS = ["#072ECA", "#2CBCD4", "#10B981", "#F59E0B", "#8B5CF6"];

  const fmtInt = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 0 });

  const state = {
    dims: { tipos: [], auditores: [], prestaciones: [] },
    rows: [], // [anio, mes, tipoIdx, audIdx, prestIdx, atenciones, ym]
    years: [],
    minYm: "",
    maxYm: "",
    defaultFromYm: "",
    defaultToYm: "",
    granularity: "month",
    audLimit: 15,
    filters: {
      tipo: new Set(),
      auditor: new Set(),
      ymFrom: "",
      ymTo: "",
      chartPeriod: null,
      chartTipo: null,
      chartAuditor: null,
      chartPrest: null
    },
    charts: {}
  };

  function escapeHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function truncateLabel(s, maxLen) {
    const t = String(s || "");
    return t.length > maxLen ? t.slice(0, maxLen - 1) + "…" : t;
  }

  function formatCompact(v) {
    const n = Number(v) || 0;
    if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + "M";
    if (n >= 1_000) return (n / 1_000).toFixed(1) + "K";
    return fmtInt.format(n);
  }

  /* ============ SLICERS ============ */
  function setupDropdown(key, items, allLabel) {
    const listEl = document.getElementById(`list-${key}`);
    const allCb = document.getElementById(`all-${key}`);
    const searchEl = document.getElementById(`search-${key}`);
    const sorted = [...items].sort((a, b) => a.localeCompare(b, "es"));

    function draw(q = "") {
      const ql = q.trim().toLowerCase();
      const visible = ql ? sorted.filter((x) => x.toLowerCase().includes(ql)) : sorted;
      listEl.innerHTML = visible
        .map((opt) => {
          const checked = state.filters[key].has(opt) ? "checked" : "";
          return `
            <label class="slicer-option">
              <input type="checkbox" value="${escapeHtml(opt)}" ${checked} />
              <span>${escapeHtml(opt)}</span>
            </label>
          `;
        })
        .join("");

      listEl.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
        cb.addEventListener("change", () => {
          if (cb.checked) state.filters[key].add(cb.value);
          else state.filters[key].delete(cb.value);
          syncHeader(key, items.length, allLabel);
          updateDashboard();
        });
      });
    }

    allCb.addEventListener("change", () => {
      if (allCb.checked) state.filters[key] = new Set(items);
      else state.filters[key].clear();
      draw(searchEl ? searchEl.value : "");
      syncHeader(key, items.length, allLabel);
      updateDashboard();
    });

    if (searchEl) searchEl.addEventListener("input", () => draw(searchEl.value));

    draw();
    syncHeader(key, items.length, allLabel);
  }

  function syncHeader(key, total, allLabel) {
    const valEl = document.getElementById(`value-${key}`);
    const allCb = document.getElementById(`all-${key}`);
    const sel = state.filters[key].size;
    allCb.checked = sel === total && total > 0;
    allCb.indeterminate = sel > 0 && sel < total;
    if (sel === total) valEl.textContent = allLabel;
    else if (sel === 0) valEl.textContent = "Ninguno";
    else if (sel === 1) valEl.textContent = Array.from(state.filters[key])[0];
    else valEl.textContent = `${sel} seleccionados`;
  }

  function setupPopovers() {
    ["tipo", "auditor"].forEach((key) => {
      const trigger = document.getElementById(`trigger-${key}`);
      const popover = document.getElementById(`popover-${key}`);
      const card = trigger.closest(".slicer-card");
      trigger.addEventListener("click", (e) => {
        e.stopPropagation();
        const isOpen = !popover.classList.contains("hidden");
        closeAllPopovers();
        if (!isOpen) {
          popover.classList.remove("hidden");
          if (card) card.classList.add("is-open");
          trigger.setAttribute("aria-expanded", "true");
          const s = document.getElementById(`search-${key}`);
          if (s) s.focus();
        }
      });
      popover.addEventListener("click", (e) => e.stopPropagation());
    });
    document.addEventListener("click", closeAllPopovers);
  }

  function closeAllPopovers() {
    document.querySelectorAll(".slicer-popover").forEach((p) => p.classList.add("hidden"));
    document.querySelectorAll(".slicer-card.is-open").forEach((c) => c.classList.remove("is-open"));
    document.querySelectorAll(".slicer-trigger").forEach((t) => t.setAttribute("aria-expanded", "false"));
  }

  function setupPeriodControls() {
    const fromEl = document.getElementById("month-from");
    const toEl = document.getElementById("month-to");
    const pillsWrap = document.getElementById("year-pills");

    fromEl.min = state.minYm;
    fromEl.max = state.maxYm;
    toEl.min = state.minYm;
    toEl.max = state.maxYm;
    fromEl.value = state.filters.ymFrom;
    toEl.value = state.filters.ymTo;

    function highlightYearPills() {
      pillsWrap.querySelectorAll(".year-pill").forEach((btn) => {
        const yr = btn.dataset.year;
        let isMatch = false;
        if (yr === "ALL") {
          isMatch = state.filters.ymFrom === state.minYm && state.filters.ymTo === state.maxYm;
        } else {
          isMatch = state.filters.ymFrom === `${yr}-01` && state.filters.ymTo === `${yr}-12`;
        }
        btn.classList.toggle("active", isMatch);
      });
    }

    const pillYears = [...state.years].reverse();
    pillsWrap.innerHTML =
      pillYears.map((y) => `<button type="button" class="year-pill" data-year="${y}">${y}</button>`).join("") +
      `<button type="button" class="year-pill" data-year="ALL">Todo</button>`;

    pillsWrap.querySelectorAll(".year-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        const yr = btn.dataset.year;
        if (yr === "ALL") {
          state.filters.ymFrom = state.minYm;
          state.filters.ymTo = state.maxYm;
        } else {
          state.filters.ymFrom = `${yr}-01`;
          state.filters.ymTo = `${yr}-12`;
        }
        fromEl.value = state.filters.ymFrom;
        toEl.value = state.filters.ymTo;
        state.filters.chartPeriod = null;
        highlightYearPills();
        updateDashboard();
      });
    });

    fromEl.addEventListener("change", () => {
      state.filters.ymFrom = fromEl.value || state.minYm;
      if (state.filters.ymFrom > state.filters.ymTo) {
        state.filters.ymTo = state.filters.ymFrom;
        toEl.value = state.filters.ymTo;
      }
      highlightYearPills();
      updateDashboard();
    });

    toEl.addEventListener("change", () => {
      state.filters.ymTo = toEl.value || state.maxYm;
      if (state.filters.ymTo < state.filters.ymFrom) {
        state.filters.ymFrom = state.filters.ymTo;
        fromEl.value = state.filters.ymFrom;
      }
      highlightYearPills();
      updateDashboard();
    });

    state.syncPeriodUI = () => {
      fromEl.value = state.filters.ymFrom;
      toEl.value = state.filters.ymTo;
      highlightYearPills();
    };
    highlightYearPills();
  }

  /* ============ FILTERING ============ */
  function getFiltered(excludeChart = null) {
    const f = state.filters;
    const { tipos, auditores, prestaciones } = state.dims;
    return state.rows.filter((r) => {
      if (f.ymFrom && r.ym < f.ymFrom) return false;
      if (f.ymTo && r.ym > f.ymTo) return false;

      const t = tipos[r.t];
      const a = auditores[r.a];
      const p = prestaciones[r.p];

      if (!f.tipo.has(t)) return false;
      if (!f.auditor.has(a)) return false;

      if (f.chartTipo && excludeChart !== "tipo" && t !== f.chartTipo) return false;
      if (f.chartAuditor && excludeChart !== "auditor" && a !== f.chartAuditor) return false;
      if (f.chartPrest && excludeChart !== "prest" && p !== f.chartPrest) return false;
      if (f.chartPeriod && excludeChart !== "period") {
        const pk = state.granularity === "year" ? String(r.y) : r.ym;
        if (pk !== f.chartPeriod) return false;
      }
      return true;
    });
  }

  function hasActiveFilters() {
    const f = state.filters;
    return (
      f.tipo.size !== state.dims.tipos.length ||
      f.auditor.size !== state.dims.auditores.length ||
      f.ymFrom !== state.defaultFromYm ||
      f.ymTo !== state.defaultToYm ||
      Boolean(f.chartPeriod || f.chartTipo || f.chartAuditor || f.chartPrest)
    );
  }

  function resetFilters() {
    state.filters.tipo = new Set(state.dims.tipos);
    state.filters.auditor = new Set(state.dims.auditores);
    state.filters.ymFrom = state.defaultFromYm;
    state.filters.ymTo = state.defaultToYm;
    state.filters.chartPeriod = null;
    state.filters.chartTipo = null;
    state.filters.chartAuditor = null;
    state.filters.chartPrest = null;

    ["tipo", "auditor"].forEach((k) => {
      document.querySelectorAll(`#list-${k} input[type="checkbox"]`).forEach((cb) => (cb.checked = true));
    });
    const sa = document.getElementById("search-auditor");
    if (sa) sa.value = "";
    syncHeader("tipo", state.dims.tipos.length, "Todos");
    syncHeader("auditor", state.dims.auditores.length, "Todos");
    if (state.syncPeriodUI) state.syncPeriodUI();
    updateDashboard();
  }

  /* ============ RENDER ============ */
  function renderKPIs(rows) {
    let total = 0;
    const audSet = new Set();
    const prestSet = new Set();
    const ymSet = new Set();

    for (const r of rows) {
      total += r.cnt;
      audSet.add(r.a);
      prestSet.add(r.p);
      ymSet.add(r.ym);
    }
    const prom = ymSet.size ? Math.round(total / ymSet.size) : 0;

    document.getElementById("kpi-atenciones").textContent = fmtInt.format(total);
    document.getElementById("kpi-auditores").textContent = fmtInt.format(audSet.size);
    document.getElementById("kpi-prestaciones").textContent = fmtInt.format(prestSet.size);
    document.getElementById("kpi-promedio").textContent = fmtInt.format(prom);
  }

  function initCharts() {
    state.charts.trend = echarts.init(document.getElementById("chart-aud-trend"));
    state.charts.tipo = echarts.init(document.getElementById("chart-aud-tipo"));
    state.charts.auditor = echarts.init(document.getElementById("chart-aud-auditor"));
    state.charts.prest = echarts.init(document.getElementById("chart-aud-prestacion"));

    state.charts.trend.on("click", (p) => {
      const k = p?.data?.periodKey;
      if (!k) return;
      state.filters.chartPeriod = state.filters.chartPeriod === k ? null : k;
      updateDashboard();
    });
    state.charts.tipo.on("click", (p) => {
      if (!p?.name) return;
      state.filters.chartTipo = state.filters.chartTipo === p.name ? null : p.name;
      updateDashboard();
    });
    state.charts.auditor.on("click", (p) => {
      const name = p?.data?.fullName;
      if (!name) return;
      state.filters.chartAuditor = state.filters.chartAuditor === name ? null : name;
      updateDashboard();
    });
    state.charts.prest.on("click", (p) => {
      const name = p?.data?.fullName;
      if (!name) return;
      state.filters.chartPrest = state.filters.chartPrest === name ? null : name;
      updateDashboard();
    });

    window.addEventListener("resize", () => {
      Object.values(state.charts).forEach((c) => c && c.resize());
    });
  }

  function renderTrend() {
    const rows = getFiltered("period");
    const byP = new Map();
    for (const r of rows) {
      const k = state.granularity === "year" ? String(r.y) : r.ym;
      byP.set(k, (byP.get(k) || 0) + r.cnt);
    }
    const keys = Array.from(byP.keys()).sort();
    const labels = keys.map((k) => {
      if (state.granularity === "year") return k;
      const [y, m] = k.split("-");
      return `${MONTH_SHORT[parseInt(m, 10) - 1]}\n${y}`;
    });

    const active = state.filters.chartPeriod;
    const data = keys.map((k) => ({
      value: byP.get(k),
      periodKey: k,
      itemStyle: { color: active ? (active === k ? BLUE : CYAN_DIM) : BLUE }
    }));

    state.charts.trend.setOption({
      animationDuration: 300,
      grid: { top: 28, right: 20, bottom: 36, left: 56 },
      tooltip: {
        trigger: "axis",
        formatter: (items) => {
          const it = items[0];
          if (!it) return "";
          let title = it.data.periodKey;
          if (state.granularity === "month") {
            const [y, m] = title.split("-");
            title = `${MONTH_NAMES[parseInt(m, 10) - 1]} ${y}`;
          }
          return `<div style="font-weight:700;color:${BLUE}">${escapeHtml(title)}</div>
                  <div>Atenciones Plataforma: <b>${fmtInt.format(it.value)}</b></div>`;
        }
      },
      xAxis: {
        type: "category",
        data: labels,
        axisLine: { lineStyle: { color: "#cbd5e1" } },
        axisTick: { show: false },
        axisLabel: { fontSize: 10.5, color: "#334155" }
      },
      yAxis: {
        type: "value",
        splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
        axisLabel: { fontSize: 10, color: "#64748b", formatter: (v) => formatCompact(v) }
      },
      series: [
        {
          type: "line",
          smooth: 0.25,
          symbol: "circle",
          symbolSize: 8,
          lineStyle: { width: 3, color: CYAN },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: "rgba(44, 188, 212, 0.35)" },
              { offset: 1, color: "rgba(44, 188, 212, 0.03)" }
            ])
          },
          label: {
            show: true,
            position: "top",
            fontSize: 10,
            fontWeight: 600,
            color: "#1e293b",
            formatter: (p) => formatCompact(p.value)
          },
          data
        }
      ]
    }, true);
  }

  function renderTipo() {
    const rows = getFiltered("tipo");
    const byT = new Map();
    for (const r of rows) {
      const name = state.dims.tipos[r.t];
      byT.set(name, (byT.get(name) || 0) + r.cnt);
    }
    const active = state.filters.chartTipo;
    const data = Array.from(byT.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, val], i) => ({
        name,
        value: val,
        itemStyle: {
          color: DONUT_COLORS[i % DONUT_COLORS.length],
          opacity: active && active !== name ? 0.32 : 1
        }
      }));

    state.charts.tipo.setOption({
      animationDuration: 300,
      tooltip: {
        trigger: "item",
        formatter: (p) => `<b>${escapeHtml(p.name)}</b><br/>Atenciones: <b>${fmtInt.format(p.value)}</b> (${p.percent}%)`
      },
      legend: { bottom: 4, itemWidth: 11, itemHeight: 11, textStyle: { fontSize: 11 } },
      series: [
        {
          type: "pie",
          radius: ["48%", "72%"],
          center: ["50%", "45%"],
          label: { show: true, fontSize: 10.5, formatter: "{b}\n{d}%" },
          data
        }
      ]
    }, true);
  }

  function renderHorizontalBar(chart, countId, rows, dimKey, activeVal, maxLabel) {
    const dict = state.dims[dimKey];
    const map = new Map();
    for (const r of rows) {
      const name = dict[r[dimKey === "auditores" ? "a" : "p"]];
      map.set(name, (map.get(name) || 0) + r.cnt);
    }
    const sorted = Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .reverse();

    const countEl = document.getElementById(countId);
    if (countEl) countEl.textContent = `(${sorted.length})`;

    const data = sorted.map(([name, val]) => ({
      value: val,
      fullName: name,
      itemStyle: {
        color: activeVal ? (activeVal === name ? BLUE : CYAN_DIM) : CYAN,
        borderRadius: [0, 3, 3, 0]
      }
    }));

    const visibleBars = 14;
    const needsScroll = sorted.length > visibleBars;

    chart.setOption({
      animationDuration: 300,
      grid: { top: 6, right: needsScroll ? 70 : 56, bottom: 20, left: 8, containLabel: true },
      dataZoom: needsScroll
        ? [
            {
              type: "inside",
              yAxisIndex: 0,
              startValue: sorted.length - visibleBars,
              endValue: sorted.length - 1,
              zoomOnMouseWheel: false,
              moveOnMouseWheel: true
            },
            {
              type: "slider",
              yAxisIndex: 0,
              width: 12,
              right: 2,
              startValue: sorted.length - visibleBars,
              endValue: sorted.length - 1,
              brushSelect: false,
              showDetail: false
            }
          ]
        : [],
      tooltip: {
        trigger: "item",
        formatter: (p) =>
          `<div style="font-weight:700;max-width:280px;white-space:normal">${escapeHtml(p.data.fullName)}</div>
           <div>Atenciones: <b>${fmtInt.format(p.value)}</b></div>`
      },
      xAxis: {
        type: "value",
        splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
        axisLabel: { fontSize: 9.5, color: "#64748b", formatter: (v) => formatCompact(v) }
      },
      yAxis: {
        type: "category",
        data: sorted.map(([name]) => truncateLabel(name, maxLabel)),
        axisLine: { lineStyle: { color: "#cbd5e1" } },
        axisTick: { show: false },
        axisLabel: { fontSize: 9.5, color: "#334155", interval: 0 }
      },
      series: [
        {
          type: "bar",
          barMaxWidth: 16,
          data,
          label: {
            show: true,
            position: "right",
            fontSize: 9.5,
            color: "#1e293b",
            formatter: (p) => fmtInt.format(p.value)
          }
        }
      ]
    }, true);
  }

  function updateMeta() {
    const resetBtn = document.getElementById("btn-reset-filters");
    const pill = document.getElementById("meta-active-filters");
    resetBtn.classList.toggle("hidden", !hasActiveFilters());

    const parts = [];
    if (state.filters.chartPeriod) parts.push(`Periodo: ${state.filters.chartPeriod}`);
    if (state.filters.chartTipo) parts.push(`Tipo: ${state.filters.chartTipo}`);
    if (state.filters.chartAuditor) parts.push(`Auditor: ${truncateLabel(state.filters.chartAuditor, 18)}`);
    if (state.filters.chartPrest) parts.push(`Prestación: ${truncateLabel(state.filters.chartPrest, 20)}`);
    if (parts.length) {
      pill.textContent = "Filtro gráfico: " + parts.join(" · ");
      pill.classList.remove("hidden");
    } else {
      pill.classList.add("hidden");
    }
  }

  function updateDashboard() {
    const rows = getFiltered();
    renderKPIs(rows);
    renderTrend();
    renderTipo();
    renderHorizontalBar(state.charts.auditor, "count-aud-auditor", getFiltered("auditor"), "auditores", state.filters.chartAuditor, 24);
    renderHorizontalBar(state.charts.prest, "count-aud-prestacion", getFiltered("prest"), "prestaciones", state.filters.chartPrest, 28);
    updateMeta();
  }

  async function boot() {
    try {
      const resp = await fetch(`data/auditoria.json?t=${Date.now()}`, { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} al cargar auditoria.json`);
      const raw = await resp.json();

      state.dims = raw.dims;
      state.rows = (raw.rows || []).map((r) => ({
        y: r[0],
        m: r[1],
        t: r[2],
        a: r[3],
        p: r[4],
        cnt: r[5],
        ym: `${r[0]}-${String(r[1]).padStart(2, "0")}`
      }));

      document.getElementById("meta-updated").textContent = `Actualizado: ${raw.updatedAt || "—"}`;

      const yms = Array.from(new Set(state.rows.map((r) => r.ym))).sort();
      state.years = Array.from(new Set(state.rows.map((r) => r.y))).sort((a, b) => a - b);
      state.minYm = yms[0] || "2025-01";
      state.maxYm = yms[yms.length - 1] || "2026-12";

      // Por defecto igual al PBIX: último año disponible (ej. 2026)
      const latestYear = state.years[state.years.length - 1];
      state.defaultFromYm = latestYear ? `${latestYear}-01` : state.minYm;
      state.defaultToYm = latestYear ? `${latestYear}-12` : state.maxYm;

      state.filters.tipo = new Set(state.dims.tipos);
      state.filters.auditor = new Set(state.dims.auditores);
      state.filters.ymFrom = state.defaultFromYm;
      state.filters.ymTo = state.defaultToYm;

      setupPopovers();
      setupDropdown("tipo", state.dims.tipos, "Todos");
      setupDropdown("auditor", state.dims.auditores, "Todos");
      setupPeriodControls();

      document.getElementById("btn-reset-filters").addEventListener("click", resetFilters);
      document.querySelectorAll("[data-granularity]").forEach((btn) => {
        btn.addEventListener("click", () => {
          document.querySelectorAll("[data-granularity]").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          state.granularity = btn.dataset.granularity;
          state.filters.chartPeriod = null;
          updateDashboard();
        });
      });
      document.querySelectorAll("[data-aud-limit]").forEach((btn) => {
        btn.addEventListener("click", () => {
          document.querySelectorAll("[data-aud-limit]").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          state.audLimit = parseInt(btn.dataset.audLimit, 10);
          updateDashboard();
        });
      });

      initCharts();
      updateDashboard();
    } catch (err) {
      const banner = document.getElementById("error-banner");
      banner.textContent = `No se pudieron cargar los datos de Auditoría: ${err.message}`;
      banner.classList.remove("hidden");
    }
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
