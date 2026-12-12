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

module.exports = { SIN_GOCE, MOTIVOS, fechaCorte, motivoNoPagado, diasAlCorte, montoProporcional, textoDescuentos }
