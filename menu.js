(() => {
  "use strict";

  async function loadMeta() {
    try {
      const resp = await fetch(`data/meta.json?t=${Date.now()}`, { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const meta = await resp.json();
      document.getElementById("menu-updated-at").textContent = meta.updatedAt || "—";
    } catch (e) {
      document.getElementById("menu-updated-at").textContent = "—";
    }
  }

  document.addEventListener("DOMContentLoaded", loadMeta);
})();
