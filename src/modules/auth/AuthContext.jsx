import { createContext, useContext, useEffect, useState } from "react";
import {
  browserLocalPersistence,
  deleteUser,
  onAuthStateChanged,
  setPersistence,
  signOut,
} from "firebase/auth";
import {
  deleteDoc,
  doc,
  collection,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  serverTimestamp,
  where,
} from "firebase/firestore";
import { auth, db } from "../../config/firebaseConfig";

const AuthContext = createContext(null);
const SESSION_TIMEOUT_MS = 15 * 60 * 1000;
const ACTIVITY_STORAGE_PREFIX = "auth:last-activity:";
export const CUENTA_INHABILITADA_ERROR =
  "Tu cuenta ha sido inhabilitada por un administrador. Contacta al centro de atención para más información.";
const ROLES = new Set([
  "ciudadano",
  "admin_municipal",
  "admin_salud",
  "admin_farmacia",
]);
const ROLES_ADMIN = new Set(["admin_municipal", "admin_salud", "admin_farmacia"]);
const NOMBRES_ENTE = {
  ciudadano: "Ciudadano",
  admin_municipal: "Municipalidad Cantonal",
  admin_salud: "Centro de Salud Integral",
  admin_farmacia: "Centro de Salud Integral",
};
let persistencePromise;

function normalizarRol(rol) {
  const valor = typeof rol === "string" ? rol.trim().toLowerCase() : "";
  return ROLES.has(valor) ? valor : "ciudadano";
}

function cuentaInhabilitada(perfil) {
  const estado = typeof perfil?.estado === "string"
    ? perfil.estado.trim().toLowerCase()
    : "";
  return perfil?.activo === false || ["inactivo", "deshabilitado"].includes(estado);
}

export async function verificarUltimaCuentaInstitucional(rol) {
  if (!ROLES_ADMIN.has(rol)) return;

  const rolesConsulta = rol === "admin_salud" || rol === "admin_farmacia"
    ? ["admin_salud", "admin_farmacia"]
    : [rol];
  const cuentas = await getDocs(
    query(
      collection(db, "usuarios"),
      where("rol", rolesConsulta.length > 1 ? "in" : "==", rolesConsulta.length > 1 ? rolesConsulta : rol),
    ),
  );
  if (cuentas.size <= 1) {
    throw new Error(
      "No se puede eliminar esta cuenta: debe existir al menos otro usuario activo con el mismo rol institucional en la plataforma.",
    );
  }
}

function asegurarPersistenciaLocal() {
  if (!persistencePromise) {
    persistencePromise = setPersistence(auth, browserLocalPersistence);
  }

  return persistencePromise;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [userData, setUserData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState("");

  const verificarCuentaActiva = async (firebaseUser) => {
    const userSnap = await getDoc(doc(db, "usuarios", firebaseUser.uid));
    if (!userSnap.exists() || !cuentaInhabilitada(userSnap.data())) return true;

    setAuthError(CUENTA_INHABILITADA_ERROR);
    await signOut(auth);
    return false;
  };

  const cargarPerfilFirestore = async (firebaseUser) => {
    if (!firebaseUser) {
      return { perfil: null, especialista: null };
    }

    const userRef = doc(db, "usuarios", firebaseUser.uid);
    let userSnap = await getDoc(userRef);
    if (!userSnap.exists()) {
      await setDoc(userRef, {
        uid: firebaseUser.uid,
        nombre: firebaseUser.displayName || "Usuario Comunitario",
        correo: firebaseUser.email || "",
        telefono: "",
        canton: "Orotina",
        photoURL: firebaseUser.photoURL || "",
        rol: "ciudadano",
        creadoEn: serverTimestamp(),
      });
      userSnap = await getDoc(userRef);
    }
    if (!userSnap.exists()) throw new Error("No se pudo recuperar el perfil del usuario.");

    const perfil = userSnap.data();
    let especialista = null;
    if (normalizarRol(perfil.rol) === "admin_salud") {
      const especialistasSnapshot = await getDocs(query(
        collection(db, "cuerpo_medico"),
        where("usuarioUid", "==", firebaseUser.uid),
      ));
      const documentoEspecialista = especialistasSnapshot.docs.find((documento) =>
        documento.data().activo !== false,
      );
      if (documentoEspecialista) {
        especialista = { id: documentoEspecialista.id, ...documentoEspecialista.data() };
      }
    }

    return {
      perfil: especialista
        ? {
          ...perfil,
          especialistaId: especialista.id,
          especialidad: perfil.especialidad || especialista.especialidad || "",
          cargoArea: perfil.cargoArea || especialista.especialidad || "",
        }
        : perfil,
      especialista,
    };
  };

  useEffect(() => {
    let unsubscribe;
    let unsubscribePerfil;
    let cancelled = false;
    let lastObservedUid = null;
    let authRevision = 0;
    const sigueVigente = (revision) => !cancelled && revision === authRevision;

    const escucharCambiosDeAutenticacion = () =>
      onAuthStateChanged(auth, async (currentUser) => {
        const revision = ++authRevision;
        if (lastObservedUid && lastObservedUid !== currentUser?.uid) {
          localStorage.removeItem(`${ACTIVITY_STORAGE_PREFIX}${lastObservedUid}`);
        }
        lastObservedUid = currentUser?.uid || null;
        unsubscribePerfil?.();
        unsubscribePerfil = null;
        setLoading(true);
        setUser(currentUser);
        setUserData(null);
        try {
          const resultadoPerfil = await cargarPerfilFirestore(currentUser);
          if (!sigueVigente(revision)) return;
          if (cuentaInhabilitada(resultadoPerfil.perfil)) {
            setAuthError(CUENTA_INHABILITADA_ERROR);
            signOut(auth).catch((error) => {
              console.error("No se pudo cerrar la sesión de una cuenta inhabilitada:", error);
            });
            return;
          }
          setUserData(resultadoPerfil.perfil);
          if (currentUser) {
            unsubscribePerfil = onSnapshot(
              doc(db, "usuarios", currentUser.uid),
              (snapshot) => {
                if (!sigueVigente(revision)) return;
                const perfilActualizado = snapshot.exists() ? snapshot.data() : null;
                if (cuentaInhabilitada(perfilActualizado)) {
                  setAuthError(CUENTA_INHABILITADA_ERROR);
                  signOut(auth).catch((error) => {
                    console.error("No se pudo cerrar la sesión de una cuenta inhabilitada:", error);
                  });
                  return;
                }
                setUserData(perfilActualizado && resultadoPerfil.especialista
                  ? {
                    ...perfilActualizado,
                    especialistaId: resultadoPerfil.especialista.id,
                    especialidad: perfilActualizado.especialidad || resultadoPerfil.especialista.especialidad || "",
                    cargoArea: perfilActualizado.cargoArea || resultadoPerfil.especialista.especialidad || "",
                  }
                  : perfilActualizado);
              },
              (error) => console.error("Error al escuchar el perfil:", error),
            );
          }
        } catch (error) {
          if (sigueVigente(revision)) {
            console.error("Error al sincronizar perfil institucional:", error);
            setUserData(null);
            setAuthError("No se pudo verificar tu perfil institucional. Comprueba tu conexión e inténtalo de nuevo.");
          }
        } finally {
          if (sigueVigente(revision)) setLoading(false);
        }
      }, (error) => {
        console.error("Error al verificar la sesión:", error);
        setAuthError("No se pudo verificar la sesión. Recarga la página para volver a intentarlo.");
        setLoading(false);
      });

    asegurarPersistenciaLocal()
      .catch((error) => {
        console.error("Error al configurar la persistencia de sesión:", error);
      })
      .then(() => {
        if (!cancelled) {
          unsubscribe = escucharCambiosDeAutenticacion();
        }
      });

    return () => {
      cancelled = true;
      authRevision += 1;
      unsubscribe?.();
      unsubscribePerfil?.();
    };
  }, []);

  useEffect(() => {
    if (!user) {
      return undefined;
    }

    const activityKey = `${ACTIVITY_STORAGE_PREFIX}${user.uid}`;
    const savedActivity = Number(localStorage.getItem(activityKey));
    let lastActivity =
      Number.isFinite(savedActivity) && savedActivity > 0
        ? Math.min(savedActivity, Date.now())
        : Date.now();
    let lastActivityWrite = lastActivity;
    let timeoutId;

    const signOutAfterInactivity = () => {
      const savedTimestamp = Number(localStorage.getItem(activityKey));
      if (Number.isFinite(savedTimestamp) && savedTimestamp > lastActivity) {
        lastActivity = savedTimestamp;
      }

      const remainingTime = SESSION_TIMEOUT_MS - (Date.now() - lastActivity);
      if (remainingTime <= 0) {
        localStorage.removeItem(activityKey);
        signOut(auth).catch((error) => {
          console.error("Error al cerrar la sesión inactiva:", error);
        });
        return;
      }

      timeoutId = window.setTimeout(signOutAfterInactivity, remainingTime);
    };

    const recordActivity = () => {
      lastActivity = Date.now();
      if (lastActivity - lastActivityWrite >= 1000) {
        localStorage.setItem(activityKey, String(lastActivity));
        lastActivityWrite = lastActivity;
      }
      window.clearTimeout(timeoutId);
      timeoutId = window.setTimeout(signOutAfterInactivity, SESSION_TIMEOUT_MS);
    };

    const syncActivity = (event) => {
      if (event.key !== activityKey || !event.newValue) {
        return;
      }

      const savedTimestamp = Number(event.newValue);
      if (Number.isFinite(savedTimestamp) && savedTimestamp > lastActivity) {
        lastActivity = savedTimestamp;
        lastActivityWrite = savedTimestamp;
        window.clearTimeout(timeoutId);
        timeoutId = window.setTimeout(
          signOutAfterInactivity,
          Math.max(0, SESSION_TIMEOUT_MS - (Date.now() - lastActivity)),
        );
      }
    };

    if (Date.now() - lastActivity >= SESSION_TIMEOUT_MS) {
      signOutAfterInactivity();
    } else {
      localStorage.setItem(activityKey, String(lastActivity));
      timeoutId = window.setTimeout(
        signOutAfterInactivity,
        SESSION_TIMEOUT_MS - (Date.now() - lastActivity),
      );
    }

    window.addEventListener("pointerdown", recordActivity);
    window.addEventListener("pointermove", recordActivity);
    window.addEventListener("keydown", recordActivity);
    window.addEventListener("touchstart", recordActivity);
    window.addEventListener("scroll", recordActivity);
    window.addEventListener("storage", syncActivity);

    return () => {
      window.clearTimeout(timeoutId);
      window.removeEventListener("pointerdown", recordActivity);
      window.removeEventListener("pointermove", recordActivity);
      window.removeEventListener("keydown", recordActivity);
      window.removeEventListener("touchstart", recordActivity);
      window.removeEventListener("scroll", recordActivity);
      window.removeEventListener("storage", syncActivity);
    };
  }, [user]);

  const refreshUserData = async () => {
    if (auth.currentUser) {
      const currentUser = auth.currentUser;
      const resultadoPerfil = await cargarPerfilFirestore(currentUser);
      if (auth.currentUser?.uid === currentUser.uid) {
        setUserData(resultadoPerfil.perfil);
      }
    }
  };

  const logout = async () => {
    await signOut(auth);
    if (user) {
      localStorage.removeItem(`${ACTIVITY_STORAGE_PREFIX}${user.uid}`);
    }
    setUser(null);
    setUserData(null);
  };

  const deleteAccount = async () => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      throw new Error("No hay una sesión activa para eliminar.");
    }

    const userRef = doc(db, "usuarios", currentUser.uid);
    const userSnap = await getDoc(userRef);
    const rolActual = normalizarRol(userSnap.exists() ? userSnap.data().rol : "ciudadano");
    await verificarUltimaCuentaInstitucional(rolActual);
    if (userSnap.exists()) {
      await deleteDoc(userRef);
    }

    try {
      await deleteUser(currentUser);
    } catch (error) {
      if (userSnap.exists()) {
        try {
          await setDoc(userRef, userSnap.data());
        } catch (restoreError) {
          console.error("No se pudo restaurar el perfil tras fallar la eliminación:", restoreError);
        }
      }

      throw error;
    }

    setUser(null);
    setUserData(null);
  };

  const rolOriginal = normalizarRol(userData?.rol);
  const esLegacyFarmacia = rolOriginal === "admin_farmacia";
  const perfilUsuario = userData
    ? esLegacyFarmacia
      ? {
          ...userData,
          rol: "admin_salud",
          nivelInstitucional: "colaborador",
          cargoArea: "Farmacia",
          activo: userData.activo !== false,
        }
      : userData
    : null;
  const rol = normalizarRol(perfilUsuario?.rol);
  const esAdmin = ROLES_ADMIN.has(rol);
  const esDirectorEnte = esAdmin && perfilUsuario?.nivelInstitucional !== "colaborador";
  const esColaboradorEnte = esAdmin && perfilUsuario?.nivelInstitucional === "colaborador";
  const esFarmaceutico = esColaboradorEnte && (
    rolOriginal === "admin_farmacia"
    || perfilUsuario?.rol === "admin_farmacia"
    || String(perfilUsuario?.cargoArea || "").toLowerCase().includes("farmacia")
  );
  const areaSalud = String(perfilUsuario?.cargoArea || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
  const esMedico = esColaboradorEnte
    && perfilUsuario?.rol === "admin_salud"
    && !esFarmaceutico
    && (areaSalud.includes("medicina general") || areaSalud.includes("nutricion"));
  const nombreEnte = NOMBRES_ENTE[rol];

  useEffect(() => {
    if (!user || !esColaboradorEnte || perfilUsuario?.activo !== false) return;
    signOut(auth).catch((error) => {
      console.error("No se pudo cerrar la sesión de una cuenta institucional inactiva:", error);
    });
  }, [user, esColaboradorEnte, perfilUsuario?.activo]);

  return (
    <AuthContext.Provider
      value={{
        user,
        userData: perfilUsuario,
        perfilUsuario,
        rol,
        rolOriginal,
        esAdmin,
        esDirectorEnte,
        esColaboradorEnte,
        esFarmaceutico,
        esMedico,
        nombreEnte,
        loading,
        authError,
        clearAuthError: () => setAuthError(""),
        verificarCuentaActiva,
        logout,
        refreshUserData,
        deleteAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
