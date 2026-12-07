import { useState } from "react";
import { FileDown } from "lucide-react";
import PdfExportButton from "../../shared/components/PdfExportButton";
import { crearReporteInfraestructura } from "./infraestructuraPdf";

export default function ReportesPdfView({ reporte }) {
  const [generando, setGenerando] = useState(false); const [error, setError] = useState("");
  const descargar = async () => {
    setGenerando(true); setError("");
    try { const pdf = await crearReporteInfraestructura(reporte); pdf.save(`Reporte-${reporte.id}.pdf`); }
    catch { setError("No se pudo descargar el reporte. Inténtalo de nuevo."); }
    finally { setGenerando(false); }
  };
  if (!reporte) return null;
  return <div className="infra-pdf-action"><PdfExportButton onExport={descargar} className="btn-secondary" disabled={generando} children={<><FileDown size={18} aria-hidden="true" />{generando ? "Generando PDF…" : "Descargar reporte PDF"}</>} />{error && <p className="alert-error" role="alert">{error}</p>}</div>;
}
