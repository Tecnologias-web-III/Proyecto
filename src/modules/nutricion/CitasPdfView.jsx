import { useEffect, useMemo, useState } from "react";
import { ExternalLink, FileDown } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import NutricionNav from "./NutricionNav";
import {
  ESTADOS_CITA, claseEstadoCita, formatearFechaCita, nivelImc,
  normalizarTexto, numeroValido, observarAntropometria, observarCitas,
} from "./nutricionData";
import { generarPdfNutricion } from "./nutricionPdf";
import "./nutricion.css";

const variacion = (actual, previo, unidad) => {
  if (actual === null || previo === null) return "—";
  const diff = Number((actual - previo).toFixed(1));
  return diff === 0 ? `0.0 ${unidad}` : `${diff > 0 ? "+" : ""}${diff.toFixed(1)} ${unidad}`;
};

export default function CitasPdfView() {
  const { user, userData } = useAuth();
  const [citas, setCitas] = useState([]);
  const [mediciones, setMediciones] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState(false);
  const [estado, setEstado] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [generando, setGenerando] = useState(false);
  const [errorPdf, setErrorPdf] = useState("");

  useEffect(() => {
    if (!user?.uid) return undefined;
    setCargando(true);
    const unsubscribeCitas = observarCitas(
      user.uid,
      (lista) => { setCitas(lista); setCargando(false); setErrorCarga(false); },
      () => { setErrorCarga(true); setCargando(false); },
    );
    const unsubscribeMediciones = observarAntropometria(
      user.uid,
      (lista) => { setMediciones(lista); setCargando(false); setErrorCarga(false); },
      () => { setErrorCarga(true); setCargando(false); },
    );
    return () => { unsubscribeCitas(); unsubscribeMediciones(); };
  }, [user?.uid]);

  const rangoInvalido = Boolean(desde && hasta && desde > hasta);
  const paciente = userData?.nombre || user?.displayName || user?.email || "Paciente";
  const emision = useMemo(() => new Intl.DateTimeFormat("es-CR", {
    dateStyle: "medium", timeStyle: "short", timeZone: "America/Costa_Rica",
  }).format(new Date()), []);

  const estadosDisponibles = useMemo(() => {
    const extras = citas.map((c) => c.estado).filter((e) => e && !ESTADOS_CITA.includes(e));
    return [...ESTADOS_CITA, ...new Set(extras)];
  }, [citas]);

  const citasFiltradas = useMemo(() => {
    if (rangoInvalido) return [];
    return citas.filter((c) => {
      const f = c.fechaCita || "";
      return (!estado || normalizarTexto(c.estado) === normalizarTexto(estado))
        && (!desde || f >= desde) && (!hasta || f <= hasta);
    });
  }, [citas, estado, desde, hasta, rangoInvalido]);

  const evolucionImc = useMemo(() => mediciones.filter((registro) => {
    const fechaRegistro = registro.fechaDia || registro.fecha || "";
    return (!desde || fechaRegistro >= desde) && (!hasta || fechaRegistro <= hasta);
  }).reverse(), [desde, hasta, mediciones]);

  const ultimoImcReg = evolucionImc[evolucionImc.length - 1];
  const ultimoImcTexto = ultimoImcReg?.imc != null
    ? `${ultimoImcReg.imc} (${ultimoImcReg.categoriaImc || "Calculado"})`
    : "Sin datos";
  const periodoTexto = desde || hasta ? `${desde || "Inicio"} al ${hasta || "Hoy"}` : "Todo el historial";

  const construirPdf = () => generarPdfNutricion({
    paciente, emision, estado, periodo: periodoTexto,
    totalCitas: citasFiltradas.length, ultimoImc: ultimoImcTexto,
    filasImc: evolucionImc.map((c, i) => [
      formatearFechaCita(c.fecha || c.fechaDia),
      c.peso != null ? `${c.peso} kg` : "—",
      c.estaturaCm != null ? `${c.estaturaCm} cm` : `${Math.round(Number(c.estatura) * 100)} cm`,
      c.imc ?? "—",
      c.categoriaImc || "—",
      i === 0 ? "Inicial" : variacion(numeroValido(c.peso), numeroValido(evolucionImc[i - 1].peso), "kg"),
    ]),
    filasCitas: citasFiltradas.map((c) => [
      formatearFechaCita(c.fechaAsignada || c.fechaCita || c.fecha, c.horaAsignada || c.horaCita),
      c.doctorAsignadoNombre || c.doctorAsignado || c.nombreEspecialista || c.especialista || "—",
      c.clinica || "—",
      c.motivo || c.descripcion || "—",
      c.estado || "Pendiente",
    ]),
  });

  async function descargar() {
    setErrorPdf("");
    setGenerando(true);
    try {
      const pdf = await construirPdf();
      pdf.save("Ficha-Citas-y-Evolucion-IMC.pdf");
    } catch {
      setErrorPdf("No se pudo generar el archivo PDF. Inténtalo de nuevo.");
    } finally {
      setGenerando(false);
    }
  }

  async function abrirEnPestana() {
    setErrorPdf("");
    const ventana = window.open("", "_blank");
    if (!ventana) { setErrorPdf("El navegador bloqueó la pestaña emergente."); return; }
    ventana.opener = null;
    setGenerando(true);
    try {
      const pdf = await construirPdf();
      const url = URL.createObjectURL(pdf.output("blob"));
      ventana.location.replace(url);
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      ventana.close();
      setErrorPdf("No se pudo abrir la vista previa del PDF.");
    } finally {
      setGenerando(false);
    }
  }

  return (
    <section className="page-container nutricion-page">
      <header className="nutricion-header">
        <div>
          <h1>Ficha de Historial y Evolución de IMC</h1>
          <p>Visualiza tu reporte nutricional en pantalla y expórtalo a PDF con un clic.</p>
        </div>
        <div className="nutricion-actions">
          <button type="button" className="btn-primary" disabled={cargando || rangoInvalido || generando} onClick={descargar}>
            <FileDown size={17} aria-hidden="true" /> {generando ? "Generando…" : "Descargar PDF"}
          </button>
          <button type="button" className="btn-secondary" disabled={cargando || rangoInvalido || generando} onClick={abrirEnPestana}>
            <ExternalLink size={16} aria-hidden="true" /> Ver PDF
          </button>
        </div>
      </header>
      <NutricionNav />

      <section className="placeholder-card nutricion-section" style={{ borderTop: 0, paddingTop: "1.35rem" }}>
        <h2>Filtros del reporte</h2>
        <div className="nutricion-grid">
          <label className="nutricion-field">Estado
            <select value={estado} onChange={(e) => setEstado(e.target.value)}>
              <option value="">Todos los estados</option>
              {estadosDisponibles.map((est) => <option key={est}>{est}</option>)}
            </select>
          </label>
          <label className="nutricion-field">Desde <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
          <label className="nutricion-field">Hasta <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
        </div>
        {rangoInvalido && <div className="alert-error" role="alert">La fecha inicial debe ser anterior o igual a la final.</div>}
        {errorPdf && <div className="alert-error" role="alert">{errorPdf}</div>}
      </section>

      {cargando && <p role="status">Cargando ficha nutricional…</p>}
      {errorCarga && <div className="alert-error" role="alert">No se pudieron cargar los datos para el reporte.</div>}

      {!cargando && !errorCarga && !rangoInvalido && (
        <article className="placeholder-card nutricion-page" aria-label="Ficha de reporte en pantalla">
          <div className="nutricion-card-head">
            <div>
              <span className="nutricion-badge is-completed">Costa Rica Conecta · Reporte 2</span>
              <h2 style={{ marginTop: "0.45rem" }}>Ficha clínica de {paciente}</h2>
            </div>
            <small className="text-muted">Emitido: {emision}</small>
          </div>

          <div className="nutricion-kpis">
            <div className="placeholder-card nutricion-kpi"><span>Período</span><strong style={{ fontSize: "1.1rem" }}>{periodoTexto}</strong></div>
            <div className="placeholder-card nutricion-kpi"><span>Citas filtradas</span><strong>{citasFiltradas.length}</strong></div>
            <div className="placeholder-card nutricion-kpi"><span>Último IMC</span><strong>{ultimoImcReg?.imc ?? "—"}</strong><small>{ultimoImcReg?.categoriaImc || "Sin medición"}</small></div>
          </div>

          <div className="nutricion-section">
            <h3>Evolución de peso e IMC</h3>
            {!evolucionImc.length ? <div className="nutricion-empty">Sin mediciones de peso o IMC en este filtro.</div> : (
              <div className="nutricion-table-wrap">
                <table className="data-table">
                  <thead><tr><th>Fecha</th><th>Peso</th><th>Estatura</th><th>IMC</th><th>Categoría</th><th>Variación</th></tr></thead>
                  <tbody>
                    {evolucionImc.map((c, i) => (
                      <tr key={c.id}>
                        <td>{formatearFechaCita(c.fecha)}</td>
                        <td>{c.peso != null ? `${c.peso} kg` : "—"}</td>
                        <td>{c.estaturaCm != null ? `${c.estaturaCm} cm` : `${Math.round(Number(c.estatura) * 100)} cm`}</td>
                        <td>{c.imc ?? "—"}</td>
                        <td>{c.categoriaImc ? <span className={`nutricion-badge is-${nivelImc(c.imc)}`}>{c.categoriaImc}</span> : "—"}</td>
                        <td>{i === 0 ? "Inicial" : variacion(numeroValido(c.peso), numeroValido(evolucionImc[i - 1].peso), "kg")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="nutricion-section">
            <h3>Historial de citas nutricionales</h3>
            {!citasFiltradas.length ? <div className="nutricion-empty">No hay citas en este filtro.</div> : (
              <div className="nutricion-table-wrap">
                <table className="data-table">
                  <thead><tr><th>Fecha / Hora</th><th>Especialista</th><th>Clínica</th><th>Motivo</th><th>Estado</th></tr></thead>
                  <tbody>
                    {citasFiltradas.map((c) => (
                      <tr key={c.id}>
                        <td>{formatearFechaCita(c.fechaCita, c.horaCita)}</td>
                        <td>{c.nombreEspecialista || c.especialista || "—"}</td>
                        <td>{c.clinica || "—"}</td>
                        <td>{c.motivo || c.descripcion || "—"}</td>
                        <td><span className={`nutricion-badge ${claseEstadoCita(c.estado)}`}>{c.estado || "Pendiente"}</span></td>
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
