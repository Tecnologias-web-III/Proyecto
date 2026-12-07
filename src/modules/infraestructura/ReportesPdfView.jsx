import PdfExportButton from "../../shared/components/PdfExportButton";
import { fechaVisible } from "./infraestructuraData";

export default function ReportesPdfView({ reportes = [], filtros = "" }) {
  const contenido = [
    "Costa Rica Conecta · Reporte de infraestructura",
    filtros ? `Filtros aplicados: ${filtros}` : "Todos los reportes filtrados",
    `Total: ${reportes.length}`,
    "",
    ...reportes.map((reporte, indice) => [
      `${indice + 1}. ${reporte.titulo || "Sin título"}`,
      `Categoría: ${reporte.categoria || "Infraestructura"} · Prioridad: ${reporte.prioridad || reporte.severidad || "Media"} · Estado: ${reporte.estado || "Pendiente"}`,
      `Fecha: ${fechaVisible(reporte.creadoEn)}`,
      `Descripción: ${reporte.descripcion || "Sin descripción"}`,
      `Coordenadas: ${reporte.latitud ?? "—"}, ${reporte.longitud ?? "—"}`,
      `Vecinos afectados: ${(reporte.vecinosConfirmaron || []).length}`,
      "",
    ].join("\n")),
  ].join("\n");
  return <PdfExportButton title="Reporte de infraestructura" data={contenido} />;
}
