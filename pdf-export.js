(() => {
  "use strict";

  async function exportDashboardToPdf(buttonEl, fileNameBase) {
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
      // Si html2canvas o jsPDF no cargaron desde CDN, usar impresión nativa a PDF
      if (typeof window.html2canvas !== "function" || !window.jspdf || !window.jspdf.jsPDF) {
        window.print();
        return;
      }

      document.body.classList.add("pdf-capturing");
      // Pequeña pausa para que se apliquen estilos limpios antes de capturar
      await new Promise((r) => setTimeout(r, 120));

      const canvas = await window.html2canvas(shell, {
        scale: 2,
        useCORS: true,
        allowTaint: false,
        backgroundColor: "#eef5f8",
        logging: false,
        windowWidth: Math.max(shell.scrollWidth, 1280)
      });

      const imgData = canvas.toDataURL("image/png");
      const { jsPDF } = window.jspdf;

      // Orientación horizontal A4 ajustada con márgenes limpios
      const pdf = new jsPDF({
        orientation: "landscape",
        unit: "mm",
        format: "a4",
        compress: true
      });

      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 6;
      const maxW = pageW - margin * 2;
      const maxH = pageH - margin * 2;

      const imgRatio = canvas.width / canvas.height;
      let renderW = maxW;
      let renderH = renderW / imgRatio;

      if (renderH <= maxH) {
        // Cabe completo en 1 sola hoja A4 horizontal (ideal para reportes ejecutivos)
        const offsetY = margin + (maxH - renderH) / 2;
        pdf.addImage(imgData, "PNG", margin, offsetY, renderW, renderH, undefined, "FAST");
      } else {
        // Si es más alto (ej. Producción Tab 1 con todos los paneles), ajustar para 1 página si es <= 1.35x, sino dividir limpiamente
        if (renderH <= maxH * 1.35) {
          renderH = maxH;
          renderW = renderH * imgRatio;
          const offsetX = margin + (maxW - renderW) / 2;
          pdf.addImage(imgData, "PNG", offsetX, margin, renderW, renderH, undefined, "FAST");
        } else {
          let heightLeft = renderH;
          let position = margin;
          pdf.addImage(imgData, "PNG", margin, position, renderW, renderH, undefined, "FAST");
          heightLeft -= maxH;
          while (heightLeft > 2) {
            position = margin - (renderH - heightLeft);
            pdf.addPage();
            pdf.addImage(imgData, "PNG", margin, position, renderW, renderH, undefined, "FAST");
            heightLeft -= maxH;
          }
        }
      }

      pdf.save(`${fileNameBase}.pdf`);
    } catch (err) {
      console.error("Error generando PDF, usando diálogo de impresión:", err);
      window.print();
    } finally {
      document.body.classList.remove("pdf-capturing");
      document.title = prevTitle;
      if (buttonEl) {
        buttonEl.disabled = false;
        buttonEl.textContent = origText;
      }
    }
  }

  window.exportDashboardToPdf = exportDashboardToPdf;
})();
