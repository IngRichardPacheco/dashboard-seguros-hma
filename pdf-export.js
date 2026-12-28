(() => {
  "use strict";

  function addCanvasToPdfPage(pdf, canvas, margin, footerText) {
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const footerH = footerText ? 5 : 0;
    const maxW = pageW - margin * 2;
    const maxH = pageH - margin * 2 - footerH;

    const imgData = canvas.toDataURL("image/png");
    const imgRatio = canvas.width / canvas.height;
    let renderW = maxW;
    let renderH = renderW / imgRatio;

    if (renderH > maxH) {
      renderH = maxH;
      renderW = renderH * imgRatio;
    }

    const offsetX = margin + (maxW - renderW) / 2;
    const offsetY = margin + (maxH - renderH) / 2;
    pdf.addImage(imgData, "PNG", offsetX, offsetY, renderW, renderH, undefined, "FAST");

    if (footerText) {
      pdf.setFontSize(8);
      pdf.setTextColor(100, 116, 139);
      pdf.text(footerText, pageW - margin, pageH - 3.5, { align: "right" });
    }
  }

  async function exportDashboardToPdf(buttonEl, fileNameBase, options = {}) {
    const shell = document.querySelector(".dashboard-shell");
    if (!shell) return;

    const origText = buttonEl ? buttonEl.textContent : "";
    if (buttonEl) {
      buttonEl.disabled = true;
      buttonEl.textContent = "⏳ Generando PDF...";
    }

    const prevTitle = document.title;
    document.title = fileNameBase;

    try {
      if (typeof window.html2canvas !== "function" || !window.jspdf || !window.jspdf.jsPDF) {
        window.print();
        return;
      }

      document.body.classList.add("pdf-capturing");
      if (typeof options.beforeCapture === "function") {
        await options.beforeCapture();
      }
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await new Promise((r) => setTimeout(r, 150));

      const canvas = await window.html2canvas(shell, {
        scale: 2,
        useCORS: true,
        allowTaint: false,
        backgroundColor: "#eef5f8",
        logging: false,
        windowWidth: Math.max(shell.scrollWidth, 1340)
      });

      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF({
        orientation: "landscape",
        unit: "mm",
        format: "a4",
        compress: true
      });

      addCanvasToPdfPage(pdf, canvas, 6, `${fileNameBase} — Página 1 de 1`);
      pdf.save(`${fileNameBase}.pdf`);
    } catch (err) {
      console.error("Error generando PDF, usando diálogo de impresión:", err);
      window.print();
    } finally {
      if (typeof options.afterCapture === "function") {
        options.afterCapture();
      }
      document.body.classList.remove("pdf-capturing");
      document.title = prevTitle;
      if (buttonEl) {
        buttonEl.disabled = false;
        buttonEl.textContent = origText;
      }
    }
  }

  async function exportMultiViewToPdf(buttonEl, fileNameBase, views, prepareViewFn, restoreFn) {
    const shell = document.querySelector(".dashboard-shell");
    if (!shell || !views || !views.length) return;

    const origText = buttonEl ? buttonEl.textContent : "";
    if (buttonEl) {
      buttonEl.disabled = true;
      buttonEl.textContent = `⏳ Preparando PDF (0/${views.length})...`;
    }

    const prevTitle = document.title;
    document.title = fileNameBase;
    const bannerEl = document.getElementById("pdf-section-banner");

    try {
      if (typeof window.html2canvas !== "function" || !window.jspdf || !window.jspdf.jsPDF) {
        window.print();
        return;
      }

      document.body.classList.add("pdf-capturing");
      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF({
        orientation: "landscape",
        unit: "mm",
        format: "a4",
        compress: true
      });

      const total = views.length;
      for (let i = 0; i < total; i++) {
        const view = views[i];
        if (buttonEl) {
          buttonEl.textContent = `⏳ Generando PDF (${i + 1}/${total})...`;
        }

        const rangeLabel = await prepareViewFn(view, i);
        if (bannerEl) {
          bannerEl.textContent = rangeLabel ? `${view.title}  |  ${rangeLabel}` : view.title;
        }

        // Esperar doble frame + breve pausa para asegurar render completo de todos los canvas ECharts
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        await new Promise((r) => setTimeout(r, 220));

        const canvas = await window.html2canvas(shell, {
          scale: 2,
          useCORS: true,
          allowTaint: false,
          backgroundColor: "#eef5f8",
          logging: false,
          windowWidth: Math.max(shell.scrollWidth, 1340)
        });

        if (i > 0) pdf.addPage("a4", "landscape");
        addCanvasToPdfPage(pdf, canvas, 6, `${fileNameBase} — ${view.title} (Página ${i + 1} de ${total})`);
      }

      pdf.save(`${fileNameBase}.pdf`);
    } catch (err) {
      console.error("Error generando PDF multi-vista:", err);
      alert("Ocurrió un error al generar el PDF. Intenta recargar la página (Ctrl + F5).");
    } finally {
      document.body.classList.remove("pdf-capturing");
      if (bannerEl) bannerEl.textContent = "";
      if (typeof restoreFn === "function") {
        restoreFn();
      }
      document.title = prevTitle;
      if (buttonEl) {
        buttonEl.disabled = false;
        buttonEl.textContent = origText;
      }
    }
  }

  window.exportDashboardToPdf = exportDashboardToPdf;
  window.exportMultiViewToPdf = exportMultiViewToPdf;
})();
