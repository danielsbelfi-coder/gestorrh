// Paquete BI: asignación masiva de centros de costo por planilla (función pura). Mismo estilo que las demás cargas
// masivas: plantilla .xlsx con lista desplegable, se sube como CSV, se revisa todo y si una fila falla no se carga nada.
const { normalizar, MAXIMO_FILAS } = require("../trabajadores/importacion_personas.js")
const { leerFechaDesde } = require("../remuneraciones/importacion_condiciones.js")
const { limpiarRut } = require("../shared/rut.js")

const texto = (v) => String(v ?? "").trim()
const SIN_CENTRO = ["sin centro", "sin centro de costo", "ninguno", "quitar"]

const COLUMNAS_CENTROS = ["rut", "dv", "centro", "desde"]
const AYUDA_CENTROS = [
    ["rut", "sí", "RUT del trabajador (con relación vigente en la empresa), sin dígito verificador."],
    ["dv", "sí", "Dígito verificador del RUT (0-9 o K)."],
    ["centro", "sí", "Centro de costo por código o nombre (hoja Valores válidos). «sin centro» lo deja sin centro desde esa fecha."],
    ["desde", "sí", "Desde cuándo rige: dd-mm-aaaa o mm-aaaa (se toma el día 1). No puede ser de un mes cerrado; un mes cuenta para el centro vigente a su cierre."]
]

// Centro por código o nombre, sin mayúsculas ni tildes. undefined si no existe; null si es «sin centro».
function buscarCentro(centros, valor) {
    const k = normalizar(valor).replace(/\s+/g, " ")
    if (SIN_CENTRO.includes(k)) return null
    return centros.find((c) => normalizar(c.codigo ?? "") === k || normalizar(c.nombre).replace(/\s+/g, " ") === k)
}

const textoCentro = (c) => (c === null ? "Sin centro de costo" : c.codigo ? `${c.codigo} · ${c.nombre}` : c.nombre)

/**
 * filas: [{ rut, dv, centro, desde }]; relacionesPorRut: «rut-dv» → { id, nombre, fecha_termino };
 * centros: los activos de la empresa; permitidos: Set de ids si el usuario está limitado a ciertos centros (o null);
 * cerradoDesde(fecha) → «MM-AAAA» del periodo cerrado que lo impide, o null.
 */
function revisarAsignaciones({ filas, relacionesPorRut, centros, permitidos = null, cerradoDesde }) {
    const errores = []
    const cambios = []
    if (filas.length > MAXIMO_FILAS) return { errores: [{ fila: 0, rut: "", motivos: [`Máximo ${MAXIMO_FILAS} filas`] }], cambios }
    const vistos = new Map()
    filas.forEach((fila, i) => {
        const numero = i + 2
        const motivos = []
        const rut = limpiarRut(texto(fila.rut))
        const dv = texto(fila.dv).toUpperCase()
        const relacion = relacionesPorRut.get(`${rut}-${dv}`)
        if (!relacion) motivos.push(`RUT ${texto(fila.rut)}-${texto(fila.dv)}: no hay un trabajador vigente con ese RUT en la empresa (revisa el DV)`)
        const centro = texto(fila.centro) ? buscarCentro(centros, fila.centro) : undefined
        if (!texto(fila.centro)) motivos.push("Falta el centro de costo")
        else if (centro === undefined) motivos.push(`El centro de costo «${texto(fila.centro)}» no existe o está inactivo (revisa la hoja Valores válidos)`)
        else if (permitidos && (centro === null || !permitidos.has(centro.id))) motivos.push("Tu usuario está limitado a ciertos centros de costo: elige uno de los tuyos")
        const desde = leerFechaDesde(fila.desde)
        if (!desde) motivos.push(`La fecha desde «${texto(fila.desde)}» no se entiende (usa dd-mm-aaaa o mm-aaaa)`)
        else {
            const cerrado = cerradoDesde(desde)
            if (cerrado) motivos.push(`El periodo ${cerrado} está cerrado: el cambio debe regir desde un mes posterior`)
            if (relacion?.fecha_termino && desde > relacion.fecha_termino) motivos.push("La relación laboral termina antes de esa fecha")
        }
        if (relacion && desde) {
            const clave = `${relacion.id}|${desde}`
            if (vistos.has(clave)) motivos.push(`Se repite el trabajador y la fecha de la fila ${vistos.get(clave)}`)
            else vistos.set(clave, numero)
        }
        if (motivos.length > 0) errores.push({ fila: numero, rut: `${texto(fila.rut)}-${texto(fila.dv)}`, motivos })
        else cambios.push({ fila: numero, trabajador_id: relacion.id, nombre: relacion.nombre, rut: `${rut}-${dv}`, centro_costo_id: centro === null ? null : centro.id, centro: textoCentro(centro), vigente_desde: desde })
    })
    return { errores, cambios }
}

module.exports = { COLUMNAS_CENTROS, AYUDA_CENTROS, SIN_CENTRO, buscarCentro, textoCentro, revisarAsignaciones }
