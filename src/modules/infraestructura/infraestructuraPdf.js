import { jsPDF } from "jspdf";
import { cargarFavicon } from "../tramites/comprobanteTramite";
import { fechaVisible } from "./infraestructuraData";

const azul = "#0b3552"; const verde = "#137a6b"; const claro = "#e3eef6"; const texto = "#132638"; const tenue = "#516475"; const linea = "#d8e2ea";

async function imagenComoDataUrl(url) {
  if (!url) return null;
  try {
    const respuesta = await fetch(url); const blob = await respuesta.blob();
    return await new Promise((resolve, reject) => { const lector = new FileReader(); lector.onload = () => resolve(lector.result); lector.onerror = reject; lector.readAsDataURL(blob); });
  } catch { return null; }
}

export async function crearReporteInfraestructura(reporte) {
  const favicon = await cargarFavicon();
  const pdf = new jsPDF({ format: "a4", compress: true });
  const ancho = pdf.internal.pageSize.getWidth(); const alto = pdf.internal.pageSize.getHeight(); const margen = 16; const contenido = ancho - margen * 2;
  let y = 49;
  pdf.setProperties({ title: `Reporte de infraestructura · ${reporte.titulo}`, author: "Costa Rica Conecta" });
  const escribir = (valor, x, posicion, opciones = {}) => { pdf.setFont("helvetica", opciones.fuerte ? "bold" : "normal"); pdf.setFontSize(opciones.tamano || 10); pdf.setTextColor(opciones.color || texto); pdf.text(String(valor ?? "—"), x, posicion, { align: opciones.align || "left" }); };
  pdf.addImage(favicon, "PNG", margen, 12, 13, 13, "favicon"); escribir("Costa Rica Conecta", margen + 17, 20, { tamano: 13, color: azul, fuerte: true }); escribir("Infraestructura cantonal", ancho - margen, 20, { color: tenue, align: "right" }); pdf.setFillColor(verde); pdf.rect(margen, 29, contenido, .8, "F"); escribir("Reporte de incidencia", margen, 41, { tamano: 21, color: azul, fuerte: true });
  pdf.setFillColor(claro); pdf.roundedRect(margen, y, contenido, 34, 2, 2, "F");
  [["Título", reporte.titulo], ["Categoría", reporte.categoria || "Infraestructura"], ["Prioridad", reporte.prioridad || reporte.severidad || "Media"], ["Estado", reporte.estado || "Pendiente"], ["Fecha", fechaVisible(reporte.creadoEn)], ["Vecinos afectados", (reporte.vecinosConfirmaron || []).length]].forEach(([etiqueta, valor], indice) => { const x = margen + 5 + (indice % 3) * contenido / 3; const fila = y + Math.floor(indice / 3) * 17; escribir(etiqueta, x, fila + 7, { tamano: 9, color: tenue, fuerte: true }); escribir(valor, x, fila + 13, { color: azul, fuerte: true }); });
  y += 43;
  const seccion = (titulo) => { escribir(titulo, margen, y + 5, { tamano: 13, color: azul, fuerte: true }); y += 10; };
  const parrafo = (valor) => { for (const lineaTexto of pdf.splitTextToSize(String(valor || "—"), contenido)) { escribir(lineaTexto, margen, y + 4); y += 5; } y += 5; };
  seccion("Descripción"); parrafo(reporte.descripcion);
  seccion("Ubicación"); parrafo(`Latitud: ${reporte.latitud ?? "—"} · Longitud: ${reporte.longitud ?? "—"}`);
  if (reporte.fotoURL) { const imagen = await imagenComoDataUrl(reporte.fotoURL); if (imagen) { seccion("Evidencia fotográfica"); const maxAncho = 120; const maxAlto = 75; const propiedades = pdf.getImageProperties(imagen); const escala = Math.min(maxAncho / propiedades.width, maxAlto / propiedades.height); const anchoImagen = propiedades.width * escala; const altoImagen = propiedades.height * escala; const formato = imagen.startsWith("data:image/png") ? "PNG" : "JPEG"; pdf.addImage(imagen, formato, margen, y, anchoImagen, altoImagen, "evidencia", "FAST"); y += altoImagen + 8; } }
  pdf.setDrawColor(linea); pdf.line(margen, alto - 19, ancho - margen, alto - 19); escribir("Costa Rica Conecta", margen, alto - 12, { tamano: 9, color: tenue }); escribir("Página 1 de 1", ancho - margen, alto - 12, { tamano: 9, color: tenue, align: "right" });
  return pdf;
}

