import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  collection,
  onSnapshot,
  query,
  where,
} from "firebase/firestore";
import { db } from "../../config/firebaseConfig";
import { useAuth } from "../auth/AuthContext";

const imagenHero = "/img/San José.jpg";
const imagenInfraestructura = "/img/Infraestructura.jpg";
const imagenNutricion = "/img/seguro.webp";
const imagenMedicamentos = "/img/medicamentos.jpg";
const imagenTramites = "/img/tramites.jpg";
const estadosFinalizados = new Set([
  "archivado",
  "cancelada",
  "cancelado",
  "cerrada",
  "completado",
  "completada",
  "cerrado",
  "desactivada",
  "desactivado",
  "finalizada",
  "finalizado",
  "inactiva",
  "inactivo",
  "rechazada",
  "rechazado",
  "resuelta",
  "resuelto",
]);

function normalizarTexto(valor) {
  return String(valor || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function registroActivo(registro) {
  if (typeof registro.activo === "boolean") {
    return registro.activo;
  }

  const estado = registro.estado ?? registro.status ?? registro.estatus;
  return !estado || !estadosFinalizados.has(normalizarTexto(estado));
}

function valorNumerico(valor) {
  if (
    valor === null ||
    valor === undefined ||
    (typeof valor === "string" && !valor.trim()) ||
    typeof valor === "boolean"
  ) {
    return null;
  }

  const numero =
    typeof valor === "string"
      ? Number.parseFloat(valor.replace(",", ".").replace("%", "").trim())
      : Number(valor);

  return Number.isFinite(numero) ? numero : null;
}

function fechaRegistro(registro) {
  const valor =
    registro.fecha ??
    registro.fechaCita ??
    registro.creadoEn ??
    registro.createdAt ??
    registro.actualizadoEn;

  if (valor && typeof valor.toDate === "function") {
    return valor.toDate().getTime();
  }

  const fecha = valor ? new Date(valor).getTime() : 0;
  return Number.isFinite(fecha) ? fecha : 0;
}

function ultimoRegistroCon(registros, obtenerValor) {
  return registros
    .map((registro) => ({ registro, valor: obtenerValor(registro) }))
    .filter(({ valor }) => valor !== null)
    .sort(
      (a, b) => fechaRegistro(b.registro) - fechaRegistro(a.registro),
    )[0];
}

function obtenerAvanceHidratacion(registro) {
  const avance =
    registro.avancePorcentaje ??
    registro.porcentajeAvance ??
    registro.progreso ??
    registro.avance ??
    registro.porcentaje;

  if (avance !== undefined) {
    const numero = valorNumerico(avance);
    if (numero !== null) {
      return Math.max(0, Math.min(100, numero <= 1 ? numero * 100 : numero));
    }
  }

  const consumo =
    registro.cantidadConsumida ??
    registro.consumido ??
    registro.vasosConsumidos;
  const meta =
    registro.metaDiaria ??
    registro.meta ??
    registro.objetivo ??
    registro.vasosMeta;
  const cantidad = valorNumerico(consumo);
  const objetivo = valorNumerico(meta);

  if (cantidad !== null && objetivo !== null && objetivo > 0) {
    return Math.max(0, Math.min(100, (cantidad / objetivo) * 100));
  }

  return null;
}

function resumenSalud(citas, metas) {
  const ultimoImc = ultimoRegistroCon(citas, (registro) =>
    valorNumerico(registro.imc),
  );
  const ultimaMeta = ultimoRegistroCon(metas, (registro) =>
    obtenerAvanceHidratacion(registro),
  );
  const resumen = [];

  if (ultimoImc) {
    resumen.push(`Último IMC: ${ultimoImc.valor.toFixed(1)}`);
  }

  if (ultimaMeta) {
    resumen.push(`Hidratación: ${Math.round(ultimaMeta.valor)}%`);
  } else if (metas.length) {
    resumen.push("Meta de hidratación registrada");
  }

  return resumen.join(" · ") || "Sin datos recientes de IMC o hidratación";
}

const CONFIGURACION_ESTADISTICAS = {
  admin_municipal: {
    area: "Infraestructura",
    colecciones: ["tramites_comunidad", "reportes_infraestructura"],
  },
  admin_salud: {
    area: "Medicina General, Nutrición y Farmacia",
    colecciones: ["citas_nutricionales", "medicamentos_usuario", "solicitudes_reposicion"],
  },
};

const DESCRIPCIONES_ENTE = {
  admin_municipal: "Supervisa reportes de infraestructura y trámites comunitarios.",
  admin_salud: "Administra citas médicas, atención clínica y servicios farmacéuticos.",
};

function perteneceAColaboradorSalud(registro, user, correoUsuario) {
  const asignadoUid = registro.asignadoAUid || "";
  const asignadoCorreo = normalizarTexto(registro.asignadoACorreo);
  return asignadoUid === user.uid || (Boolean(correoUsuario) && asignadoCorreo === correoUsuario);
}

function esTramiteMunicipal(registro) {
  const valores = [registro.area, registro.categoria].map(normalizarTexto);
  return valores.some((valor) =>
    ["infraestructura", "obras", "vialidad", "municipal", "municipalidad"].some((termino) =>
      valor.includes(termino),
    ),
  );
}

function grupoEstado(registro) {
  const estado = normalizarTexto(registro.estado ?? registro.status ?? registro.estatus ?? "pendiente");
  if (estadosFinalizados.has(estado)) return "Resueltos";
  if (["registrada", "pendiente", "nueva", "nuevo"].includes(estado)) return "Pendientes";
  return "En proceso";
}

function prioridadEstadistica(registro) {
  const prioridad = normalizarTexto(
    registro.prioridad ?? registro.severidad ?? registro.nivelSeveridad ?? registro.severity,
  );
  if (prioridad === "alta") return "Alta";
  if (prioridad === "media") return "Media";
  if (prioridad === "baja") return "Baja";
  return "";
}

function GraficaBarras({ titulo, items, leyenda }) {
  const ancho = 680;
  const alto = 300;
  const izquierda = 54;
  const derecha = 18;
  const arriba = 24;
  const abajo = 238;
  const anchoGrafica = ancho - izquierda - derecha;
  const altoGrafica = abajo - arriba;
  const paso = Math.max(1, Math.ceil(Math.max(0, ...items.map((item) => item.valor)) / 4));
  const maximo = paso * 4;
  const anchoCategoria = anchoGrafica / Math.max(items.length, 1);
  const anchoBarra = Math.min(46, anchoCategoria * 0.48);

  return (
    <article className="dashboard-chart-card">
      <h3>{titulo}</h3>
      <svg
        className="dashboard-bar-chart"
        viewBox={`0 0 ${ancho} ${alto}`}
        role="img"
        aria-label={`${titulo}: ${items.map((item) => `${item.label}, ${item.valor}`).join("; ")}`}
      >
        {Array.from({ length: 5 }, (_, indice) => {
          const valor = paso * (4 - indice);
          const y = arriba + (altoGrafica * indice) / 4;
          return (
            <g key={valor}>
              <line x1={izquierda} x2={ancho - derecha} y1={y} y2={y} className="dashboard-chart-gridline" />
              <text x={izquierda - 9} y={y + 4} textAnchor="end" className="dashboard-chart-axis-label">{valor}</text>
            </g>
          );
        })}
        <line x1={izquierda} x2={izquierda} y1={arriba} y2={abajo} className="dashboard-chart-axis" />
        <line x1={izquierda} x2={ancho - derecha} y1={abajo} y2={abajo} className="dashboard-chart-axis" />
        {items.map((item, indice) => {
          const centro = izquierda + anchoCategoria * (indice + 0.5);
          const altura = (item.valor / maximo) * altoGrafica;
          const y = abajo - altura;
          const etiquetas = item.label.split(" ");
          return (
            <g key={item.label}>
              <rect
                x={centro - anchoBarra / 2}
                y={y}
                width={anchoBarra}
                height={altura}
                fill={item.color}
                className="dashboard-chart-bar"
              />
              <text x={centro} y={Math.max(arriba + 13, y - 8)} textAnchor="middle" className="dashboard-chart-value">{item.valor}</text>
              <text x={centro} y={abajo + 20} textAnchor="middle" className="dashboard-chart-category">
                {etiquetas.map((etiqueta, linea) => (
                  <tspan key={`${etiqueta}-${linea}`} x={centro} dy={linea ? 13 : 0}>{etiqueta}</tspan>
                ))}
              </text>
            </g>
          );
        })}
      </svg>
      <ul className="dashboard-chart-legend">
        {leyenda.map((item) => (
          <li key={item.label}>
            <span style={{ backgroundColor: item.color }} />
            {item.label}
          </li>
        ))}
      </ul>
    </article>
  );
}

function EstadisticasDashboard({
  esAdmin,
  esColaboradorEnte,
  datosEnte,
  errorDatosEnte,
  cargandoDatosEnte,
  datosGenerales,
  reportesActivos,
  citas,
  medicamentos,
  tramitesActivos,
  errores,
}) {
  const nombre = esAdmin
    ? esColaboradorEnte ? "Mis expedientes asignados" : "Estadísticas del Ente"
    : "Estadísticas del Sistema";
  const registrosEnte = Object.values(datosEnte?.colecciones || {}).flat();
  const registrosGenerales = Object.values(datosGenerales).flatMap((item) => item || []);
  const cargandoGeneral = Object.keys(datosIniciales).some((clave) =>
    datosGenerales[clave] === null && !errores[clave],
  );
  const errorGeneral = Object.values(errores).some(Boolean);
  const cargando = esAdmin ? cargandoDatosEnte : cargandoGeneral;
  const error = esAdmin ? errorDatosEnte : errorGeneral;

  let primeraGrafica;
  let segundaGrafica;
  if (esAdmin) {
    const estados = [
      { label: "Pendientes", color: "#114b72" },
      { label: "En proceso", color: "#327590" },
      { label: "Resueltos", color: "#137a6b" },
    ];
    const prioridades = [
      { label: "Alta", color: "#114b72" },
      { label: "Media", color: "#327590" },
      { label: "Baja", color: "#137a6b" },
    ];
    primeraGrafica = {
      titulo: "Casos por estado",
      items: estados.map((item) => ({
        ...item,
        valor: registrosEnte.filter((registro) => grupoEstado(registro) === item.label).length,
      })),
      leyenda: estados,
    };
    segundaGrafica = {
      titulo: "Casos por prioridad",
      items: prioridades.map((item) => ({
        ...item,
        valor: registrosEnte.filter((registro) => prioridadEstadistica(registro) === item.label).length,
      })),
      leyenda: prioridades,
    };
  } else {
    const servicios = [
      { label: "Reportes", valor: reportesActivos.length, color: "#114b72" },
      { label: "Salud", valor: citas.length, color: "#137a6b" },
      { label: "Botiquín", valor: medicamentos.length, color: "#114b72" },
      { label: "Trámites", valor: tramitesActivos, color: "#137a6b" },
    ];
    const estadoGeneral = [
      { label: "Activos", color: "#114b72" },
      { label: "Cerrados", color: "#137a6b" },
    ];
    primeraGrafica = {
      titulo: "Registros por servicio",
      items: servicios,
      leyenda: [
        { label: "Participación y trámites", color: "#114b72" },
        { label: "Salud y bienestar", color: "#137a6b" },
      ],
    };
    segundaGrafica = {
      titulo: "Estado de los registros",
      items: estadoGeneral.map((item) => ({
        ...item,
        valor: registrosGenerales.filter((registro) =>
          (item.label === "Activos") === registroActivo(registro),
        ).length,
      })),
      leyenda: estadoGeneral,
    };
  }

  return (
    <section className="dashboard-section dashboard-statistics" aria-labelledby="statistics-heading">
      <div className="section-heading">
        <h2 id="statistics-heading">{nombre}</h2>
        <p>{esAdmin
          ? esColaboradorEnte
            ? "Casos asignados a tu cuenta institucional."
            : "Casos asignados al área institucional."
          : "Actividad registrada en los servicios disponibles."}</p>
      </div>
      {cargando ? (
        <p className="dashboard-statistics-message" role="status">Cargando estadísticas en tiempo real...</p>
      ) : error ? (
        <p className="dashboard-statistics-message dashboard-statistics-error" role="alert">No se pudieron cargar todas las estadísticas.</p>
      ) : (
        <div className="dashboard-charts-grid">
          <GraficaBarras {...primeraGrafica} />
          <GraficaBarras {...segundaGrafica} />
        </div>
      )}
    </section>
  );
}

const datosIniciales = {
  reportes: null,
  citas: null,
  hidratacion: null,
  medicamentos: null,
  tramites: null,
};

export function DashboardPage() {
  const {
    user, userData, esAdmin, esDirectorEnte, esColaboradorEnte, esFarmaceutico, esMedico, nombreEnte, rol,
  } = useAuth();
  const [datos, setDatos] = useState(datosIniciales);
  const [errores, setErrores] = useState({});
  const [datosEstadisticasEnte, setDatosEstadisticasEnte] = useState(null);

  useEffect(() => {
    if (!user || esAdmin) {
      setDatos(datosIniciales);
      setErrores({});
      return undefined;
    }

    setDatos(datosIniciales);
    setErrores({});

    const observarColeccion = (nombre, clave, filtrarPorUsuario = true) => {
      const referencia = collection(db, nombre);
      const fuente = filtrarPorUsuario
        ? query(referencia, where("userId", "==", user.uid))
        : referencia;

      return onSnapshot(
        fuente,
        (snapshot) => {
          setDatos((actual) => ({
            ...actual,
            [clave]: snapshot.docs.map((documento) => documento.data()),
          }));
          setErrores((actual) => ({ ...actual, [clave]: false }));
        },
        (error) => {
          console.error(`Error al cargar ${nombre}:`, error);
          setErrores((actual) => ({ ...actual, [clave]: true }));
        },
      );
    };

    const observadores = [
      observarColeccion("reportes_infraestructura", "reportes", false),
      observarColeccion("citas_nutricionales", "citas"),
      observarColeccion("metas_hidratacion", "hidratacion"),
      observarColeccion("medicamentos_usuario", "medicamentos"),
      observarColeccion("tramites_comunidad", "tramites"),
    ];

    return () => observadores.forEach((dejarDeObservar) => dejarDeObservar());
  }, [user, esAdmin]);

  useEffect(() => {
    const configuracion = CONFIGURACION_ESTADISTICAS[rol];
    if (!user || !esAdmin || !configuracion) {
      setDatosEstadisticasEnte(null);
      return undefined;
    }

    const coleccionesVisibles = rol === "admin_salud"
      ? esFarmaceutico
        ? ["medicamentos_usuario", "solicitudes_reposicion"]
        : esMedico
          ? ["citas_nutricionales"]
          : esDirectorEnte
            ? configuracion.colecciones
            : []
      : configuracion.colecciones;
    const correoUsuario = normalizarTexto(userData?.correo || user.email);

    setDatosEstadisticasEnte({ colecciones: {}, cargando: true, error: false });
    if (!coleccionesVisibles.length) {
      setDatosEstadisticasEnte({ colecciones: {}, cargando: false, error: false });
      return undefined;
    }
    const suscripciones = [];
    const resultadosPorConsulta = new Map();
    const consultasIniciadas = new Set();
    const filtrosPorColeccion = (nombreColeccion) => {
      if (esColaboradorEnte && rol === "admin_municipal") {
        return [
          { campo: "asignadoAUid", valor: user.uid },
          ...(correoUsuario ? [{ campo: "asignadoACorreo", valor: correoUsuario }] : []),
        ];
      }
      if (rol === "admin_salud" && esMedico && nombreColeccion === "citas_nutricionales") {
        return [
          { campo: "asignadoAUid", valor: user.uid },
          ...(correoUsuario ? [{ campo: "asignadoACorreo", valor: correoUsuario }] : []),
        ];
      }
      if (rol === "admin_salud" && esFarmaceutico) {
        if (nombreColeccion === "medicamentos_usuario") {
          return [
            { campo: "asignadoAUid", valor: user.uid },
            { campo: "asignadoAUid", valor: "" },
            ...(correoUsuario ? [{ campo: "asignadoACorreo", valor: correoUsuario }] : []),
          ];
        }
        return [
          { campo: "asignadoAUid", valor: user.uid },
          { campo: "asignadoAUid", valor: "" },
          ...(correoUsuario ? [{ campo: "asignadoACorreo", valor: correoUsuario }] : []),
        ];
      }
      if (rol === "admin_salud" && esDirectorEnte && nombreColeccion === "medicamentos_usuario") {
        return [{ campo: "origen", valor: "institucional" }];
      }
      return [];
    };

    coleccionesVisibles.forEach((nombreColeccion) => {
      const referencia = collection(db, nombreColeccion);
      const filtros = filtrosPorColeccion(nombreColeccion).filter(
        (filtro) => filtro.valor !== undefined && filtro.valor !== null,
      );
      const fuentes = filtros.length
        ? filtros.map((filtro) => query(referencia, where(filtro.campo, "==", filtro.valor)))
        : [referencia];
      fuentes.forEach((fuente, indice) => {
        const clave = `${nombreColeccion}:${indice}`;
        suscripciones.push(onSnapshot(
        fuente,
        (snapshot) => {
          resultadosPorConsulta.set(clave, snapshot.docs.map((documento) => ({
            ...documento.data(),
            id: documento.id,
          })));
          consultasIniciadas.add(clave);
          const registros = new Map();
          [...resultadosPorConsulta.entries()]
            .filter(([claveConsulta]) => claveConsulta.startsWith(`${nombreColeccion}:`))
            .forEach(([, lista]) => lista.forEach((registro) => registros.set(registro.id, registro)));
          const registrosVisibles = [...registros.values()].filter((registro) => {
            if (nombreColeccion === "tramites_comunidad") {
              return rol === "admin_municipal"
                && esTramiteMunicipal(registro)
                && (!esColaboradorEnte
                  || registro.asignadoAUid === user.uid
                  || (correoUsuario && normalizarTexto(registro.asignadoACorreo) === correoUsuario));
            }
            if (rol === "admin_salud" && esColaboradorEnte) {
              if (!perteneceAColaboradorSalud(registro, user, correoUsuario)) {
                return esFarmaceutico && !registro.asignadoAUid
                  && !registro.asignadoACorreo
                  && ((nombreColeccion === "solicitudes_reposicion" && registro.estado === "Pendiente")
                    || (nombreColeccion === "medicamentos_usuario"
                      && normalizarTexto(registro.asignadoAArea) === "farmacia"));
              }
              if (esMedico && nombreColeccion === "citas_nutricionales") {
                return ["Confirmada", "Finalizada"].includes(registro.estado);
              }
            }
            return true;
          });
          setDatosEstadisticasEnte((actual) => {
            const colecciones = {
              ...(actual?.colecciones || {}),
              [nombreColeccion]: registrosVisibles,
            };
            return {
              colecciones,
              cargando: consultasIniciadas.size < coleccionesVisibles.reduce((total, nombre) => {
                const cantidadFiltros = filtrosPorColeccion(nombre).filter(
                  (filtro) => filtro.valor !== undefined && filtro.valor !== null,
                ).length;
                return total + Math.max(1, cantidadFiltros);
              }, 0),
              error: actual?.error || false,
            };
          });
        },
        (error) => {
          console.error(`Error al cargar estadísticas de ${nombreColeccion}:`, error);
          setDatosEstadisticasEnte((actual) => ({
            ...actual,
            cargando: false,
            error: true,
          }));
        },
        ));
      });
    });

    return () => suscripciones.forEach((cancelar) => cancelar());
  }, [user, userData, esAdmin, esColaboradorEnte, esFarmaceutico, esMedico, rol]);

  const reportes = datos.reportes || [];
  const reportesActivos = reportes.filter(registroActivo);
  const reportesAlta = reportesActivos.filter((registro) =>
    ["prioridad", "severidad", "nivelSeveridad", "severity"].some(
      (campo) => normalizarTexto(registro[campo]) === "alta",
    ),
  ).length;
  const citas = datos.citas || [];
  const hidratacion = datos.hidratacion || [];
  const medicamentos = datos.medicamentos || [];
  const medicamentosBajos = medicamentos.filter((registro) => {
    const cantidad = valorNumerico(registro.cantidadDisponible);
    return cantidad !== null && cantidad < 5;
  }).length;
  const tramites = datos.tramites || [];
  const tramitesActivos = tramites.filter(registroActivo).length;
  const resumenActualSalud = resumenSalud(citas, hidratacion);
  const descripcionSalud =
    errores.hidratacion &&
    resumenActualSalud === "Sin datos recientes de IMC o hidratación"
      ? "No se pudo cargar el avance de hidratación."
      : resumenActualSalud;

  const resumen = [
    {
      clase: "metric-primary",
      tema: "reports",
      etiqueta: "Reportes activos",
      total: reportesActivos.length,
      descripcion: `${reportesAlta} con prioridad alta`,
      href: "/infraestructura",
      accion: "Ver reportes",
      claveError: "reportes",
    },
    {
      clase: "metric-secondary",
      tema: "health",
      etiqueta: "Citas de salud",
      total: citas.length,
      descripcion: descripcionSalud,
      href: "/nutricion",
      accion: "Ver salud",
      claveError: "citas",
    },
    {
      clase: "metric-nature",
      tema: "medicine",
      etiqueta: "Botiquín personal",
      total: medicamentos.length,
      descripcion:
        medicamentosBajos > 0
          ? `${medicamentosBajos} con menos de 5 unidades`
          : "Sin alertas de stock",
      href: "/medicamentos",
      accion: "Ver botiquín",
      claveError: "medicamentos",
      alerta: medicamentosBajos > 0,
    },
    {
      clase: "metric-warm",
      tema: "process",
      etiqueta: "Trámites",
      total: tramites.length,
      descripcion: `${tramitesActivos} activos`,
      href: "/tramites",
      accion: "Ver trámites",
      claveError: "tramites",
    },
  ];

  const modulos = [
    {
      clase: "module-image-infrastructure",
      tema: "reports",
      imagen: imagenInfraestructura,
      categoria: "Comunidad",
      titulo: "Reportes",
      descripcion: "Reporta daños en vías y espacios públicos.",
      href: "/infraestructura",
      accion: "Ir a Reportes",
    },
    {
      clase: "module-image-nutrition",
      tema: "health",
      imagen: imagenNutricion,
      categoria: "Bienestar",
      titulo: "Salud",
      descripcion: "Organiza citas y metas para cuidar tu salud.",
      href: "/nutricion",
      accion: "Ir a Salud",
    },
    {
      clase: "module-image-medicine",
      tema: "medicine",
      imagen: imagenMedicamentos,
      categoria: "Salud",
      titulo: "Botiquín",
      descripcion: "Lleva control de tus medicamentos y alertas.",
      href: "/medicamentos",
      accion: "Ir al Botiquín",
    },
    {
      clase: "module-image-process",
      tema: "process",
      imagen: imagenTramites,
      categoria: "Servicios",
      titulo: "Trámites",
      descripcion: "Consulta el avance de tus solicitudes.",
      href: "/tramites",
      accion: "Ir a Trámites",
    },
  ];

  const cargoInstitucional = rol === "admin_salud"
    ? esFarmaceutico
      ? "Farmacéutico"
      : esMedico
        ? userData?.cargoArea || "Personal médico"
        : "Director del Centro de Salud Integral"
    : esColaboradorEnte
      ? "Colaborador Encargado"
      : "Administrador Principal";
  const descripcionEnte = rol === "admin_salud"
    ? esFarmaceutico
      ? "Supervisa reposiciones, alertas de stock crítico y botiquín farmacéutico asignado."
      : esMedico
        ? "Atiende consultas médicas y nutricionales, control antropométrico y prescripciones asignadas."
        : DESCRIPCIONES_ENTE.admin_salud
    : DESCRIPCIONES_ENTE[rol];

  return (
    <div className="page-container dashboard-page">
      {esAdmin ? (
        <>
          <header className="dashboard-admin-hero">
            <div>
              <span className="eyebrow">
                {esColaboradorEnte
                  ? `${cargoInstitucional} · ${nombreEnte} · ${userData?.cargoArea || "Área institucional"}`
                  : `${cargoInstitucional} · ${nombreEnte}`}
              </span>
              <h1>Gestión Institucional</h1>
              <p>{descripcionEnte}</p>
            </div>
            <Link to="/admin" className="btn-primary">
              Ir a Gestión Institucional
            </Link>
          </header>
          <EstadisticasDashboard
            esAdmin
            esColaboradorEnte={esColaboradorEnte}
            datosEnte={datosEstadisticasEnte}
            errorDatosEnte={Boolean(datosEstadisticasEnte?.error)}
            cargandoDatosEnte={!datosEstadisticasEnte || datosEstadisticasEnte.cargando}
            datosGenerales={datos}
            reportesActivos={reportesActivos}
            citas={citas}
            medicamentos={medicamentos}
            tramitesActivos={tramitesActivos}
            errores={errores}
          />
        </>
      ) : (
        <>
          <section className="dashboard-hero dashboard-hero-full">
            <div className="hero-copy">
              <span className="eyebrow">PORTAL CIUDADANO</span>
              <h1>Bienvenido/a, {userData?.nombre || user?.displayName || "Ciudadano"}</h1>
              <p>
                Conecta con los servicios de tu comunidad y da seguimiento a tus
                gestiones en un solo lugar.
              </p>
              <div className="hero-actions">
                <a href="#modules" className="btn-primary">Explorar servicios</a>
                <Link to="/perfil" className="btn-secondary hero-secondary-button">
                  Mi perfil
                </Link>
              </div>
            </div>
            <div className="hero-visual">
              <img src={imagenHero} alt="Paisaje de Costa Rica" />
            </div>
          </section>

          <section className="dashboard-section" aria-labelledby="summary-heading">
            <div className="section-heading">
              <h2 id="summary-heading">Resumen general</h2>
            </div>
            <div className="metrics-grid">
              {resumen.map((item) => (
                <article className={`metric-card ${item.clase}`} key={item.href}>
                  <div className="metric-heading">
                    <span className={`metric-tag theme-${item.tema}`}>
                      {item.etiqueta}
                    </span>
                  </div>
                  <p className="metric-value">
                    {errores[item.claveError]
                      ? "—"
                      : datos[item.claveError] === null
                        ? "…"
                        : item.total}
                  </p>
                  <p className={`metric-description${item.alerta ? " is-warning" : ""}`}>
                    {errores[item.claveError]
                      ? "No se pudieron cargar los datos."
                      : datos[item.claveError] === null
                        ? "Cargando datos en tiempo real..."
                        : item.descripcion}
                  </p>
                  <Link to={item.href} className="card-link">{item.accion}</Link>
                </article>
              ))}
            </div>
          </section>

          <section
            className="dashboard-section modules-section"
            id="modules"
            aria-labelledby="modules-heading"
          >
            <div className="section-heading">
              <h2 id="modules-heading">Nuestros servicios</h2>
            </div>
            <div className="modules-grid">
              {modulos.map((modulo) => (
                <article className="module-card" key={modulo.href}>
                  <div
                    className={`module-image ${modulo.clase}`}
                    style={{ "--module-image": `url("${modulo.imagen}")` }}
                    aria-hidden="true"
                  />
                  <div className="module-card-content">
                    <span className={`module-category theme-${modulo.tema}`}>
                      {modulo.categoria}
                    </span>
                    <h3>{modulo.titulo}</h3>
                    <p>{modulo.descripcion}</p>
                    <Link to={modulo.href} className="module-action">
                      {modulo.accion}
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
