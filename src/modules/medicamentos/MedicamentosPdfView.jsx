import { useEffect, useState } from "react";
import { FileDown } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import MedicamentosNav from "./MedicamentosNav";
import { esStockCritico, observarMedicamentos } from "./medicamentosData";
import { generarPdfMedicamentos } from "./medicamentosPdf";
import "./medicamentos.css";

export default function MedicamentosPdfView() {
  const { user, userData } = useAuth();
  const [medicamentos, setMedicamentos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user?.uid) return undefined;
    return observarMedicamentos(
      user.uid,
      (lista) => {
        setMedicamentos(lista);
        setCargando(false);
      },
      () => {
        setError("No se pudieron cargar los datos del reporte.");
        setCargando(false);
      },
    );
  }, [user?.uid]);

  const paciente = userData?.nombre || user?.displayName || user?.email || "Ciudadano";
  const emision = new Intl.DateTimeFormat("es-CR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Costa_Rica",
  }).format(new Date());

  const reabastecer = medicamentos.filter(esStockCritico);
  const aFila = (m) => [
    m.nombre,
    m.dosis,
    m.presentacion,
    m.frecuencia,
    m.cantidadDisponible,
    esStockCritico(m) ? "Stock Crítico" : "Stock Suficiente",
  ];

  function descargar() {
    try {
      const pdf = generarPdfMedicamentos({
        paciente,
        emision,
        botiquin: medicamentos.map(aFila),
        reabastecer: reabastecer.map(aFila),
      });
      pdf.save("Reporte-Botiquin.pdf");
    } catch {
      setError("No se pudo generar el PDF. Intenta de nuevo.");
    }
  }

  return (
    <section className="page-container nutricion-page">
      <header className="nutricion-header">
        <div>
          <h1>Reporte del botiquín</h1>
          <p>Botiquín activo y medicamentos que hay que reabastecer, listo para descargar en PDF.</p>
        </div>
        <button type="button" className="btn-primary" disabled={cargando || medicamentos.length === 0} onClick={descargar}>
          <FileDown size={17} aria-hidden="true" /> Descargar PDF
        </button>
      </header>
      <MedicamentosNav />

      {error && <div className="alert-error" role="alert">{error}</div>}
      {cargando && <p role="status">Cargando reporte…</p>}

      {!cargando && (
        <article className="placeholder-card nutricion-section">
          <div className="nutricion-card-head">
            <div>
              <span className="nutricion-badge is-completed">Costa Rica Conecta · Reporte 3</span>
              <h2 style={{ marginTop: "0.45rem" }}>Botiquín de {paciente}</h2>
            </div>
            <small className="text-muted">Emitido: {emision}</small>
          </div>

          <div className="nutricion-section">
            <h3>Botiquín activo ({medicamentos.length})</h3>
            {medicamentos.length === 0 ? (
              <div className="nutricion-empty">No tienes medicamentos registrados.</div>
            ) : (
              <div className="nutricion-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Medicamento</th><th>Dosis</th><th>Presentación</th>
                      <th>Frecuencia</th><th>Cantidad</th><th>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {medicamentos.map((m) => (
                      <tr key={m.id}>
                        <td>{m.nombre}</td>
                        <td>{m.dosis}</td>
                        <td>{m.presentacion}</td>
                        <td>{m.frecuencia}</td>
                        <td>{m.cantidadDisponible}</td>
                        <td>
                          <span className={`nutricion-badge ${esStockCritico(m) ? "is-high" : "is-ok"}`}>
                            {esStockCritico(m) ? "Stock Crítico" : "Stock Suficiente"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="nutricion-section">
            <h3>Por reabastecer ({reabastecer.length})</h3>
            {reabastecer.length === 0 ? (
              <div className="nutricion-empty">No hay medicamentos con stock crítico.</div>
            ) : (
              <div className="nutricion-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Medicamento</th><th>Dosis</th><th>Unidades que quedan</th></tr>
                  </thead>
                  <tbody>
                    {reabastecer.map((m) => (
                      <tr key={m.id}>
                        <td>{m.nombre}</td>
                        <td>{m.dosis}</td>
                        <td>{m.cantidadDisponible}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </article>
      )}
    </section>
  );
} 