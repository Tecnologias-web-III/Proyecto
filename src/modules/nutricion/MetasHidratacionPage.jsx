import { useEffect, useMemo, useState } from "react";
import { Droplets, Minus, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import NutricionNav from "./NutricionNav";
import {
  DIAS_SEMANA, HABITOS_BASE, calcularMetaHidratacion, fechaHoyCR,
  guardarMetaHidratacion, numeroValido, observarCitas, observarMetasHidratacion,
} from "./nutricionData";
import "./nutricion.css";

const clonarHabitos = (lista) =>
  (Array.isArray(lista) ? lista : HABITOS_BASE).map((h) => ({
    id: h.id,
    texto: h.texto,
    dias: Array.isArray(h.dias) && h.dias.length === 7 ? [...h.dias] : Array(7).fill(false),
  }));

export default function MetasHidratacionPage() {
  const { user } = useAuth();
  const [fecha, setFecha] = useState(fechaHoyCR);
  const [metas, setMetas] = useState([]);
  const [citas, setCitas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState(false);

  const [pesoInput, setPesoInput] = useState("");
  const [vasos, setVasos] = useState(0);
  const [habitos, setHabitos] = useState(() => clonarHabitos());
  const [nuevoHabito, setNuevoHabito] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState(null);

  useEffect(() => {
    if (!user?.uid) return undefined;
    setCargando(true);
    const unsubMetas = observarMetasHidratacion(
      user.uid,
      (lista) => { setMetas(lista); setCargando(false); setErrorCarga(false); },
      () => { setErrorCarga(true); setCargando(false); },
    );
    const unsubCitas = observarCitas(user.uid, setCitas, () => {});
    return () => { unsubMetas(); unsubCitas(); };
  }, [user?.uid]);

  const registroDia = useMemo(() => metas.find((m) => m.fecha === fecha), [metas, fecha]);
  const ultimoPesoCita = useMemo(() => citas.find((c) => numeroValido(c.peso) !== null)?.peso, [citas]);

  useEffect(() => {
    if (registroDia) {
      setPesoInput(registroDia.peso != null ? String(registroDia.peso) : "");
      setVasos(Number(registroDia.vasosConsumidos) || 0);
      setHabitos(clonarHabitos(registroDia.habitos));
    } else {
      const pesoBase = metas[0]?.peso ?? ultimoPesoCita ?? "";
      setPesoInput(pesoBase !== "" ? String(pesoBase) : "");
      setVasos(0);
      setHabitos(clonarHabitos(metas[0]?.habitos));
    }
  }, [registroDia, metas, ultimoPesoCita]);

  const metaCalc = calcularMetaHidratacion(pesoInput);
  const vasosMeta = metaCalc?.vasosMeta || 8;
  const litrosConsumidos = Number((vasos * 0.25).toFixed(2));
  const avancePorcentaje = metaCalc ? Math.min(100, Math.round((vasos / vasosMeta) * 100)) : 0;

  const totalChecks = habitos.length * 7;
  const checksHechos = habitos.reduce((acc, h) => acc + h.dias.filter(Boolean).length, 0);
  const porcentajeHabitos = totalChecks ? Math.round((checksHechos / totalChecks) * 100) : 0;
  const hoy = fecha === fechaHoyCR();

  async function persistir(nextPeso, nextVasos, nextHabitos, mensajeOk) {
    if (!user?.uid) return;
    const calc = calcularMetaHidratacion(nextPeso);
    const litrosMeta = calc?.litrosMeta ?? null;
    const metaVasos = calc?.vasosMeta ?? null;
    const avance = metaVasos ? Math.min(100, Math.round((nextVasos / metaVasos) * 100)) : 0;
    setGuardando(true);
    setAviso(null);
    try {
      await guardarMetaHidratacion(user.uid, fecha, {
        peso: calc?.peso ?? null,
        litrosMeta,
        vasosMeta: metaVasos,
        vasosConsumidos: nextVasos,
        litrosConsumidos: Number((nextVasos * 0.25).toFixed(2)),
        avancePorcentaje: avance,
        habitos: nextHabitos,
      }, !registroDia);
      if (mensajeOk) setAviso({ texto: mensajeOk });
    } catch {
      setAviso({ error: true, texto: "No se pudo guardar el progreso de hidratación." });
    } finally {
      setGuardando(false);
    }
  }

  const cambiarVasos = (delta) => {
    const siguiente = delta === null ? 0 : Math.max(0, vasos + delta);
    setVasos(siguiente);
    persistir(pesoInput, siguiente, habitos);
  };

  const alternarDia = (habitoId, diaIdx) => {
    const siguientes = habitos.map((h) => h.id === habitoId
      ? { ...h, dias: h.dias.map((v, i) => (i === diaIdx ? !v : v)) }
      : h);
    setHabitos(siguientes);
    persistir(pesoInput, vasos, siguientes);
  };

  const agregarHabito = (e) => {
    e.preventDefault();
    const texto = nuevoHabito.trim();
    if (!texto) return;
    const siguientes = [...habitos, { id: `${Date.now()}`, texto, dias: Array(7).fill(false) }];
    setHabitos(siguientes);
    setNuevoHabito("");
    persistir(pesoInput, vasos, siguientes, "Hábito agregado al checklist.");
  };

  const eliminarHabito = (id) => {
    const siguientes = habitos.filter((h) => h.id !== id);
    setHabitos(siguientes);
    persistir(pesoInput, vasos, siguientes, "Hábito eliminado.");
  };

  return (
    <section className="page-container nutricion-page">
      <header className="nutricion-header">
        <div>
          <h1>Calculadora de Hidratación y Metas</h1>
          <p>Calcula tu meta diaria de agua según tu peso (peso × 0.035 L), registra tus vasos y da seguimiento semanal a tus hábitos.</p>
        </div>
        <label className="nutricion-field" style={{ minWidth: "180px" }}>
          Fecha de control {hoy ? "(Hoy)" : ""}
          <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value || fechaHoyCR())} />
        </label>
      </header>
      <NutricionNav />

      {aviso && <div className={aviso.error ? "alert-error" : "alert-success"} role={aviso.error ? "alert" : "status"}>{aviso.texto}</div>}
      {errorCarga && <div className="alert-error" role="alert">No se pudieron cargar tus metas de hidratación.</div>}

      <section className="placeholder-card nutricion-section" style={{ borderTop: 0, paddingTop: "1.35rem" }}>
        <div className="nutricion-card-head">
          <h2><Droplets size={18} aria-hidden="true" /> Hidratación diaria</h2>
          <span className={`nutricion-badge ${avancePorcentaje >= 100 ? "is-completed" : "is-pending"}`}>
            {avancePorcentaje}% completado
          </span>
        </div>

        <form className="nutricion-grid" onSubmit={(e) => {
          e.preventDefault();
          if (!metaCalc) { setAviso({ error: true, texto: "Ingresa un peso válido entre 20 kg y 350 kg." }); return; }
          persistir(pesoInput, vasos, habitos, "Meta diaria de hidratación guardada.");
        }}>
          <label className="nutricion-field">
            Peso del paciente (kg)
            <input type="number" min="20" max="350" step="0.1" placeholder="Ej: 68.5" value={pesoInput} onChange={(e) => setPesoInput(e.target.value)} />
          </label>
          <div className="nutricion-imc-box">
            <span>Meta recomendada: <strong>{metaCalc ? `${metaCalc.litrosMeta} L (${metaCalc.vasosMeta} vasos de 250 ml)` : "Ingresa tu peso"}</strong></span>
            <button type="submit" className="btn-secondary" disabled={guardando || !metaCalc}>Guardar peso</button>
          </div>
        </form>

        <div className="nutricion-progress-track" role="progressbar" aria-valuenow={avancePorcentaje} aria-valuemin={0} aria-valuemax={100}>
          <div className="nutricion-progress-fill" style={{ width: `${avancePorcentaje}%` }} />
        </div>

        <div className="nutricion-card-head">
          <p><strong>{vasos}</strong> de <strong>{metaCalc ? vasosMeta : "—"}</strong> vasos consumidos · <strong>{litrosConsumidos} L</strong>{metaCalc ? ` / ${metaCalc.litrosMeta} L` : ""}</p>
          <div className="nutricion-actions">
            <button type="button" className="nutricion-btn-sm" disabled={guardando || !metaCalc || vasos <= 0} onClick={() => cambiarVasos(-1)}>
              <Minus size={14} aria-hidden="true" /> -1 vaso
            </button>
            <button type="button" className="btn-primary" disabled={guardando || !metaCalc} onClick={() => cambiarVasos(1)}>
              <Plus size={14} aria-hidden="true" /> +1 vaso (250 ml)
            </button>
            <button type="button" className="nutricion-btn-sm" disabled={guardando || vasos === 0} onClick={() => cambiarVasos(null)}>
              <RotateCcw size={14} aria-hidden="true" /> Reiniciar
            </button>
          </div>
        </div>
      </section>

      <section className="placeholder-card nutricion-section" style={{ borderTop: 0, paddingTop: "1.35rem" }}>
        <div className="nutricion-card-head">
          <h2>Checklist semanal de hábitos saludables</h2>
          <span className="nutricion-badge is-progress">{checksHechos}/{totalChecks} cumplidos ({porcentajeHabitos}%)</span>
        </div>

        <form className="nutricion-actions" onSubmit={agregarHabito}>
          <input type="text" placeholder="Nuevo hábito saludable (ej: Cenar antes de las 8 p.m.)" maxLength={90}
            value={nuevoHabito} onChange={(e) => setNuevoHabito(e.target.value)}
            style={{ flex: "1 1 240px", padding: "0.6rem 0.75rem", border: "1px solid var(--input-border)", borderRadius: "10px", background: "var(--bg-input)" }} />
          <button type="submit" className="btn-secondary" disabled={guardando || !nuevoHabito.trim()}>Agregar hábito</button>
        </form>

        {cargando ? <p role="status">Cargando checklist…</p> : (
          <div className="nutricion-page" style={{ gap: "0.65rem" }}>
            {habitos.map((h) => (
              <div className="nutricion-habit-row" key={h.id}>
                <strong>{h.texto}</strong>
                <div className="nutricion-habit-days">
                  {DIAS_SEMANA.map((dia, i) => (
                    <label key={dia} className={`nutricion-day-chip${h.dias[i] ? " is-checked" : ""}`}>
                      <input type="checkbox" checked={Boolean(h.dias[i])} disabled={guardando} onChange={() => alternarDia(h.id, i)} />
                      {dia}
                    </label>
                  ))}
                  <button type="button" className="nutricion-btn-sm is-danger" aria-label={`Eliminar hábito ${h.texto}`}
                    disabled={guardando} onClick={() => eliminarHabito(h.id)}>
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </section>
  );
}
