import { jsPDF } from "jspdf";

const AZUL = "#0b3552";
const VERDE = "#137a6b";
const CLARO = "#e3eef6";
const TEXTO = "#132638";
const TENUE = "#516475";
const LINEA = "#d8e2ea";

async function cargarFavicon() {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}img/Favicon.png`);
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

export async function generarPdfNutricion({ paciente, emision, estado, periodo, totalCitas, ultimoImc, filasImc, filasCitas }) {
  const favicon = await cargarFavicon();
  const pdf = new jsPDF({ format: "a4", compress: true });
  const ancho = pdf.internal.pageSize.getWidth();
  const alto = pdf.internal.pageSize.getHeight();
  const m = 16;
  const cont = ancho - m * 2;
  const fin = alto - 24;
  let y = 0;

  pdf.setProperties({ title: "Ficha de Citas y Evolución de IMC", author: "Costa Rica Conecta" });

  const escribir = (val, x, pos, { size = 9.5, color = TEXTO, bold = false, align = "left" } = {}) => {
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    pdf.setFontSize(size);
    pdf.setTextColor(color);
    pdf.text(String(val ?? "—"), x, pos, { align });
  };

  const nuevaPagina = (primera = false) => {
    if (!primera) pdf.addPage();
    if (favicon) pdf.addImage(favicon, "PNG", m, 12, 12, 12, "favicon");
    escribir("Costa Rica Conecta", favicon ? m + 16 : m, 19.5, { size: 13, color: AZUL, bold: true });
    escribir("Salud y Bienestar Nutricional", ancho - m, 19.5, { size: 9.5, color: TENUE, align: "right" });
    pdf.setFillColor(VERDE);
    pdf.rect(m, 27, cont, 0.8, "F");
    escribir("Ficha de Citas y Evolución de IMC", m, 38, { size: 18, color: AZUL, bold: true });
    y = 45;
  };

  const bloqueCampos = (items) => {
    const filas = Math.ceil(items.length / 3);
    pdf.setFillColor(CLARO);
    pdf.roundedRect(m, y, cont, filas * 16 + 3, 2, 2, "F");
    items.forEach(([etiq, val], i) => {
      const x = m + 5 + (i % 3) * (cont / 3);
      const fy = y + Math.floor(i / 3) * 16;
      escribir(etiq, x, fy + 6.5, { size: 8.5, color: TENUE, bold: true });
      escribir(String(val || "—").slice(0, 30), x, fy + 12, { size: 9.5, color: AZUL, bold: true });
    });
    y += filas * 16 + 8;
  };

  const tabla = (titulo, cols, filas, vacio) => {
    if (y + 24 > fin) nuevaPagina();
    escribir(titulo, m, y + 4.5, { size: 12, color: AZUL, bold: true });
    y += 8;
    if (!filas.length) {
      escribir(vacio, m, y + 4, { size: 9.5, color: TENUE });
      y += 10;
      return;
    }
    const cabecera = () => {
      pdf.setFillColor(AZUL);
      pdf.roundedRect(m, y, cont, 8.5, 1.2, 1.2, "F");
      let x = m + 2.5;
      cols.forEach(([etiq, wCol]) => {
        escribir(etiq, x, y + 5.7, { size: 8.5, color: "#ffffff", bold: true });
        x += wCol;
      });
      y += 8.5;
    };
    cabecera();

    filas.forEach((fila, idx) => {
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(8.5);
      const celdas = fila.map((v, i) => pdf.splitTextToSize(String(v ?? "—"), cols[i][1] - 4.5));
      const maxLineas = Math.max(...celdas.map((c) => c.length), 1);
      const altoFila = maxLineas * 4.2 + 4.5;
      if (y + altoFila > fin) { nuevaPagina(); cabecera(); }
      pdf.setFillColor(idx % 2 === 0 ? "#f3f7fa" : "#ffffff");
      pdf.rect(m, y, cont, altoFila, "F");
      let x = m + 2.5;
      celdas.forEach((lineas, i) => {
        lineas.forEach((txt, j) => escribir(txt, x, y + 5 + j * 4.2, { size: 8.5 }));
        x += cols[i][1];
      });
      y += altoFila;
      pdf.setDrawColor(LINEA);
      pdf.line(m, y, ancho - m, y);
    });
    y += 7;
  };

  nuevaPagina(true);
  bloqueCampos([
    ["Paciente", paciente], ["Fecha de emisión", emision], ["Estado filtrado", estado || "Todos"],
    ["Período", periodo], ["Citas incluidas", totalCitas], ["Último IMC", ultimoImc],
  ]);

  tabla("Evolución de peso e IMC",
    [["Fecha", 34], ["Peso", 20], ["Estatura", 20], ["IMC", 18], ["Categoría", 48], ["Variación", 38]],
    filasImc, "No hay registros de peso o IMC en el período seleccionado.");

  tabla("Historial de citas nutricionales",
    [["Fecha / Hora", 35], ["Especialista", 38], ["Clínica", 38], ["Motivo", 44], ["Estado", 23]],
    filasCitas, "No hay citas que coincidan con los filtros seleccionados.");

  const paginas = pdf.getNumberOfPages();
  for (let p = 1; p <= paginas; p++) {
    pdf.setPage(p);
    pdf.setDrawColor(LINEA);
    pdf.line(m, alto - 18, ancho - m, alto - 18);
    escribir("Costa Rica Conecta · Módulo de Nutrición", m, alto - 11, { size: 8.5, color: TENUE });
    escribir(`Página ${p} de ${paginas}`, ancho - m, alto - 11, { size: 8.5, color: TENUE, align: "right" });
  }
  return pdf;
}
