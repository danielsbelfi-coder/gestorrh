// Paquete AO: rol ASISTENCIA («Digitador de asistencia»). Solo ingresa asistencia: marcas, libro y turnos de
// conducción, sin aprobar (los permisos de escritura los da PERMISOS: REGISTRAR_ASISTENCIA y SOLICITAR_CORRECCION).
// Para leer, en las empresas donde tiene este rol solo ve lo que necesitan esas pantallas:
// - Rutas permitidas (cualquier otra ruta no ve esas empresas, como si no las tuviera).
// - En lo que sí ve se quitan los datos de dinero y personales (sueldos, montos, valor hora, banco, previsión,
//   contacto): un digitador no necesita ver cuánto gana cada trabajador.

const ROL = "ASISTENCIA"

// [método o "*", prefijo de la ruta]
const RUTAS = [
    ["*", "/api/asistencias"],
    ["*", "/api/turnos-conduccion"],
    // Paquete CI: la grilla de la asistencia del mes (solo lectura; registra con /api/asistencias).
    ["GET", "/api/asistencia-mes"],
    ["GET", "/api/tipos-espera"],
    ["GET", "/api/feriados"],
    ["GET", "/api/empresas"],
    // Solo la lista de periodos y un periodo (no sus liquidaciones, PDF, Previred, LRE ni nómina): paquete AQ.
    ["GET", /^\/api\/periodos-remuneracion(\/\d+)?$/],
    ["GET", "/api/jornadas"],
    ["GET", "/api/personas"],
    ["GET", "/api/trabajadores"]
]

function rutaPermitida(metodo, url) {
    const ruta = String(url).split("?")[0]
    return RUTAS.some(([m, prefijo]) => (m === "*" || m === metodo) && (prefijo instanceof RegExp
        ? prefijo.test(ruta)
        : ruta === prefijo || ruta.startsWith(`${prefijo}/`)))
}

// Claves que no se muestran a un digitador (en cualquier nivel de la respuesta).
const CLAVES_OCULTAS = /^(sueldo|monto|valor_?hora|valorhora|valordia|valor_dia|remuneracion|banco|numero_cuenta|tipo_cuenta|cuenta_bancaria|direccion|telefono|email|fecha_nacimiento|afp|isapre|plan_isapre|sistema_salud|prevision|gratificacion|asignacion|bono|ultimo_sueldo|tramos_sueldo)/i

function limpiar(valor) {
    if (Array.isArray(valor)) {
        return valor.map(limpiar)
    }
    if (valor === null || typeof valor !== "object" || valor instanceof Date) {
        return valor
    }
    const plano = typeof valor.toJSON === "function" ? valor.toJSON() : valor
    if (plano !== valor) {
        return limpiar(plano)
    }
    return Object.fromEntries(Object.entries(valor)
        .filter(([clave]) => !CLAVES_OCULTAS.test(clave.replace(/[A-Z]/g, (l) => `_${l.toLowerCase()}`)) && !CLAVES_OCULTAS.test(clave))
        .map(([clave, v]) => [clave, limpiar(v)]))
}

// Aplica el rol a la petición. rolesPorEmpresa: Map empresa_id → código del rol. Devuelve las empresas permitidas
// para esta ruta y si hay que limpiar la respuesta.
function aplicarRolAsistencia({ metodo, url, empresasPermitidas, rolesPorEmpresa }) {
    const digitador = empresasPermitidas.filter((id) => rolesPorEmpresa.get(id) === ROL)
    if (digitador.length === 0) {
        return { empresasPermitidas, limpiarRespuesta: false }
    }
    if (!rutaPermitida(metodo, url)) {
        return { empresasPermitidas: empresasPermitidas.filter((id) => rolesPorEmpresa.get(id) !== ROL), limpiarRespuesta: false }
    }
    return { empresasPermitidas, limpiarRespuesta: true }
}

module.exports = { ROL, RUTAS, rutaPermitida, limpiar, aplicarRolAsistencia }
