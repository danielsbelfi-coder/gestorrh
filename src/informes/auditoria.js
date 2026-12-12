// Paquete BA: auditoría (funciones puras). Ver «Paquete BA» en el SPEC.
// Cada petición que cambia datos (POST, PUT, PATCH, DELETE) y termina bien queda registrada con quién, cuándo, en qué
// empresa, qué hizo y sobre qué. La acción se describe a partir de la ruta: el recurso (último segmento conocido) y
// el verbo (último segmento de acción, o crear / modificar / eliminar según el método).

// Recursos de la API (segmento de la ruta → nombre para mostrar).
const RECURSOS = {
    "empresas": "Empresa", "sucursales": "Sucursal", "personas": "Persona", "trabajadores": "Trabajador", "contratos": "Contrato",
    "anexos": "Anexo", "cargos": "Cargo", "asistencias": "Asistencia", "cartas-aviso": "Carta de aviso", "correcciones": "Corrección de marca", "parametros-legales": "Parámetros legales",
    "periodos-remuneracion": "Periodo", "liquidaciones": "Liquidación", "variables-recurrentes": "Variable permanente", "variables": "Variable del mes",
    "resumenes-asistencia": "Resumen de asistencia", "licencias-medicas": "Licencia médica", "finiquitos": "Finiquito", "jornadas": "Jornada",
    "turnos-conduccion": "Turno de conducción", "tipos-espera": "Tipo de espera", "feriados": "Feriado", "vacaciones": "Vacaciones",
    "centros-costo": "Centro de costo", "asignaciones": "Centro de costo del trabajador", "conceptos": "Concepto", "factores-actualizacion": "Factores de actualización",
    "dj1887": "DJ 1887", "usuarios": "Usuario", "accesos-soporte": "Acceso de soporte", "cuentas": "Cuenta", "previsiones": "Previsión",
    "cargas-familiares": "Carga familiar", "ahorros-voluntarios": "Ahorro voluntario", "descansos": "Descanso compensatorio",
    "pagos-adicionales": "Pago de días adicionales", "compensacion-he": "Compensación de horas extra", "saldo-inicial": "Saldo inicial de vacaciones",
    "domingos": "Domingos del contrato", "rol-privado": "Rol privado", "rol": "Rol del usuario", "inscripcion": "Inscripción masiva",
    "importar-previsiones": "Carga masiva de previsión", "tasas": "Tasas", "mutualidades": "Mutualidad",
    "sueldos-pactados": "Sueldo pactado"
}

// Segmentos de acción (→ verbo). Los que también son recursos (rol-privado, domingos…) se tratan como recurso.
const ACCIONES = {
    "aprobar": "Aprobar", "aprobar-mes": "Aprobar el mes", "rechazar": "Rechazar", "devolver": "Devolver", "firmar": "Firmar",
    "fecha-firma": "Corregir la fecha de firma", "anular": "Anular", "reemplazar": "Reemplazar", "descartar": "Descartar",
    "emitir": "Emitir", "pagar": "Registrar el pago", "cerrar": "Cerrar", "cerrar-otras": "Cerrar otras sesiones", "reabrir": "Reabrir",
    "abrir-mes": "Abrir el mes", "cargar-mes": "Cargar el mes", "calcular": "Calcular", "recalcular": "Recalcular", "generar": "Generar",
    "eliminar": "Eliminar", "quitar": "Quitar", "quitar-termino": "Quitar el término", "desactivar": "Desactivar", "reactivar": "Reactivar",
    "suspender": "Suspender", "revocar": "Revocar", "restablecer-acceso": "Restablecer el acceso", "restablecer-principal": "Restablecer",
    "importar": "Importar", "lote": "Aprobar en lote", "no-cobrar": "No cobrar", "confirmar": "Confirmar", "cancelar": "Cancelar",
    "iniciar": "Iniciar", "progresivo": "Registrar años previos (progresivo)", "devengo-diario": "Cambiar el devengo", "art58": "Cambiar el art. 58",
    "codigo-lre": "Cambiar el código LRE", "plan": "Cambiar el plan", "admin-cuenta": "Cambiar el administrador de la cuenta"
}

// Rutas que no se registran: sesión, contraseña y segundo factor (no son cambios de datos de la empresa).
// Paquete BY: la vista previa de una carta no cambia nada.
const EXCLUIDAS = [/^\/api\/auth(\/|$)/, /^\/api\/soporte\/sesion/, /^\/api\/cartas-amonestacion\/vista-previa$/]

const esId = (segmento) => /^\d+$/.test(segmento)

// Casos que la regla general describe mal: [método, ruta, acción, entidad, posición del id en la ruta].
const ESPECIALES = [
    // Paquete CG: días de trabajo y descanso de los choferes del art. 25.
    ["PUT", /^\/api\/programacion-dias$()/, "Programar: días de trabajo y descanso (art. 25)", "Programación de días"],
    ["POST", /^\/api\/programacion-dias\/patron$()/, "Programar con patrón: días de trabajo y descanso (art. 25)", "Programación de días"],
    ["POST", /^\/api\/programacion-dias\/planilla$()/, "Carga masiva: días de trabajo y descanso (art. 25)", "Programación de días"],
    // Paquete CC.
    ["PATCH", /^\/api\/cuenta\/seguridad$()/, "Cambiar: exigencia de la verificación en dos pasos", "Cuenta"],
    ["POST", /^\/api\/centros-costo\/trabajador\/(\d+)$/, "Cambiar: centro de costo del trabajador", "Centro de costo del trabajador"],
    ["PUT", /^\/api\/cuenta\/usuarios\/(\d+)\/empresas\/\d+\/centros-costo$/, "Cambiar: centros de costo que ve el usuario", "Usuario"],
    ["PUT", /^\/api\/cuenta\/usuarios\/(\d+)\/empresas\/\d+\/rol$/, "Asignar: rol del usuario en la empresa", "Usuario"],
    ["PATCH", /^\/api\/cuenta\/usuarios\/(\d+)\/empresas\/\d+\/quitar$/, "Quitar: rol del usuario en la empresa", "Usuario"],
    // El id de la liquidación calculada sale de la respuesta (en la ruta va el del periodo).
    ["POST", /^\/api\/periodos-remuneracion\/\d+\/liquidaciones$()/, "Calcular: liquidación", "Liquidación"],
    ["POST", /^\/api\/periodos-remuneracion\/(\d+)\/liquidaciones\/emitir$/, "Emitir todas: liquidaciones del periodo", "Periodo"],
    ["POST", /^\/api\/periodos-remuneracion$()/, "Abrir: periodo", "Periodo"],
    ["PATCH", /^\/api\/asistencias\/(\d+)\/aprobacion$/, "Aprobar o devolver: asistencia", "Asistencia"],
    ["POST", /^\/api\/asistencias\/rango$()/, "Registrar por rango: asistencia", "Asistencia"],
    ["POST", /^\/api\/cartas-amonestacion\/plantillas$()/, "Crear: carta tipo de amonestación", "Carta de amonestación"],
    ["PUT", /^\/api\/cartas-amonestacion\/plantillas\/(\d+)$/, "Editar: carta tipo de amonestación", "Carta de amonestación"],
    ["DELETE", /^\/api\/cartas-amonestacion\/plantillas\/(\d+)$/, "Eliminar: carta tipo de amonestación", "Carta de amonestación"],
    ["POST", /^\/api\/cartas-amonestacion$()/, "Crear: carta de amonestación", "Carta de amonestación"],
    ["PUT", /^\/api\/cartas-amonestacion\/(\d+)$/, "Editar: carta de amonestación", "Carta de amonestación"],
    ["PATCH", /^\/api\/cartas-amonestacion\/(\d+)\/emitir$/, "Emitir: carta de amonestación", "Carta de amonestación"],
    ["PATCH", /^\/api\/cartas-amonestacion\/(\d+)\/entrega$/, "Registrar entrega: carta de amonestación", "Carta de amonestación"],
    ["PATCH", /^\/api\/cartas-amonestacion\/(\d+)\/anular$/, "Anular: carta de amonestación", "Carta de amonestación"],
    ["POST", /^\/api\/anticipos$()/, "Registrar: anticipos del mes", "Anticipo"],
    ["POST", /^\/api\/anticipos\/montos$()/, "Carga masiva: montos mensuales de anticipo", "Anticipo"],
    ["DELETE", /^\/api\/anticipos\/(\d+)$/, "Eliminar: anticipo", "Anticipo"],
    ["POST", /^\/api\/anexos-personalizados\/plantillas$()/, "Crear: plantilla de anexo", "Plantilla de anexo"],
    ["PUT", /^\/api\/anexos-personalizados\/plantillas\/(\d+)$/, "Editar: plantilla de anexo", "Plantilla de anexo"],
    ["DELETE", /^\/api\/anexos-personalizados\/plantillas\/(\d+)$/, "Eliminar: plantilla de anexo", "Plantilla de anexo"],
    ["POST", /^\/api\/anexos-personalizados$()/, "Crear: anexo personalizado", "Anexo personalizado"],
    ["PUT", /^\/api\/anexos-personalizados\/(\d+)$/, "Corregir: anexo personalizado", "Anexo personalizado"],
    ["PATCH", /^\/api\/anexos-personalizados\/(\d+)\/firmar$/, "Firmar: anexo personalizado", "Anexo personalizado"],
    ["PATCH", /^\/api\/anexos-personalizados\/(\d+)\/anular$/, "Anular: anexo personalizado", "Anexo personalizado"],
    ["DELETE", /^\/api\/anexos-personalizados\/(\d+)$/, "Descartar: anexo personalizado", "Anexo personalizado"],
    ["POST", /^\/api\/programacion-turnos\/varios$()/, "Programar a varios: turnos", "Programación de turnos"],
    ["POST", /^\/api\/programacion-turnos\/trabajador\/(\d+)$/, "Programar: turnos", "Programación de turnos"],
    ["DELETE", /^\/api\/programacion-turnos\/(\d+)$/, "Eliminar: programación de turnos", "Programación de turnos"],
    ["PUT", /^\/api\/empresas\/(\d+)\/logo$/, "Cambiar logo: empresa", "Empresa"],
    ["DELETE", /^\/api\/empresas\/(\d+)\/logo$/, "Quitar logo: empresa", "Empresa"],
    ["POST", /^\/api\/centros-costo\/importar$()/, "Importar: centros de costo", "Centro de costo"],
    ["POST", /^\/api\/centros-costo\/asignar-varios$()/, "Asignar a varios: centro de costo", "Centro de costo"],
    ["PATCH", /^\/api\/cartas-aviso\/(\d+)\/entrega$/, "Registrar entrega: carta de aviso", "Carta de aviso"],
    ["PATCH", /^\/api\/cartas-aviso\/(\d+)\/anular$/, "Anular: carta de aviso", "Carta de aviso"],
    ["POST", /^\/api\/importar-condiciones\/pactados$()/, "Importar: sueldos pactados", "Sueldo pactado"],
    ["POST", /^\/api\/importar-condiciones\/permanentes$()/, "Importar: variables permanentes", "Variable permanente"]
]

// metodo + ruta (sin query) → { accion, entidad, entidad_id } o null si no se registra.
function describirAccion(metodo, url) {
    const ruta = String(url).split("?")[0]
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(metodo) || !ruta.startsWith("/api/") || EXCLUIDAS.some((r) => r.test(ruta))) {
        return null
    }
    for (const [m, patron, accion, entidad] of ESPECIALES) {
        const coincide = m === metodo && ruta.match(patron)
        if (coincide) {
            return { accion, entidad, entidad_id: coincide[1] ? Number(coincide[1]) : null }
        }
    }
    const segmentos = ruta.slice(5).split("/").filter(Boolean)
    let entidad = null
    let entidadId = null
    let verbo = null
    for (let i = 0; i < segmentos.length; i++) {
        const s = segmentos[i]
        if (esId(s)) {
            if (entidad) entidadId = Number(s)
            continue
        }
        if (RECURSOS[s]) {
            entidad = RECURSOS[s]
            entidadId = null
            // Un recurso que es la última parte de una ruta de acción (/contratos/5/rol-privado) cambia el recurso padre.
            if (["rol-privado", "domingos", "compensacion-he", "saldo-inicial", "rol"].includes(s) && i > 0) {
                verbo = "Cambiar"
            }
            continue
        }
        if (ACCIONES[s]) {
            verbo = ACCIONES[s]
        }
    }
    if (!entidad) {
        entidad = segmentos[0] ?? "API"
    }
    if (!verbo) {
        verbo = metodo === "POST" ? "Crear" : metodo === "DELETE" ? "Eliminar" : "Modificar"
    }
    // Último id de la ruta como referencia (el del recurso principal si el último segmento es una acción).
    if (entidadId === null) {
        const ids = segmentos.filter(esId)
        entidadId = ids.length ? Number(ids[ids.length - 1]) : null
    }
    return { accion: `${verbo}: ${entidad.charAt(0).toLowerCase() + entidad.slice(1)}`, entidad, entidad_id: entidadId }
}

// Trabajador al que se refiere la acción: en el cuerpo enviado o en la respuesta (para filtrar por trabajador).
function trabajadorDe(cuerpo, respuesta) {
    const candidatos = [cuerpo?.trabajador_id, respuesta?.trabajador_id, respuesta?.Trabajador?.id, respuesta?.contrato?.trabajador_id, respuesta?.anexo?.trabajador_id]
    const valido = candidatos.find((v) => /^[1-9]\d*$/.test(String(v ?? "")))
    return valido === undefined ? null : Number(valido)
}

// Motivo, si la acción lo pide (anular, reabrir, recalcular, eliminar…). Nada más del cuerpo se guarda.
function motivoDe(cuerpo) {
    const motivo = cuerpo?.motivo ?? cuerpo?.motivo_anulacion ?? cuerpo?.motivo_version
    return typeof motivo === "string" && motivo.trim() ? motivo.trim().slice(0, 500) : null
}

module.exports = { RECURSOS, ACCIONES, describirAccion, trabajadorDe, motivoDe }
