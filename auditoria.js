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
  const DONUT_COLORS = ["#072ECA", "#2CBCD4", "#F97316", "#10B981", "#8B5CF6"];
  const TIPO_COLOR_MAP = {
    AMBU: "#072ECA",
    EMER: "#2CBCD4",
    HOSP: "#F97316"
  };

  const fmtInt = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 0 });

  const state = {
    dims: { fechas: [], tipos: [], auditores: [], prestaciones: [] },
    fechaMeta: [], // [{ fecha: "YYYY-MM-DD", y, m, ym }]
    rows: [],      // [{ d, t, a, p, cnt }]
    years: [],
    minDate: "",
    maxDate: "",
    defaultFromDate: "",
    defaultToDate: "",
    granularity: "month", // "day" | "month" | "year"
    filters: {
      tipo: new Set(),
      auditor: new Set(),
      dateFrom: "",
      dateTo: "",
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

  function formatDateDMY(iso) {
    if (!iso || iso.length < 10) return iso || "";
    const [y, m, d] = iso.split("-");
    return `${d}/${m}/${y}`;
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

  function setupDateControls() {
    const fromEl = document.getElementById("date-from");
    const toEl = document.getElementById("date-to");
    const rMin = document.getElementById("range-min");
    const rMax = document.getElementById("range-max");
    const fill = document.getElementById("range-track-fill");
    const pillsWrap = document.getElementById("year-pills");

    const fechas = state.dims.fechas;
    const maxIdx = Math.max(0, fechas.length - 1);

    rMin.min = 0;
    rMin.max = maxIdx;
    rMax.min = 0;
    rMax.max = maxIdx;

    fromEl.min = state.minDate;
    fromEl.max = state.maxDate;
    toEl.min = state.minDate;
    toEl.max = state.maxDate;

    function getYearEnd(yr) {
      const dec = `${yr}-12-31`;
      return dec > state.maxDate ? state.maxDate : dec;
    }

    function updateTrackFill() {
      const denom = maxIdx || 1;
      const p1 = (Number(rMin.value) / denom) * 100;
      const p2 = (Number(rMax.value) / denom) * 100;
      fill.style.left = `${p1}%`;
      fill.style.width = `${Math.max(0, p2 - p1)}%`;
    }

    function syncSlidersFromDates() {
      if (!fechas.length) return;
      let iMin = fechas.findIndex((d) => d >= state.filters.dateFrom);
      if (iMin < 0) iMin = maxIdx;
      let iMax = maxIdx;
      for (let i = maxIdx; i >= 0; i--) {
        if (fechas[i] <= state.filters.dateTo) {
          iMax = i;
          break;
        }
      }
      if (iMin > iMax) iMin = iMax;
      rMin.value = iMin;
      rMax.value = iMax;
      updateTrackFill();
    }

    function highlightYearPills() {
      pillsWrap.querySelectorAll(".year-pill").forEach((btn) => {
        const yr = btn.dataset.year;
        const isMatch =
          yr === "ALL"
            ? state.filters.dateFrom === state.minDate && state.filters.dateTo === state.maxDate
            : state.filters.dateFrom === `${yr}-01-01` &&
              (state.filters.dateTo === `${yr}-12-31` || state.filters.dateTo === getYearEnd(yr));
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
          state.filters.dateFrom = state.minDate;
          state.filters.dateTo = state.maxDate;
        } else {
          state.filters.dateFrom = `${yr}-01-01`;
          state.filters.dateTo = getYearEnd(yr);
        }
        fromEl.value = state.filters.dateFrom;
        toEl.value = state.filters.dateTo;
        state.filters.chartPeriod = null;
        syncSlidersFromDates();
        highlightYearPills();
        updateDashboard();
      });
    });

    rMin.addEventListener("input", () => {
      if (Number(rMin.value) > Number(rMax.value)) rMin.value = rMax.value;
      state.filters.dateFrom = fechas[Number(rMin.value)] || state.minDate;
      fromEl.value = state.filters.dateFrom;
      updateTrackFill();
      highlightYearPills();
      updateDashboard();
    });

    rMax.addEventListener("input", () => {
      if (Number(rMax.value) < Number(rMin.value)) rMax.value = rMin.value;
      state.filters.dateTo = fechas[Number(rMax.value)] || state.maxDate;
      toEl.value = state.filters.dateTo;
      updateTrackFill();
      highlightYearPills();
      updateDashboard();
    });

    fromEl.addEventListener("change", () => {
      state.filters.dateFrom = fromEl.value || state.minDate;
      if (state.filters.dateFrom > state.filters.dateTo) {
        state.filters.dateTo = state.filters.dateFrom;
        toEl.value = state.filters.dateTo;
      }
      state.filters.chartPeriod = null;
      syncSlidersFromDates();
      highlightYearPills();
      updateDashboard();
    });

    toEl.addEventListener("change", () => {
      state.filters.dateTo = toEl.value || state.maxDate;
      if (state.filters.dateTo < state.filters.dateFrom) {
        state.filters.dateFrom = state.filters.dateTo;
        fromEl.value = state.filters.dateFrom;
      }
      state.filters.chartPeriod = null;
      syncSlidersFromDates();
      highlightYearPills();
      updateDashboard();
    });

    state.syncDateUI = () => {
      fromEl.value = state.filters.dateFrom;
      toEl.value = state.filters.dateTo;
      syncSlidersFromDates();
      highlightYearPills();
    };
    state.syncDateUI();
  }

  /* ============ FILTERING ============ */
  function getFiltered(excludeChart = null) {
    const f = state.filters;
    const { tipos, auditores, prestaciones } = state.dims;
    const meta = state.fechaMeta;
    const gran = state.granularity;

    // Convertir filtros de tipo/auditor a booleans por índice para máxima velocidad (30k filas en <2ms)
    const tipoOk = tipos.map((t) => f.tipo.has(t));
    const audOk = auditores.map((a) => f.auditor.has(a));

    const out = [];
    const rows = state.rows;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!tipoOk[r.t] || !audOk[r.a]) continue;

      const fm = meta[r.d];
      if (f.dateFrom && fm.fecha < f.dateFrom) continue;
      if (f.dateTo && fm.fecha > f.dateTo) continue;

      if (f.chartTipo && excludeChart !== "tipo" && tipos[r.t] !== f.chartTipo) continue;
      if (f.chartAuditor && excludeChart !== "auditor" && auditores[r.a] !== f.chartAuditor) continue;
      if (f.chartPrest && excludeChart !== "prest" && prestaciones[r.p] !== f.chartPrest) continue;
      if (f.chartPeriod && excludeChart !== "period") {
        const pk = gran === "year" ? String(fm.y) : gran === "day" ? fm.fecha : fm.ym;
        if (pk !== f.chartPeriod) continue;
      }
      out.push(r);
    }
    return out;
  }

  function hasActiveFilters() {
    const f = state.filters;
    return (
      f.tipo.size !== state.dims.tipos.length ||
      f.auditor.size !== state.dims.auditores.length ||
      f.dateFrom !== state.defaultFromDate ||
      f.dateTo !== state.defaultToDate ||
      Boolean(f.chartPeriod || f.chartTipo || f.chartAuditor || f.chartPrest)
    );
  }

  function resetFilters() {
    state.filters.tipo = new Set(state.dims.tipos);
    state.filters.auditor = new Set(state.dims.auditores);
    state.filters.dateFrom = state.defaultFromDate;
    state.filters.dateTo = state.defaultToDate;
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
    if (state.syncDateUI) state.syncDateUI();
    updateDashboard();
  }

  /* ============ RENDER ============ */
  function renderKPIs(rows) {
    let total = 0;
    const audSet = new Set();
    const prestSet = new Set();
    const ymSet = new Set();
    const meta = state.fechaMeta;

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      total += r.cnt;
      audSet.add(r.a);
      prestSet.add(r.p);
      ymSet.add(meta[r.d].ym);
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
    const meta = state.fechaMeta;
    const gran = state.granularity;
    const byP = new Map();

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const fm = meta[r.d];
      const k = gran === "year" ? String(fm.y) : gran === "day" ? fm.fecha : fm.ym;
      byP.set(k, (byP.get(k) || 0) + r.cnt);
    }

    const keys = Array.from(byP.keys()).sort();
    const labels = keys.map((k) => {
      if (gran === "year") return k;
      if (gran === "day") {
        const [, m, d] = k.split("-");
        return `${d}/${m}`;
      }
      const [y, m] = k.split("-");
      return `${MONTH_SHORT[parseInt(m, 10) - 1]}\n${y}`;
    });

    const active = state.filters.chartPeriod;
    const data = keys.map((k) => ({
      value: byP.get(k),
      periodKey: k,
      itemStyle: { color: active ? (active === k ? BLUE : CYAN_DIM) : BLUE }
    }));

    const showLabels = keys.length <= 35;

    state.charts.trend.setOption({
      animationDuration: 280,
      grid: { top: 28, right: 20, bottom: 36, left: 56 },
      tooltip: {
        trigger: "axis",
        formatter: (items) => {
          const it = items[0];
          if (!it) return "";
          let title = it.data.periodKey;
          if (gran === "month") {
            const [y, m] = title.split("-");
            title = `${MONTH_NAMES[parseInt(m, 10) - 1]} ${y}`;
          } else if (gran === "day") {
            title = formatDateDMY(title);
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
        axisLabel: { fontSize: 10, color: "#334155" }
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
          symbolSize: keys.length > 60 ? 4 : 7,
          lineStyle: { width: 2.8, color: CYAN },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: "rgba(44, 188, 212, 0.35)" },
              { offset: 1, color: "rgba(44, 188, 212, 0.03)" }
            ])
          },
          label: {
            show: showLabels,
            position: "top",
            fontSize: 9.5,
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
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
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
          color: TIPO_COLOR_MAP[name.toUpperCase()] || DONUT_COLORS[i % DONUT_COLORS.length],
          opacity: active && active !== name ? 0.32 : 1
        }
      }));

    state.charts.tipo.setOption({
      animationDuration: 280,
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
    const field = dimKey === "auditores" ? "a" : "p";
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const name = dict[r[field]];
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
      animationDuration: 280,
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
    if (state.filters.chartPeriod) {
      const p = state.granularity === "day" ? formatDateDMY(state.filters.chartPeriod) : state.filters.chartPeriod;
      parts.push(`Periodo: ${p}`);
    }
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
      state.fechaMeta = (raw.dims.fechas || []).map((f) => {
        const y = parseInt(f.slice(0, 4), 10);
        const m = parseInt(f.slice(5, 7), 10);
        return { fecha: f, y, m, ym: f.slice(0, 7) };
      });
      state.rows = (raw.rows || []).map((r) => ({
        d: r[0],
        t: r[1],
        a: r[2],
        p: r[3],
        cnt: r[4]
      }));

      document.getElementById("meta-updated").textContent = `Actualizado: ${raw.updatedAt || "—"}`;

      const fechas = state.dims.fechas || [];
      state.years = Array.from(new Set(state.fechaMeta.map((f) => f.y))).sort((a, b) => a - b);
      state.minDate = fechas[0] || "2025-01-01";
      state.maxDate = fechas[fechas.length - 1] || new Date().toISOString().slice(0, 10);

      // Por defecto igual al PBIX: año del último periodo registrado hasta el último día registrado
      const latestYear = state.years[state.years.length - 1];
      state.defaultFromDate = latestYear ? `${latestYear}-01-01` : state.minDate;
      state.defaultToDate = state.maxDate;

      state.filters.tipo = new Set(state.dims.tipos);
      state.filters.auditor = new Set(state.dims.auditores);
      state.filters.dateFrom = state.defaultFromDate;
      state.filters.dateTo = state.defaultToDate;

      setupPopovers();
      setupDropdown("tipo", state.dims.tipos, "Todos");
      setupDropdown("auditor", state.dims.auditores, "Todos");
      setupDateControls();

      document.getElementById("btn-reset-filters").addEventListener("click", resetFilters);
      const pdfBtn = document.getElementById("btn-export-pdf");
      if (pdfBtn) {
        pdfBtn.addEventListener("click", () => {
          window.exportDashboardToPdf(pdfBtn, "Dashboard Seguros HMA - Auditoría");
        });
      }
      document.querySelectorAll("[data-granularity]").forEach((btn) => {
        btn.addEventListener("click", () => {
          document.querySelectorAll("[data-granularity]").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          state.granularity = btn.dataset.granularity;
          state.filters.chartPeriod = null;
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
