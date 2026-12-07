import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { codigoVisible } from "./comprobanteTramite";
import { areas, coleccionesPorArea, estados } from "./tramitesData";
import { ESTADOS_REPORTE } from "../infraestructura/infraestructuraData";
import { ESTADOS_CITA } from "../nutricion/nutricionData";
import { ProveedoresChat } from "./ChatTramitesPage";
import { rutaChatTramite } from "./chatTramitesData";
import { useRegistrosTramites } from "./useRegistrosTramites";
import TramitesPdfView from "./TramitesPdfView";
import "./tramites.css";

const estadosListado = [...new Set([...estados, ...ESTADOS_REPORTE, ...ESTADOS_CITA])];

function tieneAsignacion(registro) {
  return Boolean(registro.asignadoAUid || registro.asignadoACorreo || registro.doctorAsignadoId);
}

export default function TramitesListPage() {
  const { user } = useAuth();
  const [area, setArea] = useState("");
  const [estado, setEstado] = useState("");
  const propios = useRegistrosTramites("tramites_comunidad", user.uid);
  const reportes = useRegistrosTramites(coleccionesPorArea.Infraestructura, user.uid);
  const citas = useRegistrosTramites(coleccionesPorArea.Nutrición, user.uid);
  const cargando = propios.cargando || reportes.cargando || citas.cargando;
  const error = propios.error || reportes.error || citas.error;
  const registros = [
    ...propios.registros.map((tramite) => ({
      ...tramite,
      clave: `tramite/${tramite.id}`,
      detalle: `/tramites/${tramite.id}`,
      chat: rutaChatTramite(tramite),
    })),
    ...reportes.registros.map((reporte) => ({
      ...reporte,
      clave: `reporte/${reporte.id}`,
      area: "Infraestructura",
      descripcion: reporte.titulo || reporte.descripcion || "Reporte de infraestructura",
      prioridad: reporte.prioridad || reporte.severidad || "Media",
      estado: reporte.estado || "Pendiente",
      detalle: `/infraestructura/reportes/${reporte.id}`,
      chat: tieneAsignacion(reporte) ? `/tramites/chat/municipalidad?caso=${encodeURIComponent(reporte.id)}` : null,
    })),
    ...citas.registros.map((cita) => ({
      ...cita,
      clave: `cita/${cita.id}`,
      area: "Nutrición",
      descripcion: cita.tipoConsulta
        ? `Cita de ${cita.tipoConsulta}${cita.motivo ? ` · ${cita.motivo}` : ""}`
        : cita.motivo || cita.descripcion || "Cita de salud",
      prioridad: cita.prioridad || "Normal",
      estado: cita.estado || "Pendiente",
      detalle: "/salud",
      chat: tieneAsignacion(cita) ? `/tramites/chat/clinica?caso=${encodeURIComponent(cita.id)}` : null,
    })),
  ];

  const tramites = registros.filter(
    (tramite) => (!area || tramite.area === area) && (!estado || tramite.estado === estado),
  ).sort((a, b) => (b.creadoEn?.seconds ?? 0) - (a.creadoEn?.seconds ?? 0));

  return (
    <section className="page-container tramites-page">
      <header className="page-header">
        <h1>Trámites comunitarios</h1>
        <p>Consulta tus trámites, reportes de infraestructura y citas de salud por área y estado.</p>
      </header>

      <section className="placeholder-card tramites-bloque" aria-labelledby="tramites-reporte">
        <h2 id="tramites-reporte">Reporte de trámites</h2>
        <div className="tramites-filtros">
          <label>
            Área
            <select value={area} onChange={(event) => setArea(event.target.value)}>
              <option value="">Todas las áreas</option>
              {areas.map((opcion) => <option key={opcion}>{opcion}</option>)}
            </select>
          </label>
          <label>
            Estado
            <select value={estado} onChange={(event) => setEstado(event.target.value)}>
              <option value="">Todos los estados</option>
              {estadosListado.map((opcion) => <option key={opcion}>{opcion}</option>)}
            </select>
          </label>
        </div>

        {cargando && (
          <p className="tramites-resultados" role="status">Cargando trámites…</p>
        )}
        {error && (
          <p className="tramites-resultados" role="alert">No se pudieron cargar todos tus registros. Recarga la página para volver a intentar.</p>
        )}
        {!cargando && !error && (
          <p className="tramites-resultados" role="status">
            {registros.length === 0
              ? "Todavía no tienes trámites registrados."
              : tramites.length === 0
                ? "No hay trámites que coincidan con los filtros seleccionados."
                : tramites.length === 1
                  ? "1 trámite encontrado"
                  : `${tramites.length} trámites encontrados`}
          </p>
        )}
        {tramites.length > 0 && (
          <div className="tramites-tabla">
            <table className="data-table" aria-label="Listado de trámites comunitarios">
              <thead>
                <tr>
                  <th scope="col">Código</th>
                  <th scope="col">Descripción</th>
                  <th scope="col">Área</th>
                  <th scope="col">Prioridad</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {tramites.map((tramite) => (
                  <tr key={tramite.clave}>
                    <td><Link to={tramite.chat || tramite.detalle}>
                      {codigoVisible(tramite.codigo || tramite.id)}
                    </Link></td>
                    <td>{tramite.descripcion}</td>
                    <td>{tramite.area}</td>
                    <td>{tramite.prioridad}</td>
                    <td>
                      {tramite.estado}
                      {!tieneAsignacion(tramite) && (
                        <div className="text-muted"><small>En espera de asignación</small></div>
                      )}
                    </td>
                    <td><Link to={tramite.detalle}>{tramite.clave.startsWith("cita/") ? "Ver citas" : "Ver detalle"}</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!cargando && !error && (
          <div className="tramites-acciones">
            <TramitesPdfView tramites={tramites} area={area} estado={estado} />
          </div>
        )}
      </section>
      <ProveedoresChat />
    </section>
  );
}
