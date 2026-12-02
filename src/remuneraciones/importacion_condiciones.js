// Paquete BC: carga masiva de sueldos pactados y de variables permanentes (funciones puras). Ver «Paquete BC» en el SPEC.
// Mismo estilo que la carga masiva de previsión (paquete AH): plantilla .xlsx con listas desplegables, se sube la hoja
// como CSV con estos títulos; se revisa todo y, si una sola fila tiene errores, no se carga nada.

const { limpiarRut } = require("../shared/rut.js")
const { normalizar, leerSiNo, MAXIMO_FILAS } = require("../trabajadores/importacion_personas.js")
const { leerMes } = require("../trabajadores/importacion_previsiones.js")
const { validarPactado } = require("./sueldo_pactado.js")
const { validarRecurrente } = require("./recurrentes.js")
const { leerMonto } = require("./importacion_variables.js")

const texto = (v) => String(v ?? "").trim()

const COLUMNAS_PACTADOS = ["rut", "dv", "tipo", "monto", "concepto", "desde"]
const AYUDA_PACTADOS = [
    ["rut", "sí", "RUT del trabajador (con relación vigente en la empresa), sin dígito verificador."],
    ["dv", "sí", "Dígito verificador del RUT (0-9 o K)."],
    ["tipo", "sí", "liquido, imponible o sin pactado (termina el pactado desde esa fecha)."],
    ["monto", "sí, salvo sin pactado", "Monto mensual en pesos enteros (900000 o 900.000)."],
    ["concepto", "sí, salvo sin pactado", "El concepto que completa el pactado, por nombre o código (hoja Valores válidos). Para un imponible, debe ser imponible."],
    ["desde", "sí", "Desde cuándo rige: dd-mm-aaaa o mm-aaaa (se toma el día 1). No puede ser de un mes cerrado."]
]

const COLUMNAS_PERMANENTES = ["rut", "dv", "concepto", "tipo", "monto", "cuotas", "proporcional", "desde", "hasta", "glosa"]
const AYUDA_PERMANENTES = [
    ["rut", "sí", "RUT del trabajador (con relación vigente en la empresa), sin dígito verificador."],
    ["dv", "sí", "Dígito verificador del RUT (0-9 o K)."],
    ["concepto", "sí", "Haber o descuento que se ingresa a mano, por nombre o código (hoja Valores válidos). Un préstamo en cuotas va con un descuento."],
    ["tipo", "no", "permanente (vacío = permanente) o cuotas (préstamo de la empresa)."],
    ["monto", "sí", "Permanente: monto mensual. Cuotas: monto total del préstamo. Pesos enteros."],
    ["cuotas", "si es cuotas", "Número de cuotas (1 a 120)."],
    ["proporcional", "no", "Solo permanente: sí para ajustarla a los días pagados del mes (como la colación). Vacío = no."],
    ["desde", "sí", "Mes desde el que rige: mm-aaaa o aaaa-mm. Debe ser un mes abierto o futuro."],
    ["hasta", "no", "Solo permanente: último mes (mm-aaaa). Vacío = hasta el término de la relación."],
    ["glosa", "no", "Texto que acompaña a la variable (máximo 255)."]
]

const TIPOS_PACTADO = new Map([["liquido", "liquido"], ["liquido pactado", "liquido"], ["imponible", "imponible"], ["imponible pactado", "imponible"], ["sin pactado", "sin_pactado"], ["sin_pactado", "sin_pactado"], ["ninguno", "sin_pactado"]])

// dd-mm-aaaa, aaaa-mm-dd, mm-aaaa o aaaa-mm (día 1). null si no se entiende.
function leerFechaDesde(valor) {
    const t = texto(valor)
    let m
    if ((m = t.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/))) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`
    if ((m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/))) return t
    const mes = leerMes(t)
    return mes && mes !== "siempre" ? `${mes}-01` : null
}

// Concepto por código o nombre (sin mayúsculas, tildes ni espacios extra).
function buscarConcepto(conceptos, valor) {
    const k = normalizar(valor).replace(/\s+/g, " ")
    if (!k) return null
    return conceptos.find((c) => normalizar(c.codigo) === k || normalizar(c.nombre).replace(/\s+/g, " ") === k) ?? null
}

function leerRutFila(fila) {
    const rut = limpiarRut(texto(fila.rut))
    const dv = texto(fila.dv).toUpperCase()
    return { rut, dv }
}

// filas: objetos con las columnas; relacionesPorRut: rut → { id, nombre, empresa_id, fecha_termino } (la vigente);
// conceptos: los que pueden completar un pactado; cerradoDesde(fecha) → texto del periodo cerrado o null.
function revisarPactados({ filas, relacionesPorRut, conceptos, cerradoDesde }) {
    const errores = []
    const cambios = []
    if (filas.length > MAXIMO_FILAS) return { errores: [{ fila: 0, rut: "", motivos: [`Máximo ${MAXIMO_FILAS} filas`] }], cambios }
    const vistos = new Map()
    filas.forEach((fila, i) => {
        const numero = i + 2
        const motivos = []
        const { rut, dv } = leerRutFila(fila)
        const relacion = relacionesPorRut.get(`${rut}-${dv}`)
        if (!relacion) motivos.push(`RUT ${texto(fila.rut)}-${texto(fila.dv)}: no hay un trabajador vigente con ese RUT en la empresa (revisa el DV)`)
        const tipo = TIPOS_PACTADO.get(normalizar(fila.tipo).replace(/_/g, " ")) ?? TIPOS_PACTADO.get(normalizar(fila.tipo))
        if (!tipo) motivos.push(`tipo «${texto(fila.tipo)}»: debe ser liquido, imponible o sin pactado`)
        const desde = leerFechaDesde(fila.desde)
        if (!desde) motivos.push(`desde «${texto(fila.desde)}» no válido`)
        else {
            const cerrado = cerradoDesde(desde)
            if (cerrado) motivos.push(`el periodo ${cerrado} está cerrado: debe regir desde un mes posterior`)
            if (relacion?.fecha_termino && desde > relacion.fecha_termino) motivos.push("la relación laboral termina antes de esa fecha")
        }
        let monto = null
        let concepto = null
        if (tipo && tipo !== "sin_pactado") {
            const lectura = leerMonto(fila.monto)
            if (lectura.error) motivos.push(lectura.error)
            monto = lectura.monto
            concepto = buscarConcepto(conceptos, fila.concepto)
            if (!concepto && texto(fila.concepto)) motivos.push(`concepto «${texto(fila.concepto)}» no existe o no puede completar un pactado`)
            motivos.push(...validarPactado({ tipo, monto, concepto }).filter((m) => !(m.startsWith("Elige") && texto(fila.concepto))))
        }
        if (relacion && desde) {
            const clave = `${relacion.id}|${desde}`
            if (vistos.has(clave)) motivos.push(`repite el trabajador y la fecha de la fila ${vistos.get(clave)}`)
            vistos.set(clave, numero)
        }
        if (motivos.length > 0) {
            errores.push({ fila: numero, rut: `${texto(fila.rut)}-${texto(fila.dv)}`, motivos })
            return
        }
        cambios.push({ fila: numero, trabajador_id: relacion.id, nombre: relacion.nombre, rut: `${rut}-${dv}`, tipo, monto, concepto_id: concepto?.id ?? null, concepto: concepto?.nombre ?? null, vigente_desde: desde })
    })
    return { errores, cambios }
}

// conceptos: los que se pueden dejar permanentes ({ id, codigo, nombre, tipo }); mesCerrado(desdeMes) → texto o null.
function revisarPermanentes({ filas, relacionesPorRut, conceptos, mesCerrado }) {
    const errores = []
    const cambios = []
    if (filas.length > MAXIMO_FILAS) return { errores: [{ fila: 0, rut: "", motivos: [`Máximo ${MAXIMO_FILAS} filas`] }], cambios }
    filas.forEach((fila, i) => {
        const numero = i + 2
        const motivos = []
        const { rut, dv } = leerRutFila(fila)
        const relacion = relacionesPorRut.get(`${rut}-${dv}`)
        if (!relacion) motivos.push(`RUT ${texto(fila.rut)}-${texto(fila.dv)}: no hay un trabajador vigente con ese RUT en la empresa (revisa el DV)`)
        const concepto = buscarConcepto(conceptos, fila.concepto)
        if (!concepto) motivos.push(`concepto «${texto(fila.concepto)}» no existe o no se puede dejar permanente`)
        const tipoTexto = normalizar(fila.tipo)
        const tipo = tipoTexto === "" || tipoTexto === "permanente" ? "permanente" : tipoTexto === "cuotas" || tipoTexto === "prestamo" ? "cuotas" : null
        if (!tipo) motivos.push(`tipo «${texto(fila.tipo)}»: debe ser permanente o cuotas`)
        if (tipo === "cuotas" && concepto && concepto.tipo !== "descuento") motivos.push("un préstamo en cuotas va con un concepto de descuento")
        const lectura = leerMonto(fila.monto)
        if (lectura.error) motivos.push(lectura.error)
        const proporcional = leerSiNo(fila.proporcional)
        if (proporcional === null) motivos.push(`proporcional «${texto(fila.proporcional)}»: sí o no`)
        const desdeMes = leerMes(fila.desde)
        const hastaMes = texto(fila.hasta) ? leerMes(fila.hasta) : null
        if (texto(fila.hasta) && (!hastaMes || hastaMes === "siempre")) motivos.push(`hasta «${texto(fila.hasta)}» no válido`)
        const entrada = {
            tipo: tipo ?? "permanente",
            monto: lectura.monto ?? 0,
            cuotas: texto(fila.cuotas) ? Number(texto(fila.cuotas)) : null,
            proporcional: proporcional === true,
            desde_mes: desdeMes && desdeMes !== "siempre" ? desdeMes : null,
            hasta_mes: hastaMes && hastaMes !== "siempre" ? hastaMes : null,
            glosa: texto(fila.glosa)
        }
        const { errores: erroresRecurrente, datos } = validarRecurrente(entrada)
        motivos.push(...erroresRecurrente)
        if (datos.desde_mes) {
            const cerrado = mesCerrado(datos.desde_mes)
            if (cerrado) motivos.push(`el mes ${cerrado} ya está cerrado: debe empezar en un mes abierto o futuro`)
            if (relacion?.fecha_termino && datos.desde_mes > relacion.fecha_termino) motivos.push("la relación laboral termina antes de ese mes")
        }
        if (motivos.length > 0) {
            errores.push({ fila: numero, rut: `${texto(fila.rut)}-${texto(fila.dv)}`, motivos: [...new Set(motivos)] })
            return
        }
        cambios.push({ fila: numero, trabajador_id: relacion.id, nombre: relacion.nombre, rut: `${rut}-${dv}`, concepto_id: concepto.id, concepto: concepto.nombre, ...datos })
    })
    return { errores, cambios }
}

module.exports = { COLUMNAS_PACTADOS, AYUDA_PACTADOS, COLUMNAS_PERMANENTES, AYUDA_PERMANENTES, leerFechaDesde, buscarConcepto, revisarPactados, revisarPermanentes }
