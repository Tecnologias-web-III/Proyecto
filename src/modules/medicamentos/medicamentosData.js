import {
  addDoc, collection, deleteDoc, doc, getDoc, getDocs, onSnapshot, query,
  runTransaction, serverTimestamp, setDoc, updateDoc, where,
} from "firebase/firestore";
import { db } from "../../config/firebaseConfig";

export const COLECCION_MEDICAMENTOS = "medicamentos_usuario";

export const COLECCION_FICHAS = "fichas_emergencia";

export const COLECCION_FARMACIAS = "farmacias_locales";
export const COLECCION_DEPENDIENTES = "dependientes_botiquin";
export const COLECCION_REPOSICIONES = "solicitudes_reposicion";
export const COLECCION_TOMAS = "tomas_medicamentos";

export const PRESENTACIONES = ["Pastillas", "Jarabe", "Inyectable", "Gotas"];
export const UNIDADES_DISPENSACION = ["tabletas", "cápsulas", "ml", "gotas", "unidades"];
export const FRECUENCIAS = [
  "Cada 4 horas",
  "Cada 6 horas",
  "Cada 8 horas",
  "Cada 12 horas",
  "Una vez al día",
  "Solo si es necesario",
];
export const TIPOS_SANGRE = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

export const STOCK_MINIMO = 5;

export function esStockCritico(med) {
  const cantidad = Number(med.cantidadDisponible);
  return Number.isFinite(cantidad) && cantidad < STOCK_MINIMO;
}

export function observarMedicamentos(uid, recibir, fallar, propietarioId = uid) {
  if (!uid || !propietarioId) return () => {};
  function iniciarObservacion() {
    const coleccion = collection(db, COLECCION_MEDICAMENTOS);
    const consultas = propietarioId === uid
      ? [
        query(coleccion, where("userId", "==", uid)),
        query(coleccion, where("propietarioId", "==", uid)),
      ]
      : [query(coleccion, where("propietarioId", "==", propietarioId))];
    const resultados = consultas.map(() => []);
    const unsubscribes = consultas.map((consulta, indice) => onSnapshot(
      consulta,
      (snap) => {
        resultados[indice] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const lista = [...new Map(resultados.flat()
          .filter((medicamento) => propietarioId !== uid
            || (medicamento.propietarioId || medicamento.userId) === uid)
          .map((medicamento) => [medicamento.id, medicamento])).values()]
          .sort((a, b) => String(a.nombre || "").localeCompare(String(b.nombre || ""), "es"));
        recibir(lista);
      },
      fallar,
    ));
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
  }
  return iniciarObservacion();
}

export async function obtenerMedicamento(id) {
  const snap = await getDoc(doc(db, COLECCION_MEDICAMENTOS, id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function guardarMedicamento(uid, form, id = null, propietario = {}) {
  const cantidadDisponible = Number(form.cantidadDisponible);
  const cantidadPorToma = Number(form.cantidadPorToma);
  const renovacionesPermitidas = Number(form.renovacionesPermitidas || 0);
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Costa_Rica" }).format(new Date());
  if (!Number.isFinite(cantidadDisponible) || cantidadDisponible < 0
    || !Number.isFinite(cantidadPorToma) || cantidadPorToma <= 0
    || !Number.isInteger(renovacionesPermitidas) || renovacionesPermitidas < 0
    || !UNIDADES_DISPENSACION.includes(form.unidadDispensacion || "unidades")
    || !/^\d{4}-\d{2}-\d{2}$/.test(String(form.fechaVencimiento || ""))
    || form.fechaVencimiento < hoy) {
    throw new Error("Verifica las cantidades, dosis por toma y renovaciones.");
  }
  const datos = {
    nombre: form.nombre.trim(),
    dosis: form.dosis.trim(),
    presentacion: form.presentacion,
    unidadDispensacion: form.unidadDispensacion || "unidades",
    frecuencia: form.frecuencia,
    horarios: form.horarios.trim(),
    indicaciones: String(form.indicaciones || "").trim(),
    cantidadDisponible,
    cantidadPorToma,
    fechaVencimiento: String(form.fechaVencimiento || ""),
    renovacionesPermitidas,
    renovacionesRestantes: renovacionesPermitidas,
    fotoURL: form.fotoURL || "",
    cuidadorNombre: propietario.tipo === "adulto_mayor" ? String(propietario.cuidadorNombre || "").trim() : "",
    cuidadorCorreo: propietario.tipo === "adulto_mayor" ? String(propietario.cuidadorCorreo || "").trim() : "",
    actualizadoEn: serverTimestamp(),
  };

  if (id) {
    const referencia = doc(db, COLECCION_MEDICAMENTOS, id);
    const snapshot = await getDoc(referencia);
    const existente = snapshot.exists() ? snapshot.data() : null;
    if (!existente || existente.origen === "institucional") {
      throw new Error("Los medicamentos prescritos por una institución no se pueden editar desde el botiquín.");
    }
    if ((existente.propietarioId || existente.userId) !== (propietario.id || uid)
      || (existente.cuidadorUid && existente.cuidadorUid !== uid)) {
      throw new Error("No tienes permiso para modificar este medicamento.");
    }
    await updateDoc(referencia, datos);
    return id;
  }
  if (propietario.tipo === "adulto_mayor" || (propietario.id && propietario.id !== uid)) {
    if (!propietario.id || propietario.id === uid) {
      throw new Error("No se encontró a la persona adulta mayor seleccionada.");
    }
    const dependienteSnapshot = await getDoc(doc(db, COLECCION_DEPENDIENTES, propietario.id));
    if (!dependienteSnapshot.exists() || dependienteSnapshot.data().cuidadorUid !== uid) {
      throw new Error("No tienes permiso para agregar medicamentos a esta persona.");
    }
  }
  const ref = await addDoc(collection(db, COLECCION_MEDICAMENTOS), {
    ...datos,
    userId: uid,
    propietarioId: propietario.id || uid,
    propietarioNombre: propietario.nombre || "",
    tipoPropietario: propietario.tipo || "personal",
    cuidadorUid: propietario.cuidadorUid || uid,
    origen: "personal",
    creadoEn: serverTimestamp(),
  });
  return ref.id;
}

export async function eliminarMedicamento(id, uid, propietarioId = uid) {
  const referencia = doc(db, COLECCION_MEDICAMENTOS, id);
  const snapshot = await getDoc(referencia);
  const medicamento = snapshot.exists() ? snapshot.data() : null;
  if (!medicamento || medicamento.origen === "institucional") {
    throw new Error("Los medicamentos institucionales no se pueden eliminar desde el botiquín.");
  }
  if ((medicamento.propietarioId || medicamento.userId) !== propietarioId
    || medicamento.cuidadorUid && medicamento.cuidadorUid !== uid) {
    throw new Error("No tienes permiso para eliminar este medicamento.");
  }
  await deleteDoc(referencia);
}

export function observarDependientes(cuidadorUid, recibir, fallar) {
  if (!cuidadorUid) return () => {};
  return onSnapshot(
    query(collection(db, COLECCION_DEPENDIENTES), where("cuidadorUid", "==", cuidadorUid)),
    (snap) => recibir(snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(a.nombreCompleto || "").localeCompare(String(b.nombreCompleto || ""), "es"))),
    fallar,
  );
}

export async function guardarDependiente(cuidadorUid, form, id = null) {
  const datos = {
    cuidadorUid,
    nombreCompleto: String(form.nombreCompleto || "").trim(),
    cedula: String(form.cedula || "").trim(),
    edad: Number(form.edad),
    parentesco: String(form.parentesco || "").trim(),
    alergiasNotas: String(form.alergiasNotas || "").trim(),
    actualizadoEn: serverTimestamp(),
  };
  if (!datos.cuidadorUid || !datos.nombreCompleto || !datos.cedula
    || !Number.isInteger(datos.edad) || datos.edad < 65 || !datos.parentesco) {
    throw new Error("Completa los datos requeridos de una persona adulta mayor de 65 años.");
  }
  if (id) {
    const referencia = doc(db, COLECCION_DEPENDIENTES, id);
    const anterior = await getDoc(referencia);
    if (!anterior.exists() || anterior.data().cuidadorUid !== cuidadorUid) {
      throw new Error("No tienes permiso para modificar esta persona a cargo.");
    }
    await updateDoc(referencia, datos);
    return id;
  }
  const ref = await addDoc(collection(db, COLECCION_DEPENDIENTES), {
    ...datos,
    creadoEn: serverTimestamp(),
  });
  return ref.id;
}

export async function eliminarDependiente(id, cuidadorUid) {
  const referencia = doc(db, COLECCION_DEPENDIENTES, id);
  const snapshot = await getDoc(referencia);
  if (!snapshot.exists() || snapshot.data().cuidadorUid !== cuidadorUid) {
    throw new Error("No tienes permiso para eliminar esta persona a cargo.");
  }
  const medicamentos = await getDocs(query(
    collection(db, COLECCION_MEDICAMENTOS),
    where("propietarioId", "==", id),
  ));
  if (!medicamentos.empty) {
    throw new Error("No se puede eliminar a esta persona mientras tenga medicamentos en su botiquín.");
  }
  await deleteDoc(referencia);
}

export async function prescribirMedicamento({
  pacienteUid, propietarioId, propietarioNombre, tipoPropietario, cuidadorUid,
  cuidadorNombre, cuidadorCorreo, citaId,
  nombreMedicamento, dosis, frecuencia, duracion, cantidadAsignada,
  unidadDispensacion, cantidadPorToma, fechaVencimiento,
  renovacionesPermitidas, indicaciones, prescritoPor, prescritoPorUid, enteResponsable,
}) {
  const cantidad = Number(cantidadAsignada);
  const cantidadToma = Number(cantidadPorToma);
  const renovaciones = Number(renovacionesPermitidas || 0);
  const nombre = String(nombreMedicamento || "").trim();
  const dosisTexto = String(dosis || "").trim();
  const frecuenciaTexto = String(frecuencia || "").trim();
  const duracionTexto = String(duracion || "").trim();
  const indicacionesTexto = String(indicaciones || "").trim();
  if (!pacienteUid || !propietarioId || !citaId || !prescritoPorUid || !nombre || !dosisTexto
    || !frecuenciaTexto || !duracionTexto || !Number.isFinite(cantidad) || cantidad <= 0
    || !Number.isFinite(cantidadToma) || cantidadToma <= 0
    || !UNIDADES_DISPENSACION.includes(unidadDispensacion)
    || !/^\d{4}-\d{2}-\d{2}$/.test(String(fechaVencimiento || ""))
    || !Number.isInteger(renovaciones) || renovaciones < 0
    || !indicacionesTexto || indicacionesTexto.length > 300) {
    throw new Error("Completa todos los datos de la prescripción y asigna una cantidad válida.");
  }
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Costa_Rica" }).format(new Date());
  if (String(fechaVencimiento) < hoy || cantidadToma > cantidad) {
    throw new Error("La fecha de vencimiento debe ser futura y la cantidad por toma no puede superar el total entregado.");
  }
  const citaSnapshot = await getDoc(doc(db, "citas_nutricionales", citaId));
  if (!citaSnapshot.exists()) throw new Error("La cita vinculada ya no está disponible.");
  const cita = citaSnapshot.data();
  if (cita.estado !== "Confirmada"
    || (cita.usuarioId || cita.userId) !== pacienteUid
    || cita.asignadoAUid !== prescritoPorUid) {
    throw new Error("Solo el médico asignado puede prescribir durante una cita confirmada de este paciente.");
  }
  const funcionarioSnapshot = await getDoc(doc(db, "usuarios", prescritoPorUid));
  const funcionario = funcionarioSnapshot.exists() ? funcionarioSnapshot.data() : null;
  const areaFuncionario = String(funcionario?.cargoArea || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
  if (!funcionario
    || funcionario.activo === false
    || funcionario.rol !== "admin_salud"
    || funcionario.nivelInstitucional !== "colaborador"
    || (!areaFuncionario.includes("medicina") && !areaFuncionario.includes("nutricion"))) {
    throw new Error("Solo el personal médico activo puede prescribir medicamentos clínicos.");
  }
  if (tipoPropietario === "adulto_mayor") {
    const dependiente = await getDoc(doc(db, COLECCION_DEPENDIENTES, propietarioId));
    if (!dependiente.exists() || dependiente.data().cuidadorUid !== pacienteUid) {
      throw new Error("El adulto mayor no está vinculado al ciudadano seleccionado.");
    }
  } else if (propietarioId !== pacienteUid) {
    throw new Error("El perfil personal seleccionado no coincide con el paciente.");
  }
  const prescripcionesDeCita = await getDocs(query(
    collection(db, COLECCION_MEDICAMENTOS),
    where("citaId", "==", citaId),
  ));
  const prescripcionExistente = prescripcionesDeCita.docs.find((documento) => {
    const existente = documento.data();
    return existente.propietarioId === propietarioId
      && String(existente.nombre || existente.nombreMedicamento || "").trim().toLocaleLowerCase() === nombre.toLocaleLowerCase();
  });
  if (prescripcionExistente) {
    const existente = prescripcionExistente.data();
    if (existente.dosis === dosisTexto
      && Number(existente.cantidadPorToma) === cantidadToma
      && existente.frecuencia === frecuenciaTexto
      && Number(existente.cantidadAsignada) === cantidad) {
      return prescripcionExistente.id;
    }
    throw new Error("Ya existe una prescripción de ese medicamento para esta cita.");
  }
  const ref = await addDoc(collection(db, COLECCION_MEDICAMENTOS), {
    userId: pacienteUid,
    citaId,
    doctorAsignadoId: cita.doctorAsignadoId || prescritoPorUid,
    doctorAsignadoNombre: cita.doctorAsignadoNombre || prescritoPor,
    asignadoAUid: "",
    asignadoANombre: "",
    asignadoACorreo: "",
    asignadoAArea: "Farmacia",
    propietarioId,
    propietarioNombre,
    tipoPropietario,
    cuidadorUid: cuidadorUid || pacienteUid,
    cuidadorNombre: tipoPropietario === "adulto_mayor" ? String(cuidadorNombre || "").trim() : "",
    cuidadorCorreo: tipoPropietario === "adulto_mayor" ? String(cuidadorCorreo || "").trim() : "",
    nombre,
    nombreMedicamento: nombre,
    dosis: dosisTexto,
    unidadDispensacion,
    cantidadPorToma: cantidadToma,
    frecuencia: frecuenciaTexto,
    duracion: duracionTexto,
    cantidadAsignada: cantidad,
    cantidadDisponible: cantidad,
    fechaVencimiento,
    renovacionesPermitidas: renovaciones,
    renovacionesRestantes: renovaciones,
    indicaciones: indicacionesTexto,
    presentacion: "Asignación institucional",
    origen: "institucional",
    prescritoPor,
    prescritoPorUid,
    enteResponsable,
    fechaPrescripcion: serverTimestamp(),
    actualizadoEn: serverTimestamp(),
    creadoEn: serverTimestamp(),
  });
  return ref.id;
}

export async function registrarToma(medicamento, userUid, propietarioId, cuidadorUid) {
  const referencia = doc(db, COLECCION_MEDICAMENTOS, medicamento.id);
  const tomaRef = doc(collection(db, COLECCION_TOMAS));
  let cantidadDisponible = 0;
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(referencia);
    if (!snapshot.exists()) throw new Error("El medicamento ya no está disponible.");
    const actual = snapshot.data();
    if ((actual.propietarioId || actual.userId) !== propietarioId
      || actual.cuidadorUid && actual.cuidadorUid !== cuidadorUid
      || actual.userId !== userUid) {
      throw new Error("No tienes permiso para registrar tomas de este medicamento.");
    }
    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Costa_Rica" }).format(new Date());
    if (actual.fechaVencimiento && actual.fechaVencimiento < hoy) {
      throw new Error("Medicamento vencido. No se puede registrar una toma.");
    }
    const saldo = Number(actual.cantidadDisponible) || 0;
    const cantidadDescontada = Number(actual.cantidadPorToma ?? 1);
    if (!Number.isFinite(cantidadDescontada) || cantidadDescontada <= 0) {
      throw new Error("La cantidad configurada por toma no es válida.");
    }
    if (saldo < cantidadDescontada) throw new Error("No hay saldo suficiente para completar la dosis indicada.");
    cantidadDisponible = Math.max(0, Number((saldo - cantidadDescontada).toFixed(3)));
    transaction.update(referencia, {
      cantidadDisponible,
      actualizadoEn: serverTimestamp(),
    });
    transaction.set(tomaRef, {
      medicamentoId: medicamento.id,
      nombreMedicamento: actual.nombre || actual.nombreMedicamento || "",
      userId: userUid,
      propietarioId,
      cuidadorUid,
      cantidadDescontada,
      unidadDispensacion: actual.unidadDispensacion || "unidades",
      tomadaEn: serverTimestamp(),
    });
  });
  return cantidadDisponible;
}

export async function solicitarReposicion(medicamento, userUid, propietarioId, cuidadorUid) {
  const medicamentoRef = doc(db, COLECCION_MEDICAMENTOS, medicamento.id);
  const solicitudRef = doc(db, COLECCION_REPOSICIONES, `reposicion_${medicamento.id}`);
  await runTransaction(db, async (transaction) => {
    const [medicamentoSnapshot, solicitudSnapshot] = await Promise.all([
      transaction.get(medicamentoRef),
      transaction.get(solicitudRef),
    ]);
    if (!medicamentoSnapshot.exists() || medicamentoSnapshot.data().origen !== "institucional") {
      throw new Error("Solo se pueden solicitar reposiciones de medicamentos institucionales.");
    }
    const datosMedicamento = medicamentoSnapshot.data();
    if ((datosMedicamento.propietarioId || datosMedicamento.userId) !== propietarioId
      || datosMedicamento.userId !== userUid
      || datosMedicamento.cuidadorUid && datosMedicamento.cuidadorUid !== cuidadorUid) {
      throw new Error("No tienes permiso para solicitar la reposición de este medicamento.");
    }
    if (Number.isFinite(Number(datosMedicamento.renovacionesRestantes))
      && Number(datosMedicamento.renovacionesRestantes) <= 0) {
      throw new Error("Esta prescripción no tiene renovaciones disponibles.");
    }
    const solicitudAnterior = solicitudSnapshot.exists() ? solicitudSnapshot.data() : null;
    if (["Pendiente", "En Revisión", "Aprobada"].includes(solicitudAnterior?.estado)) {
      throw new Error("Ya existe una reposición en curso para este medicamento.");
    }
    if (solicitudAnterior) {
      const archivoRef = doc(collection(db, COLECCION_REPOSICIONES));
      transaction.set(archivoRef, {
        ...solicitudAnterior,
        solicitudIdOriginal: solicitudRef.id,
        archivadaEn: serverTimestamp(),
      });
    }
    const cantidad = Number(datosMedicamento.cantidadAsignada);
    transaction.set(solicitudRef, {
      medicamentoId: medicamento.id,
      nombreMedicamento: datosMedicamento.nombre || datosMedicamento.nombreMedicamento || "",
      cantidadSolicitada: Number.isFinite(cantidad) && cantidad > 0 ? cantidad : 1,
      unidadDispensacion: datosMedicamento.unidadDispensacion || "unidades",
      userId: userUid,
      propietarioId,
      propietarioNombre: datosMedicamento.propietarioNombre || "",
      tipoPropietario: datosMedicamento.tipoPropietario || "personal",
      cuidadorUid,
      asignadoAUid: "",
      asignadoANombre: "",
      asignadoACorreo: "",
      asignadoAArea: "Farmacia",
      estado: "Pendiente",
      creadoEn: serverTimestamp(),
      actualizadoEn: serverTimestamp(),
    });
  });
  return solicitudRef.id;
}

export async function gestionarReposicion({
  solicitudId, medicamentoId, estado, observacion, evidenciaUrl, uid,
  nombreEnte, cantidadAprobada, responsable = {}, rol = "", correoUsuario = "",
  esDirectorEnte = false, esFarmaceutico = false,
}) {
  const solicitudRef = doc(db, COLECCION_REPOSICIONES, solicitudId);
  const medicamentoRef = doc(db, COLECCION_MEDICAMENTOS, medicamentoId);
  await runTransaction(db, async (transaction) => {
    const solicitudSnapshot = await transaction.get(solicitudRef);
    const medicamentoSnapshot = await transaction.get(medicamentoRef);
    if (!solicitudSnapshot.exists() || !medicamentoSnapshot.exists()) {
      throw new Error("La solicitud o el medicamento ya no están disponibles.");
    }
    const solicitud = solicitudSnapshot.data();
    const comentario = String(observacion || "").trim();
    if (solicitud.medicamentoId !== medicamentoId || !comentario || comentario.length > 300) {
      throw new Error("La solicitud no coincide con el medicamento o falta una observación de hasta 300 caracteres.");
    }
    const actorUid = responsable.responsableUid || uid || "";
    const correoActor = String(correoUsuario || responsable.responsableCorreo || "").trim().toLowerCase();
    const asignadoAlActor = solicitud.asignadoAUid === actorUid
      || (correoActor && String(solicitud.asignadoACorreo || "").trim().toLowerCase() === correoActor);
    const puedeTomarPendiente = esFarmaceutico
      && solicitud.estado === "Pendiente"
      && !solicitud.asignadoAUid;
    if (!esDirectorEnte && (!esFarmaceutico || (!asignadoAlActor && !puedeTomarPendiente))) {
      throw new Error("Solo puedes gestionar solicitudes de reposición asignadas a tu cuenta.");
    }
    const medicamento = medicamentoSnapshot.data();
    if (solicitud.propietarioId && solicitud.propietarioId !== (medicamento.propietarioId || medicamento.userId)) {
      throw new Error("La solicitud no corresponde al propietario de este medicamento.");
    }
    let cantidadAprobadaFinal = null;
    let medicamentoActualizado = {};
    if (estado === "Aprobada" || estado === "Rechazada") {
      if (!["Pendiente", "En Revisión"].includes(solicitud.estado)) {
        throw new Error("Solo se pueden aprobar o rechazar solicitudes pendientes o en revisión.");
      }
      if (estado === "Aprobada") {
        const cantidad = Number(cantidadAprobada);
        const tieneControlRenovaciones = Object.prototype.hasOwnProperty.call(medicamento, "renovacionesRestantes");
        const restantes = Number(medicamento.renovacionesRestantes);
        if (!Number.isFinite(cantidad) || cantidad <= 0) {
          throw new Error("Ingresa una cantidad aprobada mayor que cero.");
        }
        const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Costa_Rica" }).format(new Date());
        if (medicamento.fechaVencimiento && medicamento.fechaVencimiento < hoy) {
          throw new Error("No se puede aprobar la reposición de un medicamento vencido.");
        }
        if (tieneControlRenovaciones && (!Number.isFinite(restantes) || restantes <= 0)) {
          throw new Error("La prescripción no tiene renovaciones disponibles.");
        }
        cantidadAprobadaFinal = cantidad;
        medicamentoActualizado = {
          cantidadDisponible: Number((Number(medicamento.cantidadDisponible || 0) + cantidad).toFixed(3)),
          ...(tieneControlRenovaciones ? { renovacionesRestantes: restantes - 1 } : {}),
        };
      }
    } else if (estado === "Cerrada") {
      if (solicitud.estado !== "Aprobada") throw new Error("Solo se pueden cerrar solicitudes aprobadas.");
      if (!evidenciaUrl) throw new Error("Adjunta evidencia antes de cerrar la reposición.");
    } else {
      throw new Error("El estado de reposición solicitado no es válido.");
    }
    const responsableNombre = responsable.responsableNombre || "Funcionario Institucional";
    const responsableCorreo = responsable.responsableCorreo || "";
    const responsableUid = responsable.responsableUid || uid || "";
    const entrada = {
      estado,
      observacion: comentario,
      fecha: new Date().toISOString(),
      evidenciaUrl: evidenciaUrl || "",
      responsableNombre,
      responsableCorreo,
      responsableUid,
      enteResponsable: responsable.enteResponsable || nombreEnte || "",
      rolEnte: rol,
      tipoEvento: "reposicion",
      asignadoAUid: solicitud.asignadoAUid || responsable.asignadoAUid || "",
      asignadoANombre: solicitud.asignadoANombre || responsable.asignadoANombre || "",
      asignadoACorreo: solicitud.asignadoACorreo || responsable.asignadoACorreo || "",
      asignadoAArea: solicitud.asignadoAArea || responsable.asignadoAArea || "Farmacia",
    };
    const actualizacion = {
      estado,
      observacion: comentario,
      evidenciaUrl: evidenciaUrl || solicitud.evidenciaUrl || "",
      gestionadoPor: responsableUid,
      responsableNombre,
      responsableCorreo,
      responsableUid,
      enteResponsable: responsable.enteResponsable || nombreEnte || "",
      rolEnte: rol,
      asignadoAUid: solicitud.asignadoAUid || responsable.asignadoAUid || "",
      asignadoANombre: solicitud.asignadoANombre || responsable.asignadoANombre || "",
      asignadoACorreo: solicitud.asignadoACorreo || responsable.asignadoACorreo || "",
      asignadoAArea: solicitud.asignadoAArea || responsable.asignadoAArea || "Farmacia",
      actualizadoEn: serverTimestamp(),
      historial: [...(Array.isArray(solicitud.historial) ? solicitud.historial : []), entrada],
      ...(estado === "Aprobada" ? {
        cantidadAprobada: cantidadAprobadaFinal,
        aprobadaEn: serverTimestamp(),
      } : {}),
      ...(estado === "Cerrada" ? { cerradaEn: serverTimestamp() } : {}),
    };
    transaction.update(solicitudRef, actualizacion);
    if (estado === "Aprobada" || estado === "Cerrada") {
      transaction.update(medicamentoRef, {
        ...medicamentoActualizado,
        ...responsable,
        historial: [...(Array.isArray(medicamento.historial) ? medicamento.historial : []), entrada],
        actualizadoEn: serverTimestamp(),
      });
    }
  });
}

export function observarFicha(uid, recibir, fallar) {
  if (!uid) return () => {};
  return onSnapshot(
    doc(db, COLECCION_FICHAS, uid),
    (snap) => recibir(snap.exists() ? snap.data() : null),
    fallar,
  );
}

export function guardarFicha(uid, form) {
  return setDoc(
    doc(db, COLECCION_FICHAS, uid),
    {
      tipoSangre: form.tipoSangre,
      alergias: form.alergias.trim(),
      condiciones: form.condiciones.trim(),
      contactoNombre: form.contactoNombre.trim(),
      contactoTelefono: form.contactoTelefono.trim(),
      contactoParentesco: form.contactoParentesco.trim(),
      userId: uid,
      actualizadoEn: serverTimestamp(),
    },
    { merge: true },
  );
}

export function observarFarmacias(recibir, fallar) {
  return onSnapshot(
    collection(db, COLECCION_FARMACIAS),
    (snap) => {
      const lista = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      lista.sort((a, b) => String(a.nombre || "").localeCompare(String(b.nombre || ""), "es"));
      recibir(lista);
    },
    fallar,
  );
}

export async function guardarFarmacia(uid, form, id = null) {
  const datos = {
    nombre: form.nombre.trim(),
    direccion: form.direccion.trim(),
    telefono: form.telefono.trim(),
    horario: form.horario.trim(),
    latitud: form.latitud === "" ? null : Number(form.latitud),
    longitud: form.longitud === "" ? null : Number(form.longitud),
    actualizadoEn: serverTimestamp(),
  };

  if (id) {
    await updateDoc(doc(db, COLECCION_FARMACIAS, id), datos);
    return id;
  }
  const ref = await addDoc(collection(db, COLECCION_FARMACIAS), {
    ...datos,
    userId: uid,
    creadoEn: serverTimestamp(),
  });
  return ref.id;
}

export function eliminarFarmacia(id) {
  return deleteDoc(doc(db, COLECCION_FARMACIAS, id));
}

export function urlMapa(lat, lng) {
  const la = Number(lat);
  const lo = Number(lng);
  if (lat === null || lng === null || lat === "" || lng === "" || !Number.isFinite(la) || !Number.isFinite(lo)) {
    return { embed: "", externo: "" };
  }
  const d = 0.008;
  const bbox = [lo - d, la - d, lo + d, la + d].map((n) => n.toFixed(5)).join("%2C");
  return {
    embed: `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=openstreetmap&marker=${la.toFixed(5)}%2C${lo.toFixed(5)}`,
    externo: `https://www.openstreetmap.org/?mlat=${la.toFixed(5)}&mlon=${lo.toFixed(5)}#map=16/${la.toFixed(5)}/${lo.toFixed(5)}`,
  };
}