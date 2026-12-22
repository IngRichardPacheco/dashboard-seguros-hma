(() => {
  "use strict";

  const fmtInt = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 0 });
  const fmtMoney = new Intl.NumberFormat("es-PE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  async function loadMeta() {
    try {
      const resp = await fetch(`data/meta.json?t=${Date.now()}`, { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const meta = await resp.json();

      document.getElementById("menu-updated-at").textContent = meta.updatedAt || "—";

      const r = meta.resumen || {};
      if (r.produccion) {
        document.getElementById("stat-produccion").textContent =
          `${fmtInt.format(r.produccion.atenciones)} atenciones · S/ ${(r.produccion.recaudacion / 1_000_000).toFixed(2)}M`;
      }
      if (r.auditoria) {
        document.getElementById("stat-auditoria").textContent =
          `${fmtInt.format(r.auditoria.atenciones)} atenciones auditadas`;
      }
      if (r.tercerizacion) {
        document.getElementById("stat-tercerizacion").textContent =
          `${fmtInt.format(r.tercerizacion.atenciones)} atenciones · S/ ${fmtMoney.format(r.tercerizacion.monto)}`;
      }
    } catch (e) {
      document.getElementById("menu-updated-at").textContent = "Ver detalle en cada módulo";
      ["stat-produccion", "stat-auditoria", "stat-tercerizacion"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.textContent = "Disponible";
      });
    }
  }

  document.addEventListener("DOMContentLoaded", loadMeta);
})();
