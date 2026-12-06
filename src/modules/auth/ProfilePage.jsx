import { useState, useEffect } from "react";
import {
  EmailAuthProvider, reauthenticateWithCredential, updatePassword, updateProfile,
} from "firebase/auth";
import { doc, setDoc, updateDoc, serverTimestamp } from "firebase/firestore";
import { useNavigate } from "react-router-dom";
import { auth, db } from "../../config/firebaseConfig";
import { subirImagen } from "../../shared/utils/storageHelper";
import { useAuth, verificarUltimaCuentaInstitucional } from "./AuthContext";
import ConfirmDialog from "../../shared/components/ConfirmDialog";

const AREAS_POR_ROL = {
  admin_municipal: "Infraestructura",
  admin_salud: "Medicina General, Nutrición y Farmacia",
  admin_farmacia: "Farmacia",
};

export function ProfilePage() {
  const {
    user, userData, rol, esAdmin, esDirectorEnte, esColaboradorEnte, esFarmaceutico, esMedico, nombreEnte,
    refreshUserData, deleteAccount, logout,
  } = useAuth();
  const navigate = useNavigate();
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [canton, setCanton] = useState("");
  const [archivoFoto, setArchivoFoto] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [vinculosFamiliares, setVinculosFamiliares] = useState([]);
  const [tipoVinculo, setTipoVinculo] = useState("Hijo / Encargado");
  const [nombreVinculo, setNombreVinculo] = useState("");
  const [cedulaVinculo, setCedulaVinculo] = useState("");
  const [parentescoVinculo, setParentescoVinculo] = useState("");
  const [telefonoVinculo, setTelefonoVinculo] = useState("");
  const [correoVinculo, setCorreoVinculo] = useState("");
  const [indiceVinculoEditando, setIndiceVinculoEditando] = useState(null);
  const [guardandoVinculos, setGuardandoVinculos] = useState(false);
  const [mensajeVinculos, setMensajeVinculos] = useState("");
  const [errorVinculos, setErrorVinculos] = useState("");
  const [contrasenaActual, setContrasenaActual] = useState("");
  const [contrasenaNueva, setContrasenaNueva] = useState("");
  const [confirmacionContrasena, setConfirmacionContrasena] = useState("");
  const [guardandoContrasena, setGuardandoContrasena] = useState(false);
  const [mensajeContrasena, setMensajeContrasena] = useState("");
  const [errorContrasena, setErrorContrasena] = useState("");
  const [cerrandoSesion, setCerrandoSesion] = useState(false);
  const [confirmarEliminacion, setConfirmarEliminacion] = useState(false);
  const [eliminandoCuenta, setEliminandoCuenta] = useState(false);
  const [errorEliminacion, setErrorEliminacion] = useState("");
  const cuentaGoogle = (auth.currentUser || user)?.providerData?.some((proveedor) =>
    proveedor.providerId === "google.com",
  ) || false;

  useEffect(() => {
    if (userData) {
      setNombre(userData.nombre || user?.displayName || "");
      setTelefono(userData.telefono || "");
      setCanton(userData.canton || "Orotina");
      setPreviewUrl(userData.photoURL || user?.photoURL || "");
      setVinculosFamiliares(Array.isArray(userData.vinculosFamiliares) ? userData.vinculosFamiliares : []);
    }
  }, [userData, user]);

  function limpiarFormularioVinculo() {
    setTipoVinculo("Hijo / Encargado");
    setNombreVinculo("");
    setCedulaVinculo("");
    setParentescoVinculo("");
    setTelefonoVinculo("");
    setCorreoVinculo("");
    setIndiceVinculoEditando(null);
  }

  function editarVinculo(vinculo, indice) {
    setTipoVinculo(vinculo.tipoVinculo === "Adulto Mayor" ? "Adulto Mayor" : "Hijo / Encargado");
    setNombreVinculo(vinculo.nombre || "");
    setCedulaVinculo(vinculo.cedula || "");
    setParentescoVinculo(vinculo.parentesco || "");
    setTelefonoVinculo(vinculo.telefono || "");
    setCorreoVinculo(vinculo.correo || "");
    setIndiceVinculoEditando(indice);
    setMensajeVinculos("");
    setErrorVinculos("");
  }

  async function guardarVinculoFamiliar(event) {
    event.preventDefault();
    if (!user?.uid || guardandoVinculos) return;
    const nuevoVinculo = {
      tipoVinculo,
      nombre: nombreVinculo.trim(),
      cedula: cedulaVinculo.trim(),
      parentesco: parentescoVinculo.trim(),
      telefono: telefonoVinculo.trim(),
      correo: tipoVinculo === "Hijo / Encargado" ? correoVinculo.trim() : "",
    };
    if (!nuevoVinculo.nombre || !nuevoVinculo.cedula || !nuevoVinculo.parentesco || !nuevoVinculo.telefono) {
      setErrorVinculos("Completa nombre, cédula, parentesco y teléfono.");
      return;
    }
    if (nuevoVinculo.tipoVinculo === "Hijo / Encargado" && nuevoVinculo.correo
      && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nuevoVinculo.correo)) {
      setErrorVinculos("Ingresa un correo válido.");
      return;
    }
    setGuardandoVinculos(true);
    setMensajeVinculos("");
    setErrorVinculos("");
    try {
      const actualizados = vinculosFamiliares.slice();
      if (indiceVinculoEditando === null) actualizados.push(nuevoVinculo);
      else actualizados[indiceVinculoEditando] = nuevoVinculo;
      await setDoc(doc(db, "usuarios", user.uid), {
        vinculosFamiliares: actualizados,
        actualizadoEn: serverTimestamp(),
      }, { merge: true });
      setVinculosFamiliares(actualizados);
      limpiarFormularioVinculo();
      setMensajeVinculos(indiceVinculoEditando === null ? "Vínculo guardado." : "Vínculo actualizado.");
      await refreshUserData();
    } catch (errorGuardar) {
      setErrorVinculos(errorGuardar.message || "No se pudo guardar el vínculo familiar.");
    } finally {
      setGuardandoVinculos(false);
    }
  }

  async function quitarVinculoFamiliar(indice) {
    if (!user?.uid || guardandoVinculos) return;
    setGuardandoVinculos(true);
    setMensajeVinculos("");
    setErrorVinculos("");
    try {
      const actualizados = vinculosFamiliares.filter((_, posicion) => posicion !== indice);
      await setDoc(doc(db, "usuarios", user.uid), {
        vinculosFamiliares: actualizados,
        actualizadoEn: serverTimestamp(),
      }, { merge: true });
      setVinculosFamiliares(actualizados);
      if (indiceVinculoEditando === indice) limpiarFormularioVinculo();
      setMensajeVinculos("Vínculo quitado.");
      await refreshUserData();
    } catch (errorGuardar) {
      setErrorVinculos(errorGuardar.message || "No se pudo quitar el vínculo familiar.");
    } finally {
      setGuardandoVinculos(false);
    }
  }

  useEffect(
    () => () => {
      if (previewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(previewUrl);
      }
    },
    [previewUrl],
  );

  const handleSeleccionArchivo = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      setArchivoFoto(file);
      setPreviewUrl(URL.createObjectURL(file));
    }
  };

  const handleGuardarPerfil = async (e) => {
    e.preventDefault();
    setMensaje("");
    setError("");
    setGuardando(true);

    try {
      if (!user || !auth.currentUser) {
        throw new Error("La sesión expiró. Inicia sesión nuevamente.");
      }

      let urlFinalFoto = userData?.photoURL || user?.photoURL || "";

      if (archivoFoto) {
        urlFinalFoto = await subirImagen(archivoFoto, "avatars");
      }

      await updateProfile(auth.currentUser, {
        displayName: nombre,
        photoURL: urlFinalFoto,
      });

      const userRef = doc(db, "usuarios", user.uid);
      const actualizacionPerfil = {
        nombre,
        photoURL: urlFinalFoto,
        actualizadoEn: serverTimestamp(),
      };
      if (!esAdmin) {
        actualizacionPerfil.telefono = telefono;
        actualizacionPerfil.canton = canton;
      }
      await updateDoc(userRef, actualizacionPerfil);

      await refreshUserData();
      setArchivoFoto(null);
      setPreviewUrl(urlFinalFoto);
      setMensaje(esAdmin
        ? "Perfil institucional actualizado correctamente."
        : "Perfil y fotografía actualizados correctamente.");
    } catch (err) {
      setError(err.message || "Error al actualizar los datos del perfil.");
    } finally {
      setGuardando(false);
    }
  };

  const handleCambiarContrasena = async (event) => {
    event.preventDefault();
    setMensajeContrasena("");
    setErrorContrasena("");
    if (guardandoContrasena) return;
    if (contrasenaNueva.length < 6) {
      setErrorContrasena("La nueva contraseña debe tener al menos 6 caracteres.");
      return;
    }
    if (contrasenaNueva !== confirmacionContrasena) {
      setErrorContrasena("La confirmación no coincide con la nueva contraseña.");
      return;
    }
    const usuarioActual = auth.currentUser;
    if (!usuarioActual?.email) {
      setErrorContrasena("No se encontró una sesión de correo activa para cambiar la contraseña.");
      return;
    }
    if (cuentaGoogle) {
      setErrorContrasena("Esta cuenta inició sesión con Google. Administra su contraseña desde tu cuenta de Google.");
      return;
    }

    setGuardandoContrasena(true);
    try {
      const credencial = EmailAuthProvider.credential(usuarioActual.email, contrasenaActual);
      await reauthenticateWithCredential(usuarioActual, credencial);
      await updatePassword(usuarioActual, contrasenaNueva);
      setContrasenaActual("");
      setContrasenaNueva("");
      setConfirmacionContrasena("");
      setMensajeContrasena("La contraseña se actualizó correctamente.");
    } catch (errorCambio) {
      setErrorContrasena(errorCambio.code === "auth/wrong-password"
        || errorCambio.code === "auth/invalid-credential"
        ? "La contraseña actual no es correcta."
        : errorCambio.code === "auth/weak-password"
          ? "La nueva contraseña no cumple los requisitos de seguridad."
          : errorCambio.code === "auth/requires-recent-login"
            ? "Vuelve a iniciar sesión para cambiar la contraseña."
            : errorCambio.message || "No se pudo actualizar la contraseña.");
    } finally {
      setGuardandoContrasena(false);
    }
  };

  const handleCerrarSesion = async () => {
    if (cerrandoSesion) return;
    setCerrandoSesion(true);
    setErrorEliminacion("");
    try {
      await logout();
      navigate("/login", { replace: true });
    } catch (errorLogout) {
      setErrorEliminacion(errorLogout.message || "No se pudo cerrar la sesión.");
      setCerrandoSesion(false);
    }
  };

  const handleEliminarCuenta = async () => {
    setErrorEliminacion("");
    setEliminandoCuenta(true);

    try {
      await verificarUltimaCuentaInstitucional(rol);
      await deleteAccount();
      navigate("/login", { replace: true });
    } catch (err) {
      if (err.code === "auth/requires-recent-login") {
        setErrorEliminacion(
          "Por seguridad, cierra sesión, vuelve a ingresar y repite la eliminación para confirmar tu identidad.",
        );
      } else if (err.message?.includes("debe existir al menos otro usuario activo")) {
        setErrorEliminacion(err.message);
      } else {
        setErrorEliminacion(
          err.code
            ? `No se pudo eliminar la cuenta (${err.code}). Inténtalo nuevamente.`
            : err.message || "No se pudo eliminar la cuenta. Inténtalo nuevamente.",
        );
      }

      setConfirmarEliminacion(false);
    } finally {
      setEliminandoCuenta(false);
    }
  };

  const cargoInstitucional = rol === "admin_salud"
    ? esFarmaceutico
      ? "Farmacéutico"
      : esMedico
        ? userData?.cargoArea || "Personal médico"
        : "Director del Centro de Salud Integral"
    : esColaboradorEnte
      ? "Colaborador Encargado"
      : "Administrador Principal";

  return (
    <div className="page-container profile-page">
      <div className="page-header">
        <h2>{esAdmin ? nombreEnte : "Perfil de Usuario"}</h2>
        <p>
          {esAdmin
            ? "Actualiza el nombre visible y la fotografía de la cuenta institucional."
            : "Administra tu información personal y tu foto de perfil."}
        </p>
      </div>

      <div className="profile-card">
        <div className="profile-card-heading">
          <div>
            <h2>Información de la cuenta</h2>
            <p>Actualiza tus datos y preferencias de seguridad.</p>
          </div>
          <button type="button" className="profile-close-button" onClick={() => navigate(-1)}>
            Cerrar perfil
          </button>
        </div>

        <div className="profile-layout">
          <section className="profile-personal-section" aria-labelledby="profile-personal-title">
            <div className="profile-avatar-section">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt={esAdmin ? "Fotografía institucional" : "Foto de perfil"}
                  className="avatar-large"
                />
              ) : (
                <div className="avatar-placeholder">
                  {nombre ? nombre.charAt(0).toUpperCase() : "U"}
                </div>
              )}
              <div>
                <h3>{nombre || "Usuario"}</h3>
                <p className="text-muted">{userData?.correo || user?.email}</p>
                <span className="badge-role">
                  {esAdmin ? `${cargoInstitucional} · ${nombreEnte}` : nombreEnte}
                </span>
                {esAdmin && (
                  <>
                    <p className="text-muted">Cargo: {cargoInstitucional}</p>
                    <p className="text-muted">
                      Área a cargo: {esColaboradorEnte
                        ? userData?.cargoArea || (esFarmaceutico ? "Farmacia" : "Medicina General / Nutrición")
                        : AREAS_POR_ROL[rol] || "Área institucional"}
                    </p>
                  </>
                )}
              </div>
            </div>

            {mensaje && <div className="alert-success" role="status">{mensaje}</div>}
            {error && <div className="alert-error" role="alert">{error}</div>}

            <form onSubmit={handleGuardarPerfil} className="form-stack profile-personal-form">
              <h3 id="profile-personal-title">Datos personales</h3>
              <div className="form-group">
                <label htmlFor="foto">{esAdmin ? "Actualizar fotografía institucional" : "Actualizar fotografía personal"}</label>
                <input
                  id="foto"
                  type="file"
                  accept="image/*"
                  onChange={handleSeleccionArchivo}
                />
              </div>

              <div className="form-group">
                <label htmlFor="nombre">{esAdmin ? "Nombre visible" : "Nombre completo"}</label>
                <input
                  id="nombre"
                  type="text"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  required
                />
              </div>

              {!esAdmin && (
                <div className="form-row">
                  <div className="form-group">
                    <label htmlFor="telefono">Teléfono de contacto</label>
                    <input
                      id="telefono"
                      type="tel"
                      value={telefono}
                      onChange={(e) => setTelefono(e.target.value)}
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="canton">Cantón de residencia</label>
                    <input
                      id="canton"
                      type="text"
                      value={canton}
                      onChange={(e) => setCanton(e.target.value)}
                    />
                  </div>
                </div>
              )}

              <button type="submit" className="btn-primary" disabled={guardando}>
                {guardando ? "Guardando cambios…" : "Guardar cambios"}
              </button>
            </form>
          </section>

          <aside className="profile-account-column">
            {!esAdmin && (
              <section className="profile-family-links" aria-labelledby="profile-family-links-title">
                <div className="profile-family-links-heading">
                  <div>
                    <h2 id="profile-family-links-title">Hijo, Encargado o Adulto Mayor Vinculado</h2>
                    <p>Registra familiares que pueden acompañar y dar seguimiento a tus casos.</p>
                  </div>
                </div>
                {vinculosFamiliares.length > 0 && (
                  <ul className="profile-family-links-list">
                    {vinculosFamiliares.map((vinculo, indice) => (
                      <li key={`${vinculo.cedula || vinculo.nombre}-${indice}`}>
                        <div className="profile-family-link-details">
                          <strong>{vinculo.nombre || "Familiar"} · {vinculo.tipoVinculo || "Hijo / Encargado"}</strong>
                          <span>
                            {[vinculo.parentesco, vinculo.cedula, vinculo.telefono, vinculo.correo].filter(Boolean).join(" · ")}
                          </span>
                        </div>
                        <div className="profile-family-link-actions">
                          <button type="button" className="profile-close-button" disabled={guardandoVinculos} onClick={() => editarVinculo(vinculo, indice)}>
                            Editar
                          </button>
                          <button type="button" className="profile-close-button" disabled={guardandoVinculos} onClick={() => quitarVinculoFamiliar(indice)}>
                            Quitar
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <form className="profile-family-link-form" onSubmit={guardarVinculoFamiliar}>
                  <div className="profile-family-link-fields">
                    <label className="form-group">Tipo de vínculo
                      <select value={tipoVinculo} onChange={(event) => setTipoVinculo(event.target.value)} disabled={guardandoVinculos}>
                        <option value="Hijo / Encargado">Hijo / Encargado</option>
                        <option value="Adulto Mayor">Adulto Mayor a cargo</option>
                      </select>
                    </label>
                    <label className="form-group">Nombre
                      <input value={nombreVinculo} onChange={(event) => setNombreVinculo(event.target.value)} maxLength={120} required disabled={guardandoVinculos} />
                    </label>
                    <label className="form-group">Cédula
                      <input value={cedulaVinculo} onChange={(event) => setCedulaVinculo(event.target.value)} maxLength={30} required disabled={guardandoVinculos} />
                    </label>
                    <label className="form-group">Parentesco
                      <input value={parentescoVinculo} onChange={(event) => setParentescoVinculo(event.target.value)} maxLength={60} required disabled={guardandoVinculos} />
                    </label>
                    <label className="form-group">Teléfono
                      <input type="tel" value={telefonoVinculo} onChange={(event) => setTelefonoVinculo(event.target.value)} maxLength={30} required disabled={guardandoVinculos} />
                    </label>
                    {tipoVinculo === "Hijo / Encargado" && (
                      <label className="form-group">Correo
                        <input type="email" value={correoVinculo} onChange={(event) => setCorreoVinculo(event.target.value)} maxLength={120} disabled={guardandoVinculos} />
                      </label>
                    )}
                  </div>
                  {mensajeVinculos && <p className="profile-form-message" role="status">{mensajeVinculos}</p>}
                  {errorVinculos && <p className="profile-form-message is-error" role="alert">{errorVinculos}</p>}
                  <div className="profile-family-link-form-actions">
                    <button type="submit" className="btn-primary" disabled={guardandoVinculos}>
                      {guardandoVinculos ? "Guardando…" : indiceVinculoEditando === null ? "Agregar vínculo" : "Guardar cambios"}
                    </button>
                    {indiceVinculoEditando !== null && (
                      <button type="button" className="profile-close-button" disabled={guardandoVinculos} onClick={limpiarFormularioVinculo}>
                        Cancelar edición
                      </button>
                    )}
                  </div>
                </form>
              </section>
            )}
            <section className="profile-security-section" aria-labelledby="profile-security-title">
              <h2 id="profile-security-title">Seguridad y Contraseña</h2>
              {cuentaGoogle ? (
                <p className="profile-provider-notice" role="status">
                  Esta cuenta inició sesión con Google. La contraseña se administra desde tu cuenta de Google.
                </p>
              ) : (
                <form className="form-stack profile-password-form" onSubmit={handleCambiarContrasena}>
                  <div className="form-group">
                    <label htmlFor="contrasena-actual">Contraseña actual</label>
                    <input
                      id="contrasena-actual"
                      type="password"
                      autoComplete="current-password"
                      value={contrasenaActual}
                      onChange={(event) => setContrasenaActual(event.target.value)}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="contrasena-nueva">Nueva contraseña</label>
                    <input
                      id="contrasena-nueva"
                      type="password"
                      autoComplete="new-password"
                      minLength={6}
                      value={contrasenaNueva}
                      onChange={(event) => setContrasenaNueva(event.target.value)}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="confirmar-contrasena">Confirmar nueva contraseña</label>
                    <input
                      id="confirmar-contrasena"
                      type="password"
                      autoComplete="new-password"
                      minLength={6}
                      value={confirmacionContrasena}
                      onChange={(event) => setConfirmacionContrasena(event.target.value)}
                      required
                    />
                  </div>
                  {mensajeContrasena && <p className="profile-form-message" role="status">{mensajeContrasena}</p>}
                  {errorContrasena && <p className="profile-form-message is-error" role="alert">{errorContrasena}</p>}
                  <button type="submit" className="btn-primary" disabled={guardandoContrasena}>
                    {guardandoContrasena ? "Actualizando…" : "Actualizar contraseña"}
                  </button>
                </form>
              )}
            </section>

            <section className="account-management" aria-labelledby="account-management-title">
              <div>
                <h2 id="account-management-title">Gestión de cuenta</h2>
                <p>Elimina permanentemente el perfil o cierra la sesión actual.</p>
              </div>
              {errorEliminacion && <div className="alert-error" role="alert">{errorEliminacion}</div>}
              <div className="profile-account-actions">
                <button
                  type="button"
                  className="profile-logout-button"
                  onClick={handleCerrarSesion}
                  disabled={cerrandoSesion || eliminandoCuenta}
                >
                  {cerrandoSesion ? "Cerrando sesión…" : "Cerrar sesión"}
                </button>
                <button
                  type="button"
                  className="btn-danger"
                  onClick={() => {
                    setErrorEliminacion("");
                    setConfirmarEliminacion(true);
                  }}
                  disabled={eliminandoCuenta || guardando || cerrandoSesion}
                >
                  Eliminar mi cuenta
                </button>
              </div>
            </section>
          </aside>
        </div>
      </div>

      <ConfirmDialog
        open={confirmarEliminacion}
        title="Eliminar cuenta"
        description={esAdmin
          ? "Se borrarán permanentemente tu perfil institucional y tu acceso a Costa Rica Conecta. Esta acción no se puede deshacer."
          : "Se borrarán permanentemente tu perfil y tu acceso a Costa Rica Conecta. Esta acción no se puede deshacer."}
        confirmLabel={eliminandoCuenta ? "Eliminando cuenta..." : "Eliminar mi cuenta"}
        cancelLabel="Conservar cuenta"
        confirmDisabled={eliminandoCuenta}
        danger
        onConfirm={handleEliminarCuenta}
        onCancel={() => {
          if (!eliminandoCuenta) {
            setConfirmarEliminacion(false);
          }
        }}
      />
    </div>
  );
}