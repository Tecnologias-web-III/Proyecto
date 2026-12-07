import { jsPDF } from "jspdf";

const AZUL = "#0b3552";
const VERDE = "#137a6b";

function tabla(pdf, y, titulo, columnas, anchos, filas) {
  const margen = 14;
  const altoPagina = pdf.internal.pageSize.getHeight();

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(12);
  pdf.setTextColor(AZUL);
  pdf.text(titulo, margen, y);
  y += 7;

  const encabezado = () => {
    pdf.setFillColor(AZUL);
    pdf.rect(margen, y - 5, 182, 7, "F");
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9);
    pdf.setTextColor("#ffffff");
    let x = margen + 2;
    columnas.forEach((col, i) => {
      pdf.text(col, x, y);
      x += anchos[i];
    });
    y += 7;
  };
  encabezado();

  pdf.setFont("helvetica", "normal");
  pdf.setTextColor("#132638");

  if (filas.length === 0) {
    pdf.text("Sin registros.", margen + 2, y);
    return y + 10;
  }

  filas.forEach((fila) => {
    if (y > altoPagina - 20) {
      pdf.addPage();
      y = 20;
      encabezado();
      pdf.setFont("helvetica", "normal");
      pdf.setTextColor("#132638");
    }
    let x = margen + 2;
    fila.forEach((celda, i) => {
      const texto = String(celda ?? "—");
      const maxCaracteres = Math.floor(anchos[i] / 1.9);
      pdf.text(texto.length > maxCaracteres ? `${texto.slice(0, maxCaracteres - 1)}…` : texto, x, y);
      x += anchos[i];
    });
    y += 6;
  });

  return y + 8;
}

export function generarPdfMedicamentos({ paciente, emision, botiquin, reabastecer }) {
  const pdf = new jsPDF({ format: "a4" });

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(16);
  pdf.setTextColor(AZUL);
  pdf.text("Costa Rica Conecta", 14, 18);
  pdf.setFontSize(10);
  pdf.setTextColor(VERDE);
  pdf.text("Reporte de botiquín y medicamentos por reabastecer", 14, 25);
 
  pdf.setFont("helvetica", "normal");
  pdf.setTextColor("#516475");
  pdf.text(`Paciente: ${paciente}`, 14, 33);
  pdf.text(`Emitido: ${emision}`, 14, 39);
  pdf.text(`Medicamentos en botiquín: ${botiquin.length}  |  Por reabastecer: ${reabastecer.length}`, 14, 45);

  const columnas = ["Medicamento", "Dosis", "Presentación", "Frecuencia", "Cant.", "Estado"];
  const anchos = [44, 22, 28, 34, 14, 40];

  let y = 56;
  y = tabla(pdf, y, "Botiquín activo", columnas, anchos, botiquin);
  tabla(pdf, y, "Medicamentos por reabastecer (menos de 5 unidades)", columnas, anchos, reabastecer);

  return pdf;
}