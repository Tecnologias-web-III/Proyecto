import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarPlus } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import NutricionNav, { useNutricionBasePath } from "./NutricionNav";
import {
  TIPOS_FOTO_NUTRICION, formatearFechaCita, nivelImc, numeroValido,
  observarAntropometria, observarCitas,
} from "./nutricionData";
import "./nutricion.css";

const deltaTexto = (actual, previo, unidad) => {
  if (actual === null || previo === null) return "—";
  const diff = Number((actual - previo).toFixed(1));
  if (diff === 0) return `0.0 ${unidad}`;
  return `${diff > 0 ? "+" : ""}${diff.toFixed(1)} ${unidad}`;
};

function GraficaImc({ puntos }) {
  const w = 640, h = 190, px = 42, py = 24;
  const valores = puntos.map((p) => p.imc);
  const min = Math.floor(Math.min(...valores) - 1);
  const max = Math.ceil(Math.max(...valores) + 1);
  const span = Math.max(2, max - min);
  const coords = puntos.map((p, i) => ({
    x: px + (i * (w - px * 2)) / Math.max(1, puntos.length - 1),
    y: h - py - ((p.imc - min) / span) * (h - py * 2),
    ...p,
  }));
  const linea = coords.map((c) => `${c.x},${c.y}`).join(" ");

  return (
    <svg className="nutricion-chart" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Evolución del IMC">
      <line x1={px} y1={py} x2={px} y2={h - py} stroke="#cfdbe5" />
      <line x1={px} y1={h - py} x2={w - px} y2={h - py} stroke="#cfdbe5" />
      <text x={px - 6} y={py + 4} textAnchor="end" fontSize="11" fill="#516475">{max}</text>
      <text x={px - 6} y={h - py + 4} textAnchor="end" fontSize="11" fill="#516475">{min}</text>
      <polyline fill="none" stroke="#137a6b" strokeWidth="3" points={linea} />
      {coords.map((c, i) => (
        <g key={c.id}>
          <circle cx={c.x} cy={c.y} r="4.5" fill="#114b72" />
          <text x={c.x} y={c.y - 9} textAnchor="middle" fontSize="11" fontWeight="700" fill="#0b3552">{c.imc}</text>
          {(coords.length <= 6 || i === 0 || i === coords.length - 1 || i % Math.ceil(coords.length / 5) === 0) && (
            <text x={c.x} y={h - 6} textAnchor="middle" fontSize="10" fill="#516475">{c.fecha || c.fechaCita}</text>
          )}
        </g>
      ))}
    </svg>
  );
}

export default function ProgresoGaleriaPage() {
  const { user } = useAuth();
  const basePath = useNutricionBasePath();
  const [citas, setCitas] = useState([]);
  const [medicionesClinicas, setMedicionesClinicas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(false);
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [tipoFoto, setTipoFoto] = useState("");

  useEffect(() => {
    if (!user?.uid) return undefined;
    setCargando(true);
    const unsubscribeCitas = observarCitas(
      user.uid,
      (lista) => { setCitas(lista); setCargando(false); setError(false); },
      () => { setError(true); setCargando(false); },
    );
    const unsubscribeMediciones = observarAntropometria(
      user.uid,
      (lista) => { setMedicionesClinicas(lista); setCargando(false); setError(false); },
      () => { setError(true); setCargando(false); },
    );
    return () => { unsubscribeCitas(); unsubscribeMediciones(); };
  }, [user?.uid]);

  const rangoInvalido = Boolean(desde && hasta && desde > hasta);
  const cronologicas = useMemo(() => {
    if (rangoInvalido) return [];
    return [...citas].reverse().filter((c) => {
      const f = c.fechaCita || "";
      return (!desde || f >= desde) && (!hasta || f <= hasta);
    });
  }, [citas, desde, hasta, rangoInvalido]);

  const mediciones = useMemo(() => {
    if (rangoInvalido) return [];
    return [...medicionesClinicas].reverse().filter((registro) => {
      const fechaRegistro = registro.fechaDia || registro.fecha || "";
      return (!desde || fechaRegistro >= desde) && (!hasta || fechaRegistro <= hasta);
    });
  }, [desde, hasta, medicionesClinicas, rangoInvalido]);
  const fotos = useMemo(
    () => cronologicas.filter((c) => (c.fotoURL || c.imagenUrl) && (!tipoFoto || c.tipoFoto === tipoFoto)),
    [cronologicas, tipoFoto],
  );

  const primera = mediciones[0];
  const ultima = mediciones[mediciones.length - 1];
  const fotoInicial = fotos[0];
  const fotoReciente = fotos.length > 1 ? fotos[fotos.length - 1] : null;
  const puntosImc = mediciones.filter((m) => numeroValido(m.imc) !== null);

  return (
    <section className="page-container nutricion-page">
      <header className="nutricion-header">
        <div>
          <h1>Galería de Progreso y Evolución</h1>
          <p>Consulta tus fotografías y el historial de peso e IMC registrado por el Centro de Salud.</p>
        </div>
        <Link to={`${basePath}/nueva`} className="btn-primary">
          <CalendarPlus size={18} aria-hidden="true" /> Solicitar cita
        </Link>
      </header>
      <NutricionNav />

      <section className="placeholder-card nutricion-section" style={{ borderTop: 0, paddingTop: "1.35rem" }}>
        <div className="nutricion-card-head">
          <h2>Filtros de seguimiento</h2>
          {(desde || hasta || tipoFoto) && (
            <button type="button" className="nutricion-btn-sm" onClick={() => { setDesde(""); setHasta(""); setTipoFoto(""); }}>
              Limpiar filtros
            </button>
          )}
        </div>
        <div className="nutricion-grid">
          <label className="nutricion-field">Desde <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
          <label className="nutricion-field">Hasta <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
          <label className="nutricion-field">Categoría de galería
            <select value={tipoFoto} onChange={(e) => setTipoFoto(e.target.value)}>
              <option value="">Todas las fotografías</option>
              {TIPOS_FOTO_NUTRICION.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
        </div>
        {rangoInvalido && <div className="alert-error" role="alert">La fecha inicial debe ser anterior o igual a la final.</div>}
      </section>

      {cargando && <p role="status">Cargando seguimiento nutricional…</p>}
      {error && <div className="alert-error" role="alert">No se pudo cargar el historial de progreso.</div>}

      {!cargando && !error && !rangoInvalido && (
        <>
          <section className="placeholder-card nutricion-section" style={{ borderTop: 0, paddingTop: "1.35rem" }}>
            <div className="nutricion-card-head">
              <h2>Consulta de evolución: Peso e IMC</h2>
              <span className="text-muted">{mediciones.length} {mediciones.length === 1 ? "registro" : "registros"}</span>
            </div>

            {mediciones.length > 0 && (
              <div className="nutricion-kpis">
                <article className="placeholder-card nutricion-kpi">
                  <span>Peso actual</span>
                  <strong>{ultima.peso ? `${ultima.peso} kg` : "—"}</strong>
                  <small>Cambio en período: {deltaTexto(numeroValido(ultima.peso), numeroValido(primera.peso), "kg")}</small>
                </article>
                <article className="placeholder-card nutricion-kpi">
                  <span>IMC actual</span>
                  <strong>{ultima.imc ?? "—"}</strong>
                  <small>{ultima.categoriaImc || "Sin categoría"} · {deltaTexto(numeroValido(ultima.imc), numeroValido(primera.imc), "IMC")}</small>
                </article>
              </div>
            )}

            {puntosImc.length >= 2 && <GraficaImc puntos={puntosImc} />}

            {mediciones.length === 0 ? (
              <div className="nutricion-empty">No hay mediciones de peso o IMC en el rango seleccionado.</div>
            ) : (
              <div className="nutricion-table-wrap">
                <table className="data-table" aria-label="Evolución de peso e IMC">
                  <thead>
                    <tr><th>Fecha</th><th>Especialista / ente</th><th>Peso</th><th>Estatura</th><th>IMC</th><th>Variación</th></tr>
                  </thead>
                  <tbody>
                    {mediciones.map((c, idx) => {
                      const prev = idx > 0 ? mediciones[idx - 1] : null;
                      const varPeso = prev ? deltaTexto(numeroValido(c.peso), numeroValido(prev.peso), "kg") : "Inicial";
                      return (
                        <tr key={c.id}>
                          <td>{formatearFechaCita(c.fecha)}</td>
                          <td>{c.doctorAsignadoNombre || c.doctorAsignado || c.registradoPor || "Centro de Salud Integral"}</td>
                          <td>{c.peso ? `${c.peso} kg` : "—"}</td>
                          <td>{c.estaturaCm ?? Math.round(Number(c.estatura) * 100)} cm</td>
                          <td>
                            {c.imc ?? "—"}{" "}
                            {c.categoriaImc && <span className={`nutricion-badge is-${nivelImc(c.imc)}`}>{c.categoriaImc}</span>}
                          </td>
                          <td>{varPeso}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="placeholder-card nutricion-section" style={{ borderTop: 0, paddingTop: "1.35rem" }}>
            <div className="nutricion-card-head">
              <h2>Galería comparativa de progreso</h2>
              <span className="text-muted">{fotos.length} {fotos.length === 1 ? "fotografía" : "fotografías"}</span>
            </div>

            {fotoReciente && (
              <div className="nutricion-compare-grid" aria-label="Comparación antes y después">
                {[{ label: "Primer registro", item: fotoInicial }, { label: "Más reciente", item: fotoReciente }].map(({ label, item }) => (
                  <article className="nutricion-compare-item" key={label}>
                    <span className="nutricion-badge is-progress">{label} · {item.tipoFoto || "Registro"}</span>
                    <img src={item.fotoURL || item.imagenUrl} alt={`${label} nutricional`} />
                    <small className="text-muted">
                      {formatearFechaCita(item.fechaCita, item.horaCita)}
                    </small>
                  </article>
                ))}
              </div>
            )}

            {fotos.length === 0 ? (
              <div className="nutricion-empty">Aún no hay fotografías de platillos o progreso físico en este rango.</div>
            ) : (
              <div className="nutricion-citas-grid">
                {fotos.map((c) => (
                  <article className="placeholder-card nutricion-cita-card" key={c.id}>
                    <div className="nutricion-cita-top">
                      <span className="nutricion-badge is-completed">{c.tipoFoto || "Progreso"}</span>
                      <small className="text-muted">{formatearFechaCita(c.fechaCita, c.horaCita)}</small>
                    </div>
                    <img src={c.fotoURL || c.imagenUrl} alt={c.tipoFoto || "Foto nutricional"} className="nutricion-thumb" />
                    <div className="nutricion-cita-meta">
                      <p><strong>Especialista:</strong> {c.nombreEspecialista || c.especialista || "—"}</p>
                      {c.motivo && <p>{c.motivo}</p>}
                    </div>
                    <Link to={basePath} className="nutricion-btn-sm">Ver citas</Link>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </section>
  );
}
