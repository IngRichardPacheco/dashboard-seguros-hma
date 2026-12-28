(() => {
  "use strict";

  const MONTH_NAMES = [
    "enero", "febrero", "marzo", "abril", "mayo", "junio",
    "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"
  ];
  const MONTH_SHORT = [
    "Ene", "Feb", "Mar", "Abr", "May", "Jun",
    "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"
  ];

  const CYAN = "#2CBCD4";
  const BLUE_ACTIVE = "#072ECA";
  const CYAN_DIM = "rgba(44, 188, 212, 0.30)";

  const state = {
    raw: null,
    tercerizacion: [],
    consumo: [],
    allDates: [],
    minDate: "",
    maxDate: "",
    filters: {
      empresa: new Set(),
      estado: new Set(),
      tipoSeguro: new Set(),
      dateFrom: "",
      dateTo: "",
      // Cross-filters al hacer clic en los gráficos
      chartPeriod: null,    // "YYYY-MM" o "YYYY"
      chartEmpresa: null,
      chartEstado: null,
      chartProc: null,
      tableSearch: ""
    },
    options: {
      empresa: [],
      estado: [],
      tipoSeguro: []
    },
    granularity: "month", // "month" | "year"
    sort: {
      key: "monto",
      dir: "desc"
    },
    charts: {}
  };

  const fmtInt = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 0 });
  const fmtMoney = new Intl.NumberFormat("es-PE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  function formatSoles(val) {
    return "S/ " + fmtMoney.format(Number(val) || 0);
  }

  function formatCompact(val) {
    const n = Number(val) || 0;
    if (Math.abs(n) >= 1_000_000) return (n / 1_000_000).toFixed(2) + "M";
    if (Math.abs(n) >= 1_000) return (n / 1_000).toFixed(1) + "K";
    return fmtInt.format(n);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function truncateLabel(text, maxLen) {
    const s = String(text || "");
    return s.length > maxLen ? s.slice(0, maxLen - 1) + "…" : s;
  }

  function statusDotClass(estado) {
    const up = String(estado || "").trim().toUpperCase();
    if (up === "FACTURADO") return "dot-facturado";
    if (up === "PENDIENTE") return "dot-pendiente";
    if (up === "OBSERVADO") return "dot-observado";
    if (up === "RECHAZADO") return "dot-rechazado";
    return "dot-otro";
  }

  function enrichData(raw) {
    const terc = (raw.tercerizacion || []).map((r) => {
      const fecha = r.fecha || "";
      const parts = fecha.split("-");
      const anio = parts[0] ? parseInt(parts[0], 10) : 0;
      const mesNum = parts[1] ? parseInt(parts[1], 10) : 0;
      return {
        ...r,
        anio,
        mesNum,
        mesNombre: mesNum >= 1 && mesNum <= 12 ? MONTH_NAMES[mesNum - 1] : "",
        ym: anio && mesNum ? `${anio}-${String(mesNum).padStart(2, "0")}` : "",
        monto: Number(r.monto) || 0
      };
    });

    const cons = (raw.consumo || []).map((c) => ({
      ...c,
      unidades: Number(c.unidades) || 0,
      subtotal: Number(c.subtotal) || 0
    }));

    return { terc, cons };
  }

  function initOptions() {
    const uniq = (arr) =>
      Array.from(new Set(arr.filter((v) => v !== null && v !== undefined && String(v).trim() !== "")))
        .sort((a, b) => a.localeCompare(b, "es"));

    state.options.empresa = uniq(state.tercerizacion.map((r) => r.empresa));
    state.options.estado = uniq(state.tercerizacion.map((r) => r.estado));
    state.options.tipoSeguro = uniq(state.tercerizacion.map((r) => r.tipoSeguro));

    state.filters.empresa = new Set(state.options.empresa);
    state.filters.estado = new Set(state.options.estado);
    state.filters.tipoSeguro = new Set(state.options.tipoSeguro);

    const dates = Array.from(new Set(state.tercerizacion.map((r) => r.fecha).filter(Boolean))).sort();
    state.allDates = dates;
    state.minDate = dates[0] || "2020-01-01";
    state.maxDate = dates[dates.length - 1] || new Date().toISOString().slice(0, 10);
    state.filters.dateFrom = state.minDate;
    state.filters.dateTo = state.maxDate;
  }

  /* ============ SLICERS UI ============ */
  function renderDropdownSlicer(key, allLabel) {
    const listEl = document.getElementById(`list-${key}`);
    const allCheckbox = document.getElementById(`all-${key}`);
    const searchEl = document.getElementById(`search-${key}`);
    const opts = state.options[key];

    function drawList(query = "") {
      const q = query.trim().toLowerCase();
      const filtered = q ? opts.filter((o) => o.toLowerCase().includes(q)) : opts;
      listEl.innerHTML = filtered
        .map((opt) => {
          const checked = state.filters[key].has(opt) ? "checked" : "";
          return `
            <label class="slicer-option">
              <input type="checkbox" data-key="${key}" value="${escapeHtml(opt)}" ${checked} />
              <span>${escapeHtml(opt)}</span>
            </label>
          `;
        })
        .join("");

      listEl.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
        cb.addEventListener("change", () => {
          if (cb.checked) state.filters[key].add(cb.value);
          else state.filters[key].delete(cb.value);
          syncSlicerHeader(key, allLabel);
          updateDashboard();
        });
      });
    }

    allCheckbox.addEventListener("change", () => {
      if (allCheckbox.checked) {
        state.filters[key] = new Set(opts);
      } else {
        state.filters[key].clear();
      }
      drawList(searchEl ? searchEl.value : "");
      syncSlicerHeader(key, allLabel);
      updateDashboard();
    });

    if (searchEl) {
      searchEl.addEventListener("input", () => drawList(searchEl.value));
    }

    drawList();
    syncSlicerHeader(key, allLabel);
  }

  function syncSlicerHeader(key, allLabel) {
    const valEl = document.getElementById(`value-${key}`);
    const allCheckbox = document.getElementById(`all-${key}`);
    const total = state.options[key].length;
    const selected = state.filters[key].size;

    allCheckbox.checked = selected === total && total > 0;
    allCheckbox.indeterminate = selected > 0 && selected < total;

    if (selected === total) {
      valEl.textContent = allLabel;
    } else if (selected === 0) {
      valEl.textContent = "Ninguno";
    } else if (selected === 1) {
      valEl.textContent = Array.from(state.filters[key])[0];
    } else {
      valEl.textContent = `${selected} seleccionados`;
    }
  }

  function setupSlicerPopovers() {
    const keys = ["empresa", "estado", "tipoSeguro"];
    keys.forEach((key) => {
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
          const search = document.getElementById(`search-${key}`);
          if (search) search.focus();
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

  function setupDateSlicer() {
    const fromEl = document.getElementById("date-from");
    const toEl = document.getElementById("date-to");
    const rMin = document.getElementById("range-min");
    const rMax = document.getElementById("range-max");
    const fill = document.getElementById("range-track-fill");

    const maxIdx = Math.max(0, state.allDates.length - 1);
    rMin.min = 0;
    rMin.max = maxIdx;
    rMin.value = 0;
    rMax.min = 0;
    rMax.max = maxIdx;
    rMax.value = maxIdx;

    fromEl.min = state.minDate;
    fromEl.max = state.maxDate;
    fromEl.value = state.minDate;
    toEl.min = state.minDate;
    toEl.max = state.maxDate;
    toEl.value = state.maxDate;

    function updateTrackFill() {
      const denom = maxIdx || 1;
      const p1 = (Number(rMin.value) / denom) * 100;
      const p2 = (Number(rMax.value) / denom) * 100;
      fill.style.left = `${p1}%`;
      fill.style.width = `${Math.max(0, p2 - p1)}%`;
    }

    function syncSlidersFromDates() {
      if (!state.allDates.length) return;
      let iMin = state.allDates.findIndex((d) => d >= state.filters.dateFrom);
      if (iMin < 0) iMin = maxIdx;
      let iMax = maxIdx;
      for (let i = maxIdx; i >= 0; i--) {
        if (state.allDates[i] <= state.filters.dateTo) {
          iMax = i;
          break;
        }
      }
      if (iMin > iMax) iMin = iMax;
      rMin.value = iMin;
      rMax.value = iMax;
      updateTrackFill();
    }

    rMin.addEventListener("input", () => {
      if (Number(rMin.value) > Number(rMax.value)) rMin.value = rMax.value;
      state.filters.dateFrom = state.allDates[Number(rMin.value)] || state.minDate;
      fromEl.value = state.filters.dateFrom;
      updateTrackFill();
      updateDashboard();
    });

    rMax.addEventListener("input", () => {
      if (Number(rMax.value) < Number(rMin.value)) rMax.value = rMin.value;
      state.filters.dateTo = state.allDates[Number(rMax.value)] || state.maxDate;
      toEl.value = state.filters.dateTo;
      updateTrackFill();
      updateDashboard();
    });

    fromEl.addEventListener("change", () => {
      state.filters.dateFrom = fromEl.value || state.minDate;
      if (state.filters.dateFrom > state.filters.dateTo) {
        state.filters.dateTo = state.filters.dateFrom;
        toEl.value = state.filters.dateTo;
      }
      syncSlidersFromDates();
      updateDashboard();
    });

    toEl.addEventListener("change", () => {
      state.filters.dateTo = toEl.value || state.maxDate;
      if (state.filters.dateTo < state.filters.dateFrom) {
        state.filters.dateFrom = state.filters.dateTo;
        fromEl.value = state.filters.dateFrom;
      }
      syncSlidersFromDates();
      updateDashboard();
    });

    updateTrackFill();
    state.syncDateUI = () => {
      fromEl.value = state.filters.dateFrom;
      toEl.value = state.filters.dateTo;
      syncSlidersFromDates();
    };
  }

  /* ============ FILTERING ENGINE ============ */
  function getFilteredData(excludeChart = null) {
    const f = state.filters;

    // Si hay filtro cruzado por procedimiento, obtener los TercerizacionId asociados
    let allowedByProc = null;
    if (f.chartProc && excludeChart !== "proc") {
      allowedByProc = new Set(
        state.consumo
          .filter((c) => c.cpmsDesc === f.chartProc)
          .map((c) => c.tercerizacionId)
      );
    }

    const terc = state.tercerizacion.filter((r) => {
      if (!f.empresa.has(r.empresa)) return false;
      if (!f.estado.has(r.estado)) return false;
      if (!f.tipoSeguro.has(r.tipoSeguro)) return false;
      if (f.dateFrom && r.fecha && r.fecha < f.dateFrom) return false;
      if (f.dateTo && r.fecha && r.fecha > f.dateTo) return false;

      if (f.chartEmpresa && excludeChart !== "empresa" && r.empresa !== f.chartEmpresa) return false;
      if (f.chartEstado && excludeChart !== "estado" && r.estado !== f.chartEstado) return false;
      if (f.chartPeriod && excludeChart !== "period") {
        const key = state.granularity === "year" ? String(r.anio) : r.ym;
        if (key !== f.chartPeriod) return false;
      }
      if (allowedByProc && !allowedByProc.has(r.id)) return false;
      return true;
    });

    const tercIds = new Set(terc.map((r) => r.id));
    const cons = state.consumo.filter((c) => {
      if (!tercIds.has(c.tercerizacionId)) return false;
      if (f.chartProc && excludeChart !== "proc" && c.cpmsDesc !== f.chartProc) return false;
      return true;
    });

    return { terc, cons };
  }

  function hasActiveFilters() {
    const f = state.filters;
    return (
      f.empresa.size !== state.options.empresa.length ||
      f.estado.size !== state.options.estado.length ||
      f.tipoSeguro.size !== state.options.tipoSeguro.length ||
      f.dateFrom !== state.minDate ||
      f.dateTo !== state.maxDate ||
      Boolean(f.chartPeriod || f.chartEmpresa || f.chartEstado || f.chartProc || f.tableSearch.trim())
    );
  }

  function resetAllFilters() {
    state.filters.empresa = new Set(state.options.empresa);
    state.filters.estado = new Set(state.options.estado);
    state.filters.tipoSeguro = new Set(state.options.tipoSeguro);
    state.filters.dateFrom = state.minDate;
    state.filters.dateTo = state.maxDate;
    state.filters.chartPeriod = null;
    state.filters.chartEmpresa = null;
    state.filters.chartEstado = null;
    state.filters.chartProc = null;
    state.filters.tableSearch = "";

    const searchInput = document.getElementById("table-search");
    if (searchInput) searchInput.value = "";
    const empSearch = document.getElementById("search-empresa");
    if (empSearch) empSearch.value = "";

    ["empresa", "estado", "tipoSeguro"].forEach((key) => {
      document.querySelectorAll(`#list-${key} input[type="checkbox"]`).forEach((cb) => {
        cb.checked = true;
      });
    });
    syncSlicerHeader("empresa", "Todas");
    syncSlicerHeader("estado", "Todos");
    syncSlicerHeader("tipoSeguro", "Todos");
    if (state.syncDateUI) state.syncDateUI();

    updateDashboard();
  }

  /* ============ RENDER KPIs ============ */
  function renderKPIs(terc) {
    const atenciones = terc.length;
    const montoTotal = terc.reduce((acc, r) => acc + r.monto, 0);
    const empresas = new Set(terc.map((r) => r.empresa).filter(Boolean)).size;
    const pacientes = new Set(
      terc.map((r) => (r.dni && r.dni.trim() ? r.dni.trim() : r.paciente)).filter(Boolean)
    ).size;

    document.getElementById("kpi-atenciones").textContent = fmtInt.format(atenciones);
    document.getElementById("kpi-monto").textContent = formatSoles(montoTotal);
    document.getElementById("kpi-empresas").textContent = fmtInt.format(empresas);
    document.getElementById("kpi-pacientes").textContent = fmtInt.format(pacientes);
  }

  /* ============ RENDER CHARTS ============ */
  function initCharts() {
    state.charts.trend = echarts.init(document.getElementById("chart-trend"));
    state.charts.empresas = echarts.init(document.getElementById("chart-empresas"));
    state.charts.estados = echarts.init(document.getElementById("chart-estados"));
    state.charts.proc = echarts.init(document.getElementById("chart-procedimientos"));

    state.charts.trend.on("click", (params) => {
      const key = params?.data?.periodKey;
      if (!key) return;
      state.filters.chartPeriod = state.filters.chartPeriod === key ? null : key;
      updateDashboard();
    });

    state.charts.empresas.on("click", (params) => {
      const name = params?.data?.fullName;
      if (!name) return;
      state.filters.chartEmpresa = state.filters.chartEmpresa === name ? null : name;
      updateDashboard();
    });

    state.charts.estados.on("click", (params) => {
      const name = params?.name;
      if (!name) return;
      state.filters.chartEstado = state.filters.chartEstado === name ? null : name;
      updateDashboard();
    });

    state.charts.proc.on("click", (params) => {
      const name = params?.data?.fullName;
      if (!name) return;
      state.filters.chartProc = state.filters.chartProc === name ? null : name;
      updateDashboard();
    });

    window.addEventListener("resize", () => {
      Object.values(state.charts).forEach((ch) => ch && ch.resize());
    });
  }

  function renderTrendChart() {
    const { terc } = getFilteredData("period");
    const byPeriod = new Map();

    for (const r of terc) {
      if (!r.anio) continue;
      const key = state.granularity === "year" ? String(r.anio) : r.ym;
      if (!key) continue;
      byPeriod.set(key, (byPeriod.get(key) || 0) + r.monto);
    }

    const keys = Array.from(byPeriod.keys()).sort();
    const labels = keys.map((k) => {
      if (state.granularity === "year") return k;
      const [y, m] = k.split("-");
      return `${MONTH_SHORT[parseInt(m, 10) - 1]}\n${y}`;
    });

    const activeKey = state.filters.chartPeriod;
    const data = keys.map((k) => ({
      value: Number(byPeriod.get(k).toFixed(2)),
      periodKey: k,
      itemStyle: {
        color: activeKey ? (activeKey === k ? BLUE_ACTIVE : CYAN_DIM) : CYAN,
        borderRadius: [3, 3, 0, 0]
      }
    }));

    const rotateLabels = keys.length > 16;
    state.charts.trend.setOption({
      animationDuration: 300,
      grid: { top: rotateLabels ? 52 : 28, right: 14, bottom: 38, left: 56 },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (items) => {
          const it = items[0];
          if (!it) return "";
          const k = it.data.periodKey;
          let title = k;
          if (state.granularity === "month") {
            const [y, m] = k.split("-");
            title = `${MONTH_NAMES[parseInt(m, 10) - 1]} ${y}`;
          }
          return `<div style="font-weight:700;color:${CYAN};text-transform:capitalize;margin-bottom:3px">${escapeHtml(title)}</div>
                  <div>Monto Registrado: <b>${formatSoles(it.value)}</b></div>`;
        }
      },
      xAxis: {
        type: "category",
        data: labels,
        axisLine: { lineStyle: { color: "#cbd5e1" } },
        axisTick: { show: false },
        axisLabel: {
          fontSize: 10,
          color: "#475569",
          interval: keys.length > 18 ? "auto" : 0
        }
      },
      yAxis: {
        type: "value",
        splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
        axisLabel: {
          fontSize: 10,
          color: "#64748b",
          formatter: (v) => formatCompact(v)
        }
      },
      series: [
        {
          type: "bar",
          barMaxWidth: 36,
          data,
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
          }
        }
      ]
    }, true);
  }

  function renderEmpresasChart() {
    const { terc } = getFilteredData("empresa");
    const byEmp = new Map();
    for (const r of terc) {
      const emp = r.empresa || "SIN EMPRESA";
      byEmp.set(emp, (byEmp.get(emp) || 0) + r.monto);
    }

    const sorted = Array.from(byEmp.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .reverse();

    const activeEmp = state.filters.chartEmpresa;
    const yLabels = sorted.map(([name]) => truncateLabel(name, 26));
    const data = sorted.map(([name, val]) => ({
      value: Number(val.toFixed(2)),
      fullName: name,
      itemStyle: {
        color: activeEmp ? (activeEmp === name ? BLUE_ACTIVE : CYAN_DIM) : CYAN,
        borderRadius: [0, 3, 3, 0]
      }
    }));

    state.charts.empresas.setOption({
      animationDuration: 300,
      grid: { top: 6, right: 56, bottom: 20, left: 8, containLabel: true },
      tooltip: {
        trigger: "item",
        formatter: (p) =>
          `<div style="font-weight:700;max-width:260px;white-space:normal;margin-bottom:3px">${escapeHtml(p.data.fullName)}</div>
           <div>Monto: <b>${formatSoles(p.value)}</b></div>`
      },
      xAxis: {
        type: "value",
        splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
        axisLabel: { fontSize: 9.5, color: "#64748b", formatter: (v) => formatCompact(v) }
      },
      yAxis: {
        type: "category",
        data: yLabels,
        axisLine: { lineStyle: { color: "#cbd5e1" } },
        axisTick: { show: false },
        axisLabel: { fontSize: 10, color: "#334155" }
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
            formatter: (p) => formatCompact(p.value)
          }
        }
      ]
    }, true);
  }

  function renderEstadosChart() {
    const { terc } = getFilteredData("estado");
    const byEst = new Map();
    for (const r of terc) {
      const est = r.estado || "SIN ESTADO";
      byEst.set(est, (byEst.get(est) || 0) + 1);
    }

    const palette = {
      PENDIENTE: "#2CBCD4",
      FACTURADO: "#16A34A",
      OBSERVADO: "#F59E0B",
      RECHAZADO: "#DC2626"
    };
    const fallbackColors = ["#072ECA", "#6366F1", "#14B8A6", "#EC4899"];

    const activeEst = state.filters.chartEstado;
    const data = Array.from(byEst.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, val], idx) => {
        const baseColor = palette[name.toUpperCase()] || fallbackColors[idx % fallbackColors.length];
        return {
          name,
          value: val,
          itemStyle: {
            color: baseColor,
            opacity: activeEst && activeEst !== name ? 0.35 : 1
          }
        };
      });

    state.charts.estados.setOption({
      animationDuration: 300,
      tooltip: {
        trigger: "item",
        formatter: (p) =>
          `<div style="font-weight:700">${escapeHtml(p.name)}</div>
           <div>Atenciones: <b>${fmtInt.format(p.value)}</b> (${p.percent}%)</div>`
      },
      legend: {
        orient: "vertical",
        right: 6,
        top: "middle",
        itemWidth: 10,
        itemHeight: 10,
        textStyle: { fontSize: 10.5, color: "#334155" }
      },
      series: [
        {
          name: "Estado",
          type: "pie",
          radius: ["54%", "78%"],
          center: ["36%", "50%"],
          avoidLabelOverlap: true,
          label: {
            show: true,
            fontSize: 10.5,
            color: "#1e293b",
            formatter: "{c} ({d}%)"
          },
          labelLine: { length: 8, length2: 8 },
          data
        }
      ]
    }, true);
  }

  function renderProcedimientosChart() {
    const { cons } = getFilteredData("proc");
    const byProc = new Map();
    let totalUnits = 0;

    for (const c of cons) {
      const desc = c.cpmsDesc || "SIN DESCRIPCIÓN";
      const prev = byProc.get(desc) || { unidades: 0, subtotal: 0, cpms: c.cpms || "" };
      prev.unidades += c.unidades;
      prev.subtotal += c.subtotal;
      byProc.set(desc, prev);
      totalUnits += c.unidades;
    }

    document.getElementById("proc-total-badge").textContent =
      `Total: ${fmtInt.format(totalUnits)} unid.`;

    const sorted = Array.from(byProc.entries())
      .sort((a, b) => b[1].unidades - a[1].unidades)
      .slice(0, 8)
      .reverse();

    const activeProc = state.filters.chartProc;
    const yLabels = sorted.map(([name]) => truncateLabel(name, 28));
    const data = sorted.map(([name, info]) => ({
      value: info.unidades,
      fullName: name,
      cpms: info.cpms,
      subtotal: info.subtotal,
      itemStyle: {
        color: activeProc ? (activeProc === name ? BLUE_ACTIVE : CYAN_DIM) : CYAN,
        borderRadius: [0, 3, 3, 0]
      }
    }));

    state.charts.proc.setOption({
      animationDuration: 300,
      grid: { top: 6, right: 44, bottom: 20, left: 8, containLabel: true },
      tooltip: {
        trigger: "item",
        formatter: (p) =>
          `<div style="font-weight:700;max-width:290px;white-space:normal;margin-bottom:4px">${escapeHtml(p.data.fullName)}</div>
           ${p.data.cpms ? `<div>CPMS: <b>${escapeHtml(p.data.cpms)}</b></div>` : ""}
           <div>Unidades Consumidas: <b>${fmtInt.format(p.value)}</b></div>
           <div>Subtotal: <b>${formatSoles(p.data.subtotal)}</b></div>`
      },
      xAxis: {
        type: "value",
        splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
        axisLabel: { fontSize: 9.5, color: "#64748b" }
      },
      yAxis: {
        type: "category",
        data: yLabels,
        axisLine: { lineStyle: { color: "#cbd5e1" } },
        axisTick: { show: false },
        axisLabel: { fontSize: 9.5, color: "#334155" }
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

  /* ============ TABLE ============ */
  function getTableRows(terc) {
    const q = state.filters.tableSearch.trim().toLowerCase();
    let rows = q
      ? terc.filter((r) =>
          (r.paciente || "").toLowerCase().includes(q) ||
          (r.factura || "").toLowerCase().includes(q) ||
          (r.dni || "").toLowerCase().includes(q) ||
          (r.empresa || "").toLowerCase().includes(q) ||
          (r.estado || "").toLowerCase().includes(q)
        )
      : [...terc];

    const { key, dir } = state.sort;
    const mult = dir === "asc" ? 1 : -1;

    rows.sort((a, b) => {
      const va = a[key];
      const vb = b[key];
      if (typeof va === "number" && typeof vb === "number") {
        return (va - vb) * mult;
      }
      return String(va || "").localeCompare(String(vb || ""), "es") * mult;
    });

    return rows;
  }

  function renderTable(terc, maxVisibleRows = 0) {
    const rows = getTableRows(terc);
    const tbody = document.getElementById("table-body");
    const totalMonto = rows.reduce((acc, r) => acc + r.monto, 0);

    document.getElementById("table-count-badge").textContent = fmtInt.format(rows.length);
    document.getElementById("table-total-monto").textContent = formatSoles(totalMonto);
    document.getElementById("table-total-rows").textContent = `${fmtInt.format(rows.length)} reg.`;

    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">No se encontraron registros con los filtros actuales.</td></tr>`;
      return;
    }

    const displayRows = maxVisibleRows > 0 && rows.length > maxVisibleRows ? rows.slice(0, maxVisibleRows) : rows;
    const hiddenCount = rows.length - displayRows.length;

    let html = displayRows
      .map((r) => `
        <tr title="${escapeHtml(r.empresa)} | DNI: ${escapeHtml(r.dni)} | CIE10: ${escapeHtml(r.cie10)}">
          <td class="col-num">${r.anio || ""}</td>
          <td style="text-transform:capitalize">${escapeHtml(r.mesNombre)}</td>
          <td>${escapeHtml(r.factura || "—")}</td>
          <td class="paciente-cell" title="${escapeHtml(r.paciente)}">${escapeHtml(r.paciente)}</td>
          <td class="col-num">${formatSoles(r.monto)}</td>
          <td class="col-estado">
            <span class="estado-cell">
              <span>${escapeHtml(r.estado)}</span>
              <span class="status-dot ${statusDotClass(r.estado)}" aria-hidden="true"></span>
            </span>
          </td>
        </tr>
      `)
      .join("");

    if (hiddenCount > 0) {
      html += `
        <tr>
          <td colspan="6" style="text-align:center;font-style:italic;color:#475569;background:#f1f5f9;padding:6px;">
            … y ${fmtInt.format(hiddenCount)} registros adicionales (total filtrado: ${fmtInt.format(rows.length)} registros)
          </td>
        </tr>
      `;
    }

    tbody.innerHTML = html;
  }

  function exportFilteredCsv() {
    const { terc } = getFilteredData();
    const rows = getTableRows(terc);
    const headers = ["Año", "Mes", "Fecha", "Empresa", "TipoSeguro", "Factura", "DNI", "Paciente", "Monto", "Estado"];
    const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;

    const lines = [
      headers.map(csvCell).join(","),
      ...rows.map((r) =>
        [
          r.anio,
          r.mesNombre,
          r.fecha,
          r.empresa,
          r.tipoSeguro,
          r.factura,
          r.dni,
          r.paciente,
          r.monto.toFixed(2),
          r.estado
        ]
          .map(csvCell)
          .join(",")
      )
    ];

    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Tercerizacion_Seguros_HMA_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  /* ============ STATUS BADGES & MASTER UPDATE ============ */
  function updateMetaBadges() {
    const resetBtn = document.getElementById("btn-reset-filters");
    const activePill = document.getElementById("meta-active-filters");
    const active = hasActiveFilters();

    resetBtn.classList.toggle("hidden", !active);

    const crossLabels = [];
    if (state.filters.chartPeriod) crossLabels.push(`Periodo: ${state.filters.chartPeriod}`);
    if (state.filters.chartEmpresa) crossLabels.push(`Empresa: ${truncateLabel(state.filters.chartEmpresa, 22)}`);
    if (state.filters.chartEstado) crossLabels.push(`Estado: ${state.filters.chartEstado}`);
    if (state.filters.chartProc) crossLabels.push(`Proc: ${truncateLabel(state.filters.chartProc, 22)}`);

    if (crossLabels.length) {
      activePill.textContent = "Filtro gráfico: " + crossLabels.join(" · ");
      activePill.classList.remove("hidden");
    } else {
      activePill.classList.add("hidden");
    }
  }

  function updateDashboard() {
    const { terc } = getFilteredData();
    renderKPIs(terc);
    renderTrendChart();
    renderEmpresasChart();
    renderEstadosChart();
    renderProcedimientosChart();
    renderTable(terc);
    updateMetaBadges();
  }

  /* ============ EVENTS & BOOTSTRAP ============ */
  function setupControls() {
    document.getElementById("btn-reset-filters").addEventListener("click", resetAllFilters);

    document.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.granularity = btn.dataset.granularity;
        state.filters.chartPeriod = null;
        updateDashboard();
      });
    });

    document.getElementById("table-search").addEventListener("input", (e) => {
      state.filters.tableSearch = e.target.value;
      const { terc } = getFilteredData();
      renderTable(terc);
      updateMetaBadges();
    });

    const exportCsvBtn = document.getElementById("btn-export-csv");
    if (exportCsvBtn) exportCsvBtn.addEventListener("click", exportFilteredCsv);

    const pdfBtn = document.getElementById("btn-export-pdf");
    if (pdfBtn) {
      pdfBtn.addEventListener("click", () => {
        window.exportDashboardToPdf(pdfBtn, "Dashboard Seguros HMA - Tercerizacion", {
          beforeCapture: () => {
            const { terc } = getFilteredData();
            renderTable(terc, 13);
            Object.values(state.charts).forEach((ch) => ch && ch.resize());
          },
          afterCapture: () => {
            const { terc } = getFilteredData();
            renderTable(terc);
          }
        });
      });
    }

    document.querySelectorAll("#detail-table thead th.sortable").forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.dataset.sort;
        if (state.sort.key === key) {
          state.sort.dir = state.sort.dir === "asc" ? "desc" : "asc";
        } else {
          state.sort.key = key;
          state.sort.dir = key === "monto" || key === "anio" ? "desc" : "asc";
        }
        document.querySelectorAll("#detail-table thead th.sortable").forEach((h) => {
          h.classList.remove("active-sort");
          h.querySelector(".sort-ind").textContent = "";
        });
        th.classList.add("active-sort");
        th.querySelector(".sort-ind").textContent = state.sort.dir === "asc" ? "▲" : "▼";

        const { terc } = getFilteredData();
        renderTable(terc);
      });
    });
  }

  async function boot() {
    try {
      const resp = await fetch(`data/tercerizacion.json?t=${Date.now()}`, { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} al cargar tercerizacion.json`);
      const raw = await resp.json();
      state.raw = raw;

      const { terc, cons } = enrichData(raw);
      state.tercerizacion = terc;
      state.consumo = cons;

      document.getElementById("meta-updated").textContent =
        `Actualizado: ${raw.updatedAt || "—"}`;

      initOptions();
      setupSlicerPopovers();
      renderDropdownSlicer("empresa", "Todas");
      renderDropdownSlicer("estado", "Todos");
      renderDropdownSlicer("tipoSeguro", "Todos");
      setupDateSlicer();
      setupControls();
      initCharts();
      updateDashboard();
    } catch (err) {
      const banner = document.getElementById("error-banner");
      banner.textContent = `No se pudieron cargar los datos del dashboard: ${err.message}. Ejecuta actualizar_dashboard.bat o abre la página desde un servidor web (ver_local.bat / GitHub Pages).`;
      banner.classList.remove("hidden");
    }
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
