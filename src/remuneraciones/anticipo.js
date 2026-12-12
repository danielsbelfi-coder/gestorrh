// Paquete BV: cálculo del anticipo de remuneración. Se cuentan los días del mes hasta el corte de la empresa y se
// descuentan los que no se pagan: inasistencias, permisos sin goce, licencias médicas y días fuera del contrato (antes
// del ingreso o después del término). Anticipo = monto mensual ÷ días hasta el corte × días trabajados (redondeado).
const SIN_GOCE = ["inasistencia", "permiso_sin_goce", "licencia_medica"]
const MOTIVOS = { fuera_contrato: "fuera del contrato", licencia: "licencia médica", inasistencia: "inasistencia", permiso_sin_goce: "permiso sin goce" }

const ultimoDiaDelMes = (anio, mes) => new Date(Date.UTC(anio, mes, 0)).getUTCDate()

function fechaCorte(anio, mes, diaCorte) {
    const dia = Math.min(Number(diaCorte), ultimoDiaDelMes(anio, mes))
    return { dia, fecha: `${anio}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}` }
}

// Motivo por el que un día del libro no se paga, o null si se paga.
function motivoNoPagado(fila) {
    const tipo = fila?.esperado?.tipo
    if (!fila || tipo === "fuera_contrato") return "fuera_contrato"
    if (tipo === "licencia") return "licencia"
    const marca = fila.marca
    if (marca && marca.estado_aprobacion === "aprobada" && SIN_GOCE.includes(marca.tipo)) return marca.tipo === "licencia_medica" ? "licencia" : marca.tipo
    return null
}

// filas: días del libro del mes. Devuelve los días hasta el corte y el detalle de los descontados.
function diasAlCorte({ filas, anio, mes, diaCorte }) {
    const corte = fechaCorte(anio, mes, diaCorte)
    const porFecha = new Map((filas ?? []).map((f) => [f.fecha, f]))
    const detalle = {}
    for (let d = 1; d <= corte.dia; d++) {
        const fecha = `${anio}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`
        const motivo = motivoNoPagado(porFecha.get(fecha))
        if (motivo) detalle[motivo] = (detalle[motivo] ?? 0) + 1
    }
    const descontados = Object.values(detalle).reduce((a, b) => a + b, 0)
    return { fechaCorte: corte.fecha, diasCorte: corte.dia, diasDescontados: descontados, diasTrabajados: corte.dia - descontados, detalle }
}

const montoProporcional = (montoMensual, diasTrabajados, diasCorte) =>
    !montoMensual || diasCorte <= 0 ? 0 : Math.round((Number(montoMensual) * diasTrabajados) / diasCorte)

const textoDescuentos = (detalle) => Object.entries(detalle ?? {}).map(([motivo, dias]) => `${dias} ${MOTIVOS[motivo] ?? motivo}`).join(", ")

// Paquete BW: carga masiva de montos mensuales. Columnas rut, dv, monto_mensual (nombre opcional, se ignora). Vacío o 0
// quita el fijo. relacionesPorRut: «rut-dv» → { id, nombre, anticipo_mensual }. Si una fila tiene errores no se carga
// nada; las filas sin cambio se informan aparte.
const COLUMNAS_MONTOS = ["rut", "dv", "nombre", "monto_mensual"]
function revisarMontosAnticipo({ filas, relacionesPorRut, maximoFilas = 500 }) {
    const { limpiarRut } = require("../shared/rut.js")
    const { leerMonto } = require("./importacion_variables.js")
    const texto = (v) => String(v ?? "").trim()
    const errores = []
    const cambios = []
    let sinCambio = 0
    if (filas.length > maximoFilas) return { errores: [{ fila: 0, rut: "", motivos: [`Máximo ${maximoFilas} filas`] }], cambios, sinCambio }
    const vistos = new Map()
    filas.forEach((fila, i) => {
        const numero = i + 2
        const motivos = []
        const rut = limpiarRut(texto(fila.rut))
        const dv = texto(fila.dv).toUpperCase()
        const relacion = relacionesPorRut.get(`${rut}-${dv}`)
        if (!relacion) motivos.push(`RUT ${texto(fila.rut)}-${texto(fila.dv)}: no hay un trabajador vigente con ese RUT en la empresa (revisa el DV)`)
        const lectura = leerMonto(fila.monto_mensual)
        if (lectura.error) motivos.push(lectura.error)
        else if (lectura.monto !== null && (!Number.isInteger(lectura.monto) || lectura.monto > 100000000)) motivos.push(`monto «${texto(fila.monto_mensual)}»: debe ser en pesos enteros`)
        if (relacion) {
            if (vistos.has(relacion.id)) motivos.push(`repite el trabajador de la fila ${vistos.get(relacion.id)}`)
            vistos.set(relacion.id, numero)
        }
        if (motivos.length) {
            errores.push({ fila: numero, rut: `${texto(fila.rut)}-${texto(fila.dv)}`, motivos })
            return
        }
        const nuevo = lectura.monto || null
        const anterior = relacion.anticipo_mensual ?? null
        if (nuevo === anterior) {
            sinCambio++
            return
        }
        cambios.push({ fila: numero, trabajador_id: relacion.id, nombre: relacion.nombre, rut: `${rut}-${dv}`, anterior, nuevo })
    })
    return { errores, cambios, sinCambio }
}

module.exports = { SIN_GOCE, MOTIVOS, COLUMNAS_MONTOS, fechaCorte, motivoNoPagado, diasAlCorte, montoProporcional, textoDescuentos, revisarMontosAnticipo }
