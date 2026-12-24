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
  const SERIES_COLORS = ["#072ECA", "#2CBCD4", "#F97316", "#10B981", "#8B5CF6", "#E11D48"];

  const fmtInt = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 0 });
  const fmtMoney = new Intl.NumberFormat("es-PE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  function formatSoles(v) {
    return "S/ " + fmtMoney.format(Number(v) || 0);
  }

  function formatCompact(v) {
    const n = Number(v) || 0;
    if (Math.abs(n) >= 1_000_000) return (n / 1_000_000).toFixed(2) + "M";
    if (Math.abs(n) >= 1_000) return (n / 1_000).toFixed(1) + "K";
    return fmtInt.format(n);
  }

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

  const state = {
    dims: { tipos: [], auditores: [] },
    rows: [], // {y, m, t, a, cnt, rec, ym}
    observados: [], // {anio, mes, ym, totAtenc, totObs, valBruta, montoObs, valNeta}
    years: [],
    minYm: "",
    maxYm: "",
    defaultFromYm: "",
    defaultToYm: "",
    activeTab: "resumen",
    isExportingPdf: false,
    filters: {
      tipo: new Set(),
      auditor: new Set(),
      ymFrom: "",
      ymTo: "",
      chartTipo: null,
      chartAuditor: null,
      chartYm: null
    },
    charts: {}
  };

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
          renderActiveTab();
        });
      });
    }

    allCb.addEventListener("change", () => {
      if (allCb.checked) state.filters[key] = new Set(items);
      else state.filters[key].clear();
      draw(searchEl ? searchEl.value : "");
      syncHeader(key, items.length, allLabel);
      renderActiveTab();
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

  function getTabDefaultRange(tab) {
    const latestYear = parseInt((state.maxYm || "2026-12").slice(0, 4), 10);
    const firstYear = parseInt((state.minYm || "2023-01").slice(0, 4), 10);
    const latestStart = `${latestYear}-01`;
    const latestEnd = state.maxYm || `${latestYear}-12`;

    if (tab === "resumen" || tab === "tipo-mes" || tab === "observados") {
      return { from: latestStart, to: latestEnd };
    }
    if (tab === "comparativo") {
      const prevYear = Math.max(firstYear, latestYear - 1);
      return { from: `${prevYear}-01`, to: latestEnd };
    }
    // tipo-anio y anio: histórico completo para ver evolución y tendencia anual
    return { from: state.minYm, to: state.maxYm };
  }

  function applyTabDefaultRange(tab) {
    const def = getTabDefaultRange(tab);
    state.filters.ymFrom = def.from;
    state.filters.ymTo = def.to;
    state.filters.chartYm = null;
    if (state.syncPeriodUI) state.syncPeriodUI();
  }

  function linearTrend(values) {
    const n = values.length;
    if (n < 2) return values.slice();
    let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
    for (let i = 0; i < n; i++) {
      sumX += i;
      sumY += values[i];
      sumXY += i * values[i];
      sumXX += i * i;
    }
    const denom = n * sumXX - sumX * sumX;
    if (!denom) return values.slice();
    const slope = (n * sumXY - sumX * sumY) / denom;
    const intercept = (sumY - slope * sumX) / n;
    return values.map((_, i) => Math.max(0, Number((intercept + slope * i).toFixed(2))));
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

    function getYearEnd(yr) {
      const dec = `${yr}-12`;
      return dec > state.maxYm ? state.maxYm : dec;
    }

    function highlightYearPills() {
      pillsWrap.querySelectorAll(".year-pill").forEach((btn) => {
        const yr = btn.dataset.year;
        const isMatch =
          yr === "ALL"
            ? state.filters.ymFrom === state.minYm && state.filters.ymTo === state.maxYm
            : state.filters.ymFrom === `${yr}-01` &&
              (state.filters.ymTo === `${yr}-12` || state.filters.ymTo === getYearEnd(yr));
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
          state.filters.ymTo = getYearEnd(yr);
        }
        fromEl.value = state.filters.ymFrom;
        toEl.value = state.filters.ymTo;
        state.filters.chartYm = null;
        highlightYearPills();
        renderActiveTab();
      });
    });

    fromEl.addEventListener("change", () => {
      state.filters.ymFrom = fromEl.value || state.minYm;
      if (state.filters.ymFrom > state.filters.ymTo) {
        state.filters.ymTo = state.filters.ymFrom;
        toEl.value = state.filters.ymTo;
      }
      highlightYearPills();
      renderActiveTab();
    });

    toEl.addEventListener("change", () => {
      state.filters.ymTo = toEl.value || state.maxYm;
      if (state.filters.ymTo < state.filters.ymFrom) {
        state.filters.ymFrom = state.filters.ymTo;
        fromEl.value = state.filters.ymFrom;
      }
      highlightYearPills();
      renderActiveTab();
    });

    state.syncPeriodUI = () => {
      fromEl.value = state.filters.ymFrom;
      toEl.value = state.filters.ymTo;
      highlightYearPills();
    };
    highlightYearPills();
  }

  /* ============ FILTERING ============ */
  function getFiltered(excludeChart = null, ignoreDefaultYear = false) {
    const f = state.filters;
    const { tipos, auditores } = state.dims;
    return state.rows.filter((r) => {
      if (!ignoreDefaultYear) {
        if (f.ymFrom && r.ym < f.ymFrom) return false;
        if (f.ymTo && r.ym > f.ymTo) return false;
      }
      const t = tipos[r.t];
      const a = auditores[r.a];
      if (!f.tipo.has(t)) return false;
      if (!f.auditor.has(a)) return false;
      if (f.chartTipo && excludeChart !== "tipo" && t !== f.chartTipo) return false;
      if (f.chartAuditor && excludeChart !== "auditor" && a !== f.chartAuditor) return false;
      if (f.chartYm && excludeChart !== "ym" && r.ym !== f.chartYm) return false;
      return true;
    });
  }

  function hasActiveFilters() {
    const f = state.filters;
    const def = getTabDefaultRange(state.activeTab);
    return (
      f.tipo.size !== state.dims.tipos.length ||
      f.auditor.size !== state.dims.auditores.length ||
      f.ymFrom !== def.from ||
      f.ymTo !== def.to ||
      Boolean(f.chartTipo || f.chartAuditor || f.chartYm)
    );
  }

  function resetFilters() {
    state.filters.tipo = new Set(state.dims.tipos);
    state.filters.auditor = new Set(state.dims.auditores);
    const def = getTabDefaultRange(state.activeTab);
    state.filters.ymFrom = def.from;
    state.filters.ymTo = def.to;
    state.filters.chartTipo = null;
    state.filters.chartAuditor = null;
    state.filters.chartYm = null;

    ["tipo", "auditor"].forEach((k) => {
      document.querySelectorAll(`#list-${k} input[type="checkbox"]`).forEach((cb) => (cb.checked = true));
    });
    const sa = document.getElementById("search-auditor");
    if (sa) sa.value = "";
    syncHeader("tipo", state.dims.tipos.length, "Todos");
    syncHeader("auditor", state.dims.auditores.length, "Todos");
    if (state.syncPeriodUI) state.syncPeriodUI();
    renderActiveTab();
  }

  function animMs() {
    return state.isExportingPdf ? 0 : 280;
  }

  function getChart(id) {
    if (!state.charts[id]) {
      const el = document.getElementById(id);
      if (!el) return null;
      state.charts[id] = echarts.init(el);
    }
    return state.charts[id];
  }

  function updateMeta() {
    const resetBtn = document.getElementById("btn-reset-filters");
    const pill = document.getElementById("meta-active-filters");
    resetBtn.classList.toggle("hidden", !hasActiveFilters());

    const parts = [];
    if (state.filters.chartYm) parts.push(`Mes: ${state.filters.chartYm}`);
    if (state.filters.chartTipo) parts.push(`Tipo: ${state.filters.chartTipo}`);
    if (state.filters.chartAuditor) parts.push(`Auditor: ${truncateLabel(state.filters.chartAuditor, 18)}`);
    if (parts.length) {
      pill.textContent = "Filtro gráfico: " + parts.join(" · ");
      pill.classList.remove("hidden");
    } else {
      pill.classList.add("hidden");
    }
  }

  /* ============ TAB 1: RESUMEN PRODUCCION ============ */
  function renderTabResumen() {
    const rows = getFiltered();
    let totAtenc = 0;
    let totRec = 0;
    const audSet = new Set();
    for (const r of rows) {
      totAtenc += r.cnt;
      totRec += r.rec;
      audSet.add(r.a);
    }

    document.getElementById("kpi-atenciones").textContent = fmtInt.format(totAtenc);
    document.getElementById("kpi-recaudacion").textContent = formatSoles(totRec);
    document.getElementById("kpi-auditores").textContent = fmtInt.format(audSet.size);
    document.getElementById("kpi-ticket").textContent = formatSoles(totAtenc ? totRec / totAtenc : 0);

    // 1. Lineas mensuales (Atenciones y Recaudacion)
    const rowsYm = getFiltered("ym");
    const byYm = new Map();
    for (const r of rowsYm) {
      const prev = byYm.get(r.ym) || { cnt: 0, rec: 0 };
      prev.cnt += r.cnt;
      prev.rec += r.rec;
      byYm.set(r.ym, prev);
    }
    const yms = Array.from(byYm.keys()).sort();
    const xLabels = yms.map((k) => {
      const [y, m] = k.split("-");
      return `${MONTH_SHORT[parseInt(m, 10) - 1]}\n${y}`;
    });

    const renderLine = (chartId, metric, labelTitle, isMoney) => {
      const ch = getChart(chartId);
      const activeYm = state.filters.chartYm;
      const data = yms.map((k) => ({
        value: isMoney ? Number(byYm.get(k)[metric].toFixed(2)) : byYm.get(k)[metric],
        ym: k,
        itemStyle: { color: activeYm ? (activeYm === k ? BLUE : CYAN_DIM) : BLUE }
      }));
      ch.setOption({
        animationDuration: animMs(),
        grid: { top: 28, right: 18, bottom: 34, left: 60 },
        tooltip: {
          trigger: "axis",
          formatter: (items) => {
            const it = items[0];
            if (!it) return "";
            const [y, m] = it.data.ym.split("-");
            const v = isMoney ? formatSoles(it.value) : fmtInt.format(it.value);
            return `<b>${MONTH_NAMES[parseInt(m, 10) - 1]} ${y}</b><br/>${labelTitle}: <b>${v}</b>`;
          }
        },
        xAxis: { type: "category", data: xLabels, axisTick: { show: false }, axisLabel: { fontSize: 10, color: "#334155" } },
        yAxis: {
          type: "value",
          splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
          axisLabel: { fontSize: 10, color: "#64748b", formatter: (v) => formatCompact(v) }
        },
        series: [{
          type: "line",
          smooth: 0.25,
          symbol: "circle",
          symbolSize: 7,
          lineStyle: { width: 3, color: isMoney ? BLUE : CYAN },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: isMoney ? "rgba(7, 46, 202, 0.24)" : "rgba(44, 188, 212, 0.32)" },
              { offset: 1, color: "rgba(44, 188, 212, 0.02)" }
            ])
          },
          label: {
            show: yms.length <= 24,
            position: "top",
            fontSize: 9.5,
            color: "#1e293b",
            formatter: (p) => formatCompact(p.value)
          },
          data
        }]
      }, true);

      if (!ch._boundClick) {
        ch._boundClick = true;
        ch.on("click", (p) => {
          const ym = p?.data?.ym;
          if (!ym) return;
          state.filters.chartYm = state.filters.chartYm === ym ? null : ym;
          renderActiveTab();
        });
      }
    };

    renderLine("chart-p1-line-atenc", "cnt", "Atenciones", false);
    renderLine("chart-p1-line-rec", "rec", "Recaudación", true);

    // 2. Donas por TipoAtencion
    const rowsTipo = getFiltered("tipo");
    const byTipo = new Map();
    for (const r of rowsTipo) {
      const name = state.dims.tipos[r.t];
      const prev = byTipo.get(name) || { cnt: 0, rec: 0 };
      prev.cnt += r.cnt;
      prev.rec += r.rec;
      byTipo.set(name, prev);
    }
    const renderDonut = (chartId, metric, isMoney) => {
      const ch = getChart(chartId);
      const active = state.filters.chartTipo;
      const data = Array.from(byTipo.entries())
        .sort((a, b) => b[1][metric] - a[1][metric])
        .map(([name, vals], i) => ({
          name,
          value: isMoney ? Number(vals[metric].toFixed(2)) : vals[metric],
          itemStyle: {
            color: SERIES_COLORS[i % SERIES_COLORS.length],
            opacity: active && active !== name ? 0.32 : 1
          }
        }));
      ch.setOption({
        animationDuration: animMs(),
        tooltip: {
          trigger: "item",
          formatter: (p) =>
            `<b>${escapeHtml(p.name)}</b><br/>${isMoney ? formatSoles(p.value) : fmtInt.format(p.value)} (${p.percent}%)`
        },
        legend: { bottom: 2, itemWidth: 10, itemHeight: 10, textStyle: { fontSize: 10.5 } },
        series: [{
          type: "pie",
          radius: ["48%", "72%"],
          center: ["50%", "44%"],
          label: { show: true, fontSize: 10, formatter: "{b}\n{d}%" },
          data
        }]
      }, true);
      if (!ch._boundClick) {
        ch._boundClick = true;
        ch.on("click", (p) => {
          if (!p?.name) return;
          state.filters.chartTipo = state.filters.chartTipo === p.name ? null : p.name;
          renderActiveTab();
        });
      }
    };
    renderDonut("chart-p1-donut-atenc", "cnt", false);
    renderDonut("chart-p1-donut-rec", "rec", true);

    // 3. Barras por AuditorPlataforma (TODOS con scroll vertical como Power BI)
    const rowsAud = getFiltered("auditor");
    const byAud = new Map();
    for (const r of rowsAud) {
      const name = state.dims.auditores[r.a];
      const prev = byAud.get(name) || { cnt: 0, rec: 0 };
      prev.cnt += r.cnt;
      prev.rec += r.rec;
      byAud.set(name, prev);
    }
    const renderAudBar = (chartId, countId, metric, isMoney) => {
      const ch = getChart(chartId);
      const active = state.filters.chartAuditor;
      const sorted = Array.from(byAud.entries())
        .sort((a, b) => b[1][metric] - a[1][metric])
        .reverse();
      const countEl = document.getElementById(countId);
      if (countEl) countEl.textContent = `(${sorted.length})`;

      const data = sorted.map(([name, vals]) => ({
        value: isMoney ? Number(vals[metric].toFixed(2)) : vals[metric],
        fullName: name,
        itemStyle: {
          color: active ? (active === name ? BLUE : CYAN_DIM) : (isMoney ? "#1D4ED8" : CYAN),
          borderRadius: [0, 3, 3, 0]
        }
      }));
      const visibleBars = 12;
      const needsScroll = sorted.length > visibleBars;
      ch.setOption({
        animationDuration: animMs(),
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
            `<b>${escapeHtml(p.data.fullName)}</b><br/>${isMoney ? formatSoles(p.value) : fmtInt.format(p.value)}`
        },
        xAxis: {
          type: "value",
          splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
          axisLabel: { fontSize: 9.5, color: "#64748b", formatter: (v) => formatCompact(v) }
        },
        yAxis: {
          type: "category",
          data: sorted.map(([name]) => truncateLabel(name, 24)),
          axisTick: { show: false },
          axisLabel: { fontSize: 9.5, color: "#334155", interval: 0 }
        },
        series: [{
          type: "bar",
          barMaxWidth: 16,
          data,
          label: {
            show: true,
            position: "right",
            fontSize: 9.5,
            color: "#1e293b",
            formatter: (p) => formatCompact(p.value)
          }
        }]
      }, true);
      if (!ch._boundClick) {
        ch._boundClick = true;
        ch.on("click", (p) => {
          const name = p?.data?.fullName;
          if (!name) return;
          state.filters.chartAuditor = state.filters.chartAuditor === name ? null : name;
          renderActiveTab();
        });
      }
    };
    renderAudBar("chart-p1-bar-atenc", "count-p1-aud-atenc", "cnt", false);
    renderAudBar("chart-p1-bar-rec", "count-p1-aud-rec", "rec", true);
  }

  /* ============ HELPER: TABLAS ANUALES ============ */
  function fillAnnualTables(rows, atencTbodyId, atencTotId, recTbodyId, recTotId) {
    const byY = new Map();
    for (const r of rows) {
      const prev = byY.get(r.y) || { cnt: 0, rec: 0 };
      prev.cnt += r.cnt;
      prev.rec += r.rec;
      byY.set(r.y, prev);
    }
    const yrs = Array.from(byY.keys()).sort((a, b) => a - b);
    let totC = 0, totR = 0;
    document.getElementById(atencTbodyId).innerHTML = yrs.map((y) => {
      totC += byY.get(y).cnt;
      return `<tr><td>${y}</td><td class="col-num">${fmtInt.format(byY.get(y).cnt)}</td></tr>`;
    }).join("");
    document.getElementById(atencTotId).textContent = fmtInt.format(totC);

    document.getElementById(recTbodyId).innerHTML = yrs.map((y) => {
      totR += byY.get(y).rec;
      return `<tr><td>${y}</td><td class="col-num">${formatSoles(byY.get(y).rec)}</td></tr>`;
    }).join("");
    document.getElementById(recTotId).textContent = formatSoles(totR);
  }

  /* ============ TAB 2: TIPO ATENCION POR AÑO ============ */
  function renderTabTipoAnio() {
    const rows = getFiltered();
    const yrs = Array.from(new Set(rows.map((r) => r.y))).sort((a, b) => a - b);
    const tipos = Array.from(new Set(rows.map((r) => state.dims.tipos[r.t]))).sort();

    const buildSeries = (metric, isMoney) =>
      tipos.map((t, i) => ({
        name: t,
        type: "bar",
        barMaxWidth: 34,
        itemStyle: { color: SERIES_COLORS[i % SERIES_COLORS.length], borderRadius: [3, 3, 0, 0] },
        label: { show: true, position: "top", fontSize: 9.5, formatter: (p) => (p.value ? formatCompact(p.value) : "") },
        data: yrs.map((y) => {
          const sum = rows
            .filter((r) => r.y === y && state.dims.tipos[r.t] === t)
            .reduce((acc, r) => acc + r[metric], 0);
          return isMoney ? Number(sum.toFixed(2)) : sum;
        })
      }));

    const renderGrouped = (id, metric, isMoney) => {
      getChart(id).setOption({
        animationDuration: animMs(),
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          valueFormatter: (v) => (isMoney ? formatSoles(v) : fmtInt.format(v))
        },
        legend: { top: 2, textStyle: { fontSize: 11 } },
        grid: { top: 34, right: 16, bottom: 26, left: 60 },
        xAxis: { type: "category", data: yrs.map(String) },
        yAxis: { type: "value", axisLabel: { fontSize: 10, formatter: (v) => formatCompact(v) } },
        series: buildSeries(metric, isMoney)
      }, true);
    };

    renderGrouped("chart-p2-atenc", "cnt", false);
    renderGrouped("chart-p2-rec", "rec", true);
    fillAnnualTables(rows, "tbl-p2-atenc", "tot-p2-atenc", "tbl-p2-rec", "tot-p2-rec");
  }

  /* ============ TAB 3: TIPO ATENCION POR AÑO Y MES ============ */
  function renderTabTipoMes() {
    const rows = getFiltered();
    const yms = Array.from(new Set(rows.map((r) => r.ym))).sort();
    const tipos = Array.from(new Set(rows.map((r) => state.dims.tipos[r.t]))).sort();
    const xLabels = yms.map((k) => {
      const [y, m] = k.split("-");
      return `${MONTH_SHORT[parseInt(m, 10) - 1]}\n${y}`;
    });

    const renderMonthlyGrouped = (id, metric, isMoney) => {
      const map = new Map();
      for (const r of rows) {
        const key = `${r.ym}|${state.dims.tipos[r.t]}`;
        map.set(key, (map.get(key) || 0) + r[metric]);
      }
      const rotateLabels = yms.length * tipos.length > 14;
      const series = tipos.map((t, i) => ({
        name: t,
        type: "bar",
        itemStyle: { color: SERIES_COLORS[i % SERIES_COLORS.length], borderRadius: [2, 2, 0, 0] },
        label: {
          show: true,
          position: "top",
          rotate: rotateLabels ? 90 : 0,
          align: rotateLabels ? "left" : "center",
          verticalAlign: "middle",
          distance: rotateLabels ? 5 : 4,
          fontSize: 8.5,
          color: "#1e293b",
          formatter: (p) => (p.value ? formatCompact(p.value) : "")
        },
        data: yms.map((ym) => {
          const val = map.get(`${ym}|${t}`) || 0;
          return isMoney ? Number(val.toFixed(2)) : val;
        })
      }));
      getChart(id).setOption({
        animationDuration: animMs(),
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          valueFormatter: (v) => (isMoney ? formatSoles(v) : fmtInt.format(v))
        },
        legend: { top: 2, textStyle: { fontSize: 11 } },
        grid: { top: rotateLabels ? 58 : 38, right: 16, bottom: 36, left: 60 },
        xAxis: { type: "category", data: xLabels, axisLabel: { fontSize: 9.5 } },
        yAxis: { type: "value", axisLabel: { fontSize: 10, formatter: (v) => formatCompact(v) } },
        series
      }, true);
    };

    renderMonthlyGrouped("chart-p3-atenc", "cnt", false);
    renderMonthlyGrouped("chart-p3-rec", "rec", true);

    // Tablas Año + TipoAtencion
    const byYT = new Map();
    for (const r of rows) {
      const k = `${r.y}|${state.dims.tipos[r.t]}`;
      const prev = byYT.get(k) || { y: r.y, t: state.dims.tipos[r.t], cnt: 0, rec: 0 };
      prev.cnt += r.cnt;
      prev.rec += r.rec;
      byYT.set(k, prev);
    }
    const items = Array.from(byYT.values()).sort((a, b) => a.y - b.y || a.t.localeCompare(b.t));
    let totC = 0, totR = 0;
    document.getElementById("tbl-p3-atenc").innerHTML = items.map((it) => {
      totC += it.cnt;
      return `<tr><td>${it.y}</td><td>${escapeHtml(it.t)}</td><td class="col-num">${fmtInt.format(it.cnt)}</td></tr>`;
    }).join("");
    document.getElementById("tot-p3-atenc").textContent = fmtInt.format(totC);

    document.getElementById("tbl-p3-rec").innerHTML = items.map((it) => {
      totR += it.rec;
      return `<tr><td>${it.y}</td><td>${escapeHtml(it.t)}</td><td class="col-num">${formatSoles(it.rec)}</td></tr>`;
    }).join("");
    document.getElementById("tot-p3-rec").textContent = formatSoles(totR);
  }

  /* ============ TAB 4: ATENCION POR AÑO ============ */
  function renderTabAnio() {
    const rows = getFiltered();
    const byY = new Map();
    for (const r of rows) {
      const prev = byY.get(r.y) || { cnt: 0, rec: 0 };
      prev.cnt += r.cnt;
      prev.rec += r.rec;
      byY.set(r.y, prev);
    }
    const yrs = Array.from(byY.keys()).sort((a, b) => a - b);

    const renderBar = (id, seriesName, metric, color, isMoney) => {
      const vals = yrs.map((y) => (isMoney ? Number(byY.get(y)[metric].toFixed(2)) : byY.get(y)[metric]));
      const trend = linearTrend(vals);
      const series = [
        {
          name: seriesName,
          type: "bar",
          barMaxWidth: 64,
          itemStyle: { color, borderRadius: [4, 4, 0, 0] },
          label: {
            show: true,
            position: "top",
            fontSize: 10.5,
            fontWeight: 600,
            formatter: (p) => (isMoney ? "S/ " + formatCompact(p.value) : fmtInt.format(p.value))
          },
          data: vals
        }
      ];
      if (yrs.length >= 2) {
        series.push({
          name: "Línea de tendencia",
          type: "line",
          symbol: "circle",
          symbolSize: 6,
          lineStyle: { color: "#F97316", width: 2.8, type: "dashed" },
          itemStyle: { color: "#F97316" },
          data: trend
        });
      }
      getChart(id).setOption({
        animationDuration: animMs(),
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          valueFormatter: (v) => (isMoney ? formatSoles(v) : fmtInt.format(v))
        },
        legend: { top: 2, textStyle: { fontSize: 11 } },
        grid: { top: 34, right: 16, bottom: 26, left: 60 },
        xAxis: { type: "category", data: yrs.map(String) },
        yAxis: { type: "value", axisLabel: { fontSize: 10, formatter: (v) => formatCompact(v) } },
        series
      }, true);
    };

    renderBar("chart-p4-atenc", "Atenciones", "cnt", CYAN, false);
    renderBar("chart-p4-rec", "Recaudación", "rec", BLUE, true);
    fillAnnualTables(rows, "tbl-p4-atenc", "tot-p4-atenc", "tbl-p4-rec", "tot-p4-rec");
  }

  /* ============ TAB 5: COMPARATIVO POR AÑO Y MES ============ */
  function renderTabComparativo() {
    const rows = getFiltered();
    const yrs = Array.from(new Set(rows.map((r) => r.y))).sort((a, b) => a - b);
    const map = new Map();
    for (const r of rows) {
      const k = `${r.y}|${r.m}`;
      const prev = map.get(k) || { cnt: 0, rec: 0 };
      prev.cnt += r.cnt;
      prev.rec += r.rec;
      map.set(k, prev);
    }

    const renderComp = (id, metric, isMoney) => {
      const rotateLabels = yrs.length >= 2;
      const series = yrs.map((y, i) => ({
        name: String(y),
        type: "bar",
        itemStyle: { color: SERIES_COLORS[i % SERIES_COLORS.length], borderRadius: [2, 2, 0, 0] },
        label: {
          show: true,
          position: "top",
          rotate: rotateLabels ? 90 : 0,
          align: rotateLabels ? "left" : "center",
          verticalAlign: "middle",
          distance: rotateLabels ? 5 : 4,
          fontSize: 8.5,
          color: "#1e293b",
          formatter: (p) => (p.value ? formatCompact(p.value) : "")
        },
        data: Array.from({ length: 12 }, (_, idx) => {
          const val = (map.get(`${y}|${idx + 1}`) || { cnt: 0, rec: 0 })[metric];
          return isMoney ? Number(val.toFixed(2)) : val;
        })
      }));
      getChart(id).setOption({
        animationDuration: animMs(),
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          valueFormatter: (v) => (isMoney ? formatSoles(v) : fmtInt.format(v))
        },
        legend: { top: 2, textStyle: { fontSize: 11 } },
        grid: { top: rotateLabels ? 58 : 38, right: 16, bottom: 28, left: 60 },
        xAxis: { type: "category", data: MONTH_SHORT },
        yAxis: { type: "value", axisLabel: { fontSize: 10, formatter: (v) => formatCompact(v) } },
        series
      }, true);
    };

    renderComp("chart-p5-atenc", "cnt", false);
    renderComp("chart-p5-rec", "rec", true);
    fillAnnualTables(rows, "tbl-p5-atenc", "tot-p5-atenc", "tbl-p5-rec", "tot-p5-rec");
  }

  /* ============ TAB 6: ATENCIONES VS OBSERVADOS ============ */
  function getFilteredObs() {
    const f = state.filters;
    return state.observados.filter((o) => {
      if (f.ymFrom && o.ym < f.ymFrom) return false;
      if (f.ymTo && o.ym > f.ymTo) return false;
      return true;
    });
  }

  function renderTabObservados() {
    const obs = getFilteredObs();
    let totAtenc = 0, totObs = 0, totMObs = 0, totNeta = 0;
    for (const o of obs) {
      totAtenc += o.totAtenc;
      totObs += o.totObs;
      totMObs += o.montoObs;
      totNeta += o.valNeta;
    }
    const totValidas = Math.max(0, totAtenc - totObs);
    const tasaGlobal = totAtenc ? (totObs / totAtenc) * 100 : 0;

    document.getElementById("obs-kpi-total").textContent = fmtInt.format(totAtenc);
    document.getElementById("obs-kpi-validas").textContent = fmtInt.format(totValidas);
    document.getElementById("obs-kpi-obs").textContent = fmtInt.format(totObs);
    document.getElementById("obs-kpi-tasa").textContent = tasaGlobal.toFixed(2) + "%";

    const xLabels = obs.map((o) => `${MONTH_SHORT[o.mes - 1]}\n${o.anio}`);

    // 1. Combo Bar + Line: Valid vs Observadas
    getChart("chart-obs-combo").setOption({
      animationDuration: 280,
      tooltip: { trigger: "axis", axisPointer: { type: "cross" } },
      legend: { top: 2, textStyle: { fontSize: 11 } },
      grid: { top: 34, right: 48, bottom: 34, left: 56 },
      xAxis: { type: "category", data: xLabels, axisLabel: { fontSize: 9.5 } },
      yAxis: [
        { type: "value", name: "Válidas", axisLabel: { fontSize: 9.5, formatter: (v) => formatCompact(v) } },
        { type: "value", name: "Obs.", splitLine: { show: false }, axisLabel: { fontSize: 9.5 } }
      ],
      series: [
        {
          name: "Atenciones Válidas",
          type: "bar",
          yAxisIndex: 0,
          itemStyle: { color: CYAN, borderRadius: [3, 3, 0, 0] },
          data: obs.map((o) => Math.max(0, o.totAtenc - o.totObs))
        },
        {
          name: "Total Observadas",
          type: "line",
          yAxisIndex: 1,
          smooth: 0.25,
          symbolSize: 7,
          lineStyle: { width: 3, color: "#DC2626" },
          itemStyle: { color: "#DC2626" },
          label: { show: true, position: "top", fontSize: 9.5, color: "#991B1B" },
          data: obs.map((o) => o.totObs)
        }
      ]
    }, true);

    // 2. Area Chart: % Tasa Observacion
    getChart("chart-obs-tasa").setOption({
      animationDuration: 280,
      tooltip: {
        trigger: "axis",
        valueFormatter: (v) => `${Number(v).toFixed(2)}%`
      },
      grid: { top: 26, right: 18, bottom: 34, left: 52 },
      xAxis: { type: "category", data: xLabels, axisLabel: { fontSize: 9.5 } },
      yAxis: { type: "value", axisLabel: { fontSize: 9.5, formatter: (v) => v.toFixed(2) + "%" } },
      series: [{
        name: "% Tasa Observación",
        type: "line",
        smooth: 0.25,
        lineStyle: { width: 2.5, color: BLUE },
        itemStyle: { color: BLUE },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: "rgba(44, 188, 212, 0.45)" },
            { offset: 1, color: "rgba(44, 188, 212, 0.05)" }
          ])
        },
        label: { show: true, position: "top", fontSize: 9, formatter: (p) => `${p.value}%` },
        data: obs.map((o) => Number((o.totAtenc ? (o.totObs / o.totAtenc) * 100 : 0).toFixed(2)))
      }]
    }, true);

    // 3. 100% Stacked Bar por Año
    const byY = new Map();
    for (const o of obs) {
      const prev = byY.get(o.anio) || { validas: 0, obs: 0 };
      prev.validas += Math.max(0, o.totAtenc - o.totObs);
      prev.obs += o.totObs;
      byY.set(o.anio, prev);
    }
    const yrs = Array.from(byY.keys()).sort((a, b) => a - b);
    getChart("chart-obs-stack").setOption({
      animationDuration: 280,
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v) => `${Number(v).toFixed(2)}%` },
      legend: { top: 2, textStyle: { fontSize: 11 } },
      grid: { top: 32, right: 20, bottom: 24, left: 50 },
      xAxis: { type: "value", max: 100, axisLabel: { formatter: "{value}%" } },
      yAxis: { type: "category", data: yrs.map(String) },
      series: [
        {
          name: "Atenciones Válidas",
          type: "bar",
          stack: "pct",
          itemStyle: { color: CYAN },
          label: { show: true, position: "inside", fontSize: 10, color: "#0f172a", formatter: (p) => `${p.value}%` },
          data: yrs.map((y) => {
            const tot = byY.get(y).validas + byY.get(y).obs;
            return tot ? Number(((byY.get(y).validas / tot) * 100).toFixed(2)) : 0;
          })
        },
        {
          name: "Observadas",
          type: "bar",
          stack: "pct",
          itemStyle: { color: "#DC2626" },
          data: yrs.map((y) => {
            const tot = byY.get(y).validas + byY.get(y).obs;
            return tot ? Number(((byY.get(y).obs / tot) * 100).toFixed(2)) : 0;
          })
        }
      ]
    }, true);

    // 4. Tabla detallada
    document.getElementById("tbl-obs-body").innerHTML = obs.length
      ? obs.map((o) => {
          const tasa = o.totAtenc ? (o.totObs / o.totAtenc) * 100 : 0;
          return `
            <tr>
              <td class="col-num">${o.anio}</td>
              <td>${MONTH_NAMES[o.mes - 1] || o.mes}</td>
              <td class="col-num">${fmtInt.format(o.totAtenc)}</td>
              <td class="col-num">${fmtInt.format(o.totObs)}</td>
              <td class="col-num">${tasa.toFixed(2)}%</td>
              <td class="col-num">${formatSoles(o.montoObs)}</td>
              <td class="col-num">${formatSoles(o.valNeta)}</td>
            </tr>
          `;
        }).join("")
      : `<tr><td colspan="7" class="empty-cell">Sin datos en el rango seleccionado (disponible desde 2025).</td></tr>`;

    document.getElementById("obs-tot-atenc").textContent = fmtInt.format(totAtenc);
    document.getElementById("obs-tot-obs").textContent = fmtInt.format(totObs);
    document.getElementById("obs-tot-tasa").textContent = tasaGlobal.toFixed(2) + "%";
    document.getElementById("obs-tot-mobs").textContent = formatSoles(totMObs);
    document.getElementById("obs-tot-neta").textContent = formatSoles(totNeta);
  }

  function exportObsCsv() {
    const obs = getFilteredObs();
    const headers = ["Año", "Mes", "Total Atenciones", "Total Observadas", "% Tasa Observacion", "Monto Observado", "Valorizacion Neta"];
    const lines = [
      headers.join(","),
      ...obs.map((o) => {
        const tasa = o.totAtenc ? ((o.totObs / o.totAtenc) * 100).toFixed(2) : "0.00";
        return [o.anio, MONTH_NAMES[o.mes - 1], o.totAtenc, o.totObs, `${tasa}%`, o.montoObs.toFixed(2), o.valNeta.toFixed(2)].join(",");
      })
    ];
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Produccion_Atenciones_vs_Observados_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  /* ============ MASTER TAB SWITCHER ============ */
  function renderActiveTab() {
    updateMeta();
    const tab = state.activeTab;
    if (tab === "resumen") renderTabResumen();
    else if (tab === "tipo-anio") renderTabTipoAnio();
    else if (tab === "tipo-mes") renderTabTipoMes();
    else if (tab === "anio") renderTabAnio();
    else if (tab === "comparativo") renderTabComparativo();
    else if (tab === "observados") renderTabObservados();

    // Asegurar resize de los gráficos recién mostrados
    requestAnimationFrame(() => {
      Object.values(state.charts).forEach((c) => c && c.resize());
    });
  }

  function setupTabs() {
    document.querySelectorAll(".page-tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.tab;
        if (target === state.activeTab) return;
        state.activeTab = target;
        document.querySelectorAll(".page-tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === target));
        document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("hidden", p.id !== `tab-${target}`));

        // Aplicar el rango de fechas por defecto configurado para cada pestaña
        applyTabDefaultRange(target);
        renderActiveTab();
      });
    });

    window.addEventListener("resize", () => {
      Object.values(state.charts).forEach((c) => c && c.resize());
    });
  }

  async function boot() {
    try {
      const resp = await fetch(`data/produccion.json?t=${Date.now()}`, { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} al cargar produccion.json`);
      const raw = await resp.json();

      state.dims = raw.dims;
      state.rows = (raw.rows || []).map((r) => ({
        y: r[0],
        m: r[1],
        t: r[2],
        a: r[3],
        cnt: r[4],
        rec: Number(r[5]) || 0,
        ym: `${r[0]}-${String(r[1]).padStart(2, "0")}`
      }));
      state.observados = (raw.observados || []).map((o) => ({
        ...o,
        ym: `${o.anio}-${String(o.mes).padStart(2, "0")}`
      }));

      document.getElementById("meta-updated").textContent = `Actualizado: ${raw.updatedAt || "—"}`;

      const yms = Array.from(new Set(state.rows.map((r) => r.ym))).sort();
      state.years = Array.from(new Set(state.rows.map((r) => r.y))).sort((a, b) => a - b);
      state.minYm = yms[0] || "2023-01";
      state.maxYm = yms[yms.length - 1] || "2026-12";

      // Por defecto para Tab 1: año del último periodo registrado
      const def = getTabDefaultRange("resumen");
      state.defaultFromYm = def.from;
      state.defaultToYm = def.to;

      state.filters.tipo = new Set(state.dims.tipos);
      state.filters.auditor = new Set(state.dims.auditores);
      state.filters.ymFrom = def.from;
      state.filters.ymTo = def.to;

      setupPopovers();
      setupDropdown("tipo", state.dims.tipos, "Todos");
      setupDropdown("auditor", state.dims.auditores, "Todos");
      setupPeriodControls();
      setupTabs();

      document.getElementById("btn-reset-filters").addEventListener("click", resetFilters);
      const pdfBtn = document.getElementById("btn-export-pdf");
      if (pdfBtn) {
        pdfBtn.addEventListener("click", () => {
          const views = [
            { id: "resumen", title: "1. Producción" },
            { id: "tipo-anio", title: "2. Tipo Atención por Año" },
            { id: "tipo-mes", title: "3. Tipo Atención Año y Mes" },
            { id: "anio", title: "4. Atención por Año" },
            { id: "comparativo", title: "5. Comparativo Año y Mes" },
            { id: "observados", title: "6. Atenciones vs Observados" }
          ];

          const saved = {
            tab: state.activeTab,
            ymFrom: state.filters.ymFrom,
            ymTo: state.filters.ymTo,
            chartTipo: state.filters.chartTipo,
            chartAuditor: state.filters.chartAuditor,
            chartYm: state.filters.chartYm
          };

          window.exportMultiViewToPdf(
            pdfBtn,
            "Dashboard Seguros HMA - Producción",
            views,
            async (view) => {
              state.isExportingPdf = true;
              state.activeTab = view.id;
              document.querySelectorAll(".page-tab-btn").forEach((b) =>
                b.classList.toggle("active", b.dataset.tab === view.id)
              );
              document.querySelectorAll(".tab-panel").forEach((p) =>
                p.classList.toggle("hidden", p.id !== `tab-${view.id}`)
              );
              applyTabDefaultRange(view.id);
              renderActiveTab();
              Object.values(state.charts).forEach((c) => c && c.resize());
              return `Periodo: ${state.filters.ymFrom} a ${state.filters.ymTo}`;
            },
            () => {
              state.isExportingPdf = false;
              state.activeTab = saved.tab;
              state.filters.ymFrom = saved.ymFrom;
              state.filters.ymTo = saved.ymTo;
              state.filters.chartTipo = saved.chartTipo;
              state.filters.chartAuditor = saved.chartAuditor;
              state.filters.chartYm = saved.chartYm;
              document.querySelectorAll(".page-tab-btn").forEach((b) =>
                b.classList.toggle("active", b.dataset.tab === saved.tab)
              );
              document.querySelectorAll(".tab-panel").forEach((p) =>
                p.classList.toggle("hidden", p.id !== `tab-${saved.tab}`)
              );
              if (state.syncPeriodUI) state.syncPeriodUI();
              renderActiveTab();
            }
          );
        });
      }

      renderActiveTab();
    } catch (err) {
      const banner = document.getElementById("error-banner");
      banner.textContent = `No se pudieron cargar los datos de Producción: ${err.message}`;
      banner.classList.remove("hidden");
    }
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
