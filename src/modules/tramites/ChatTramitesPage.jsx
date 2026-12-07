import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Send } from "lucide-react";
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import { db } from "../../config/firebaseConfig";
import { useAuth } from "../auth/AuthContext";
import { chatEnAtencion, coleccionChat, enviarMensaje, LIMITE_MENSAJE_CHAT, observarMensajes, proveedorDeTramite, proveedoresChat } from "./chatTramitesData";
import { mostrarFecha } from "./tramitesData";
import { codigoVisible } from "./comprobanteTramite";
import { useRegistrosTramites } from "./useRegistrosTramites";
import "./chatTramites.css";

function tituloCaso(registro, proveedor) {
  if (proveedor === "clinica" && registro.tipoConsulta) return `Cita de ${registro.tipoConsulta}`;
  return registro.titulo || registro.motivo || registro.descripcion || codigoVisible(registro.codigo || registro.id);
}

export function ProveedoresChat() {
  return (
    <section className="chat-proveedores" aria-labelledby="chat-proveedores-titulo">
      <h2 id="chat-proveedores-titulo">Chats de atención</h2>
      <div className="chat-proveedores-grid">
        {Object.entries(proveedoresChat).map(([id, proveedor]) => (
          <Link key={id} to={`/tramites/chat/${id}`} className="chat-proveedor">
            <strong>{proveedor.nombre}</strong>
            <small>Abrir chat</small>
          </Link>
        ))}
      </div>
    </section>
  );
}

function usarDocumentos(consultar, clave) {
  const [resultado, actualizar] = useState(null);
  const [intento, reintentar] = useState(0);
  useEffect(() => consultar(
    (datos) => actualizar({ clave, intento, datos }),
    (error) => actualizar({ clave, intento, error }),
  ), [consultar, clave, intento]);
  return {
    ...(resultado?.clave === clave && resultado.intento === intento ? resultado : { cargando: true }),
    reintentar: () => reintentar((actual) => actual + 1),
  };
}

function Chat({ referencia, proveedor, uid, nombre, ciudadanoId, habilitado }) {
  const [suscribir] = useState(() => (recibir, fallar) => observarMensajes(referencia, recibir, fallar));
  const mensajes = usarDocumentos(suscribir, referencia.path);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const lista = useRef(null);

  useEffect(() => {
    if (lista.current) lista.current.scrollTop = lista.current.scrollHeight;
  }, [mensajes.datos]);

  async function enviar(event) {
    event.preventDefault();
    if (!habilitado || enviando || !texto.trim()) return;
    setEnviando(true);
    setError("");
    try {
      await enviarMensaje(referencia, uid, nombre, texto, Boolean(ciudadanoId));
      setTexto("");
    } catch (fallo) {
      setError(fallo.code === "permission-denied"
        ? "Firebase rechazó el envío. La institución debe habilitar el acceso a este chat."
        : "No se pudo enviar el mensaje. Revisa la conexión e inténtalo de nuevo.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section className="chat-panel placeholder-card">
      <div ref={lista} className="chat-mensajes" role="log" aria-label="Mensajes de la conversación" tabIndex={0}>
        {mensajes.cargando && <p role="status">Cargando mensajes…</p>}
        {mensajes.error && <p role="alert">
          {mensajes.error.code === "permission-denied"
            ? "Firebase no permite consultar esta conversación."
            : "No se pudieron cargar los mensajes."}{" "}
          <button type="button" className="btn-secondary" onClick={mensajes.reintentar}>Reintentar</button>
        </p>}
        {mensajes.datos?.length === 0 && <p>Aún no hay mensajes por mostrar.</p>}
        {mensajes.datos?.map((mensaje) => (
          <article key={mensaje.id} className={`chat-mensaje${mensaje.autorId === uid ? " chat-mensaje-propio" : ""}`}>
            <strong>{mensaje.autorId === uid ? "Tú" : mensaje.autorId === ciudadanoId ? nombre : proveedor}</strong>
            <p>{mensaje.contenido}</p>
            <small>{mostrarFecha(mensaje.fecha)}</small>
          </article>
        ))}
      </div>
      {!habilitado && <p className="text-muted" role="status">El chat solo admite mensajes mientras el caso está En Atención.</p>}
      <form onSubmit={enviar} className="chat-form">
        <label htmlFor="chat-mensaje">Mensaje</label>
        <textarea id="chat-mensaje" onChange={(event) => setTexto(event.target.value)}
          value={texto} maxLength={LIMITE_MENSAJE_CHAT} rows={3} disabled={enviando || !habilitado} required
          aria-describedby="chat-caracteres" />
        <small id="chat-caracteres" className="chat-caracteres">
          {texto.length}/{LIMITE_MENSAJE_CHAT}
        </small>
        <button className="btn-primary" type="submit" disabled={!habilitado || enviando || !texto.trim()}>
          <Send size={16} aria-hidden="true" /> {enviando ? "Enviando…" : "Enviar mensaje"}
        </button>
        {error && <p role="alert">{error}</p>}
      </form>
    </section>
  );
}

const documentos = (snapshot) => snapshot.docs.map((item) => ({ ...item.data(), id: item.id }));

export default function ChatTramitesPage() {
  const { proveedor } = useParams();
  const { user, userData } = useAuth();
  const canal = Object.hasOwn(proveedoresChat, proveedor) ? proveedoresChat[proveedor] : null;
  if (!canal) return <div className="page-container"><p>Proveedor no disponible.</p><Link to="/tramites">Volver a trámites</Link></div>;
  return <ChatCiudadano key={`${user.uid}/${proveedor}`} proveedor={proveedor} canal={canal} uid={user.uid}
    nombre={userData?.nombre || user.displayName || "Ciudadano"} />;
}

function ChatCiudadano({ proveedor, canal, uid, nombre }) {
  const [parametros, setParametros] = useSearchParams();
  const [suscribir] = useState(() => (recibir, fallar) =>
    onSnapshot(query(collection(db, canal.coleccion), where("userId", "==", uid)),
      (snapshot) => recibir(documentos(snapshot)), fallar));
  const casos = usarDocumentos(suscribir, proveedor);
  const tramiteId = parametros.get("tramite") || "";
  const tramites = useRegistrosTramites("tramites_comunidad", uid);
  const tramitesDelEnte = tramites.registros.filter((item) => proveedorDeTramite(item.area) === proveedor);
  const tramite = tramitesDelEnte.find((item) => item.id === tramiteId);
  const vinculado = tramite && tramite.area !== "Farmacia" ? tramite.registroId : null;
  const caso = vinculado || (!tramiteId ? parametros.get("caso") : "") || "";
  const seleccionAnterior = !tramiteId && caso ? `caso:${caso}` : "";
  const registro = casos.datos?.find((item) => item.id === caso);
  const casosActivos = (casos.datos ?? []).filter((item) => chatEnAtencion(item, proveedor === "clinica"));
  const tramitesActivos = tramitesDelEnte.filter((item) => {
    if (!chatEnAtencion(item)) return false;
    if (!item.registroId || item.area === "Farmacia") return true;
    if (casos.cargando || casos.error) return false;
    const relacionado = casos.datos?.some((registro) => registro.id === item.registroId);
    return !relacionado || (item.id === tramiteId && casosActivos.some((registro) => registro.id === item.registroId));
  });
  const esperando = tramiteId ? tramites.cargando || Boolean(vinculado && casos.cargando) : Boolean(caso && casos.cargando);
  const errorCaso = Boolean(vinculado && casos.error);
  const disponible = tramiteId ? Boolean(tramite && !errorCaso) : !caso || Boolean(registro);
  const referencia = registro ? doc(coleccionChat(proveedor, "casos"), registro.id)
    : tramite ? doc(coleccionChat(proveedor, "tramites"), tramite.id)
      : doc(coleccionChat(proveedor, "canales"), uid);

  return (
    <section className="page-container tramites-page chat-pagina">
      <header className="page-header">
        <Link className="tramites-volver" to="/tramites">Volver a trámites</Link>
        <h1>{canal.nombre}</h1>
      </header>
      <label className="chat-selector">Trámite relacionado
        <select value={tramiteId || seleccionAnterior}
          onChange={(event) => {
            const valor = event.target.value;
            setParametros(valor.startsWith("caso:") ? { caso: valor.slice(5) } : valor ? { tramite: valor } : {});
          }}>
          <option value="">Selecciona un caso activo</option>
          {seleccionAnterior && !casosActivos.some((item) => item.id === caso) && <option value={seleccionAnterior} disabled>
            {registro ? tituloCaso(registro, proveedor) : "Caso seleccionado"}
          </option>}
          {casosActivos.map((item) => <option key={`caso/${item.id}`} value={`caso:${item.id}`}>
            {tituloCaso(item, proveedor)}
          </option>)}
          {tramiteId && !tramitesActivos.some((item) => item.id === tramiteId) && (
            <option value={tramiteId} disabled>{tramite ? tituloCaso(tramite) : "Trámite seleccionado"}</option>
          )}
          {tramitesActivos.map((item) => <option key={item.id} value={item.id}>
            {codigoVisible(item.codigo || item.id)}{item.descripcion ? ` · ${item.descripcion.slice(0, 80)}` : ""}
          </option>)}
        </select>
      </label>
      {!tramites.cargando && !casos.cargando && !tramites.error && !casos.error &&
        casosActivos.length === 0 && tramitesActivos.length === 0 && (
          <p className="text-muted" role="status">No tienes casos activos en esta institución.</p>
        )}
      {tramites.cargando && !tramiteId && <p role="status">Cargando tus trámites…</p>}
      {tramites.error && !tramiteId && <p role="alert">No se pudieron cargar tus trámites.</p>}
      {tramite?.descripcion && <p>{tramite.descripcion}</p>}
      {casos.error && caso && <p role="alert">No se pudo consultar el registro vinculado. <button type="button"
        className="btn-secondary" onClick={casos.reintentar}>Reintentar</button></p>}
      {(registro || tramite) && <p>Atención: {(registro || tramite).asignadoANombre || canal.nombre}</p>}
      {esperando || !disponible
        ? <p role="status">{esperando ? "Cargando caso…" : tramites.error || errorCaso ? "No se pudo consultar este caso." : "Este caso no está disponible para tu cuenta."}</p>
        : <Chat key={referencia.path} referencia={referencia} proveedor={canal.nombre} uid={uid} nombre={nombre}
          habilitado={chatEnAtencion(registro || tramite, Boolean(registro && proveedor === "clinica")) &&
            (!tramite || chatEnAtencion(tramite))} />}
    </section>
  );
}

export function BandejaChatTramites() {
  const { user, rol, esDirectorEnte } = useAuth();
  const proveedor = rol === "admin_municipal" ? "municipalidad" : "clinica";
  return <Bandeja key={`${user.uid}/${proveedor}/${esDirectorEnte}`} proveedor={proveedor}
    director={esDirectorEnte} uid={user.uid} />;
}

function Bandeja({ proveedor, director, uid }) {
  const canal = proveedoresChat[proveedor];
  const [seleccion, setSeleccion] = useState("");
  const [suscribirCasos] = useState(() => (recibir, fallar) => onSnapshot(
    director ? coleccionChat(proveedor, "casos")
      : query(collection(db, canal.coleccion), where("asignadoAUid", "==", uid)),
    (snapshot) => recibir(documentos(snapshot)), fallar,
  ));
  const [suscribirGeneral] = useState(() => director
    ? (recibir, fallar) => onSnapshot(coleccionChat(proveedor, "canales"), (snapshot) => recibir(documentos(snapshot)), fallar)
    : (recibir) => { recibir([]); });
  const [suscribirTramites] = useState(() => (recibir, fallar) => onSnapshot(
    director ? coleccionChat(proveedor, "tramites")
      : query(collection(db, "tramites_comunidad"), where("asignadoAUid", "==", uid)),
    (snapshot) => recibir(documentos(snapshot).filter((item) => director || proveedorDeTramite(item.area) === proveedor)),
    fallar,
  ));
  const casos = usarDocumentos(suscribirCasos, proveedor);
  const generales = usarDocumentos(suscribirGeneral, proveedor);
  const tramites = usarDocumentos(suscribirTramites, proveedor);
  const error = casos.error || generales.error || tramites.error;
  const cargando = casos.cargando || generales.cargando || tramites.cargando;
  const opciones = [
    ...(generales.datos ?? []).map((registro) => ({ ...registro, tipo: "canales" })),
    ...(casos.datos ?? []).map((registro) => ({ ...registro, tipo: "casos" })),
    ...(tramites.datos ?? []).map((registro) => ({ ...registro, tipo: "tramites" })),
  ];
  const elegido = opciones.find((item) => `${item.tipo}/${item.id}` === seleccion);

  return (
    <section className="page-container tramites-page chat-pagina">
      <header className="page-header">
        <Link className="tramites-volver" to="/admin">Volver al panel</Link>
        <h1>Bandeja de chats</h1>
        <p>{canal.nombre}</p>
      </header>
      {error && <p role="alert">No se pudo cargar toda la bandeja. <button type="button"
        onClick={() => { casos.reintentar(); generales.reintentar(); tramites.reintentar(); }}>Reintentar</button></p>}
      {cargando && <p role="status">Cargando conversaciones…</p>}
      {!cargando && !error && !opciones.length && (
        <p>{director ? "Todavía no hay conversaciones." : "Todavía no tienes casos asignados."}</p>
      )}
      {opciones.length > 0 && (
        <label className="chat-selector">Conversación
          <select value={elegido ? seleccion : ""} onChange={(event) => setSeleccion(event.target.value)}>
            <option value="">Selecciona una conversación</option>
            {opciones.map((item) => {
              const clave = `${item.tipo}/${item.id}`;
              const etiqueta = item.tipo === "canales" ? "Consulta general"
                : item.tipo === "tramites" ? `Trámite ${codigoVisible(item.codigo || item.id)}`
                  : item.titulo || `${canal.caso} ${item.id}`;
              return <option key={clave} value={clave}>{etiqueta}{item.ciudadanoNombre ? ` · ${item.ciudadanoNombre}` : ""}</option>;
            })}
          </select>
        </label>
      )}
      {elegido && <ChatAdministrativo key={seleccion} proveedor={proveedor} tipo={elegido.tipo} id={elegido.id} uid={uid} />}
    </section>
  );
}

function ChatAdministrativo({ proveedor, tipo, id, uid }) {
  const [referencia] = useState(() => doc(coleccionChat(proveedor, tipo), id));
  const [suscribir] = useState(() => (recibir, fallar) => onSnapshot(referencia,
    (snapshot) => recibir(snapshot.exists() ? snapshot.data() : null), fallar));
  const conversacion = usarDocumentos(suscribir, referencia.path);
  const [suscribirCaso] = useState(() => (recibir, fallar) => {
    if (tipo === "canales") {
      recibir(null);
      return;
    }
    const origen = tipo === "tramites" ? "tramites_comunidad" : proveedoresChat[proveedor].coleccion;
    return onSnapshot(doc(db, origen, id), (snapshot) => recibir(snapshot.data()), fallar);
  });
  const caso = usarDocumentos(suscribirCaso, referencia.path);
  if (conversacion.cargando) return <p role="status">Cargando conversación…</p>;
  if (conversacion.error) return <p role="alert">No se pudo abrir la conversación. <button type="button"
    onClick={conversacion.reintentar}>Reintentar</button></p>;
  if (!conversacion.datos) return <p role="status">El ciudadano todavía no ha enviado mensajes sobre este caso.</p>;
  return <Chat referencia={referencia} uid={uid} nombre={conversacion.datos.ciudadanoNombre}
    proveedor={proveedoresChat[proveedor].nombre} ciudadanoId={conversacion.datos.ciudadanoId}
    habilitado={chatEnAtencion(caso.datos, tipo === "casos" && proveedor === "clinica")} />;
}
