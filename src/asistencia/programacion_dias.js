// Paquete CG: días de trabajo y descanso programados de los choferes del art. 25 (funciones puras).
// El art. 25 no tiene horario fijo: las horas de cada día se registran en Turnos de conducción. Esta programación solo
// dice qué días viene y qué días descansa, para verlo en el libro y avisar las diferencias. No cambia el sueldo.
const { esFechaValida } = require("../shared/fechas.js")

const MAXIMO_DIAS_PATRON = 366

function sumarDias(fecha, dias) {
    const d = new Date(`${fecha}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + dias)
    return d.toISOString().slice(0, 10)
}

function diasEntre(desde, hasta) {
    return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86400000)
}

// Patrón que se repite (por ejemplo 6x1 o 5x2) desde una fecha: N días de trabajo y M de descanso.
// empieza: "trabajo" (el día «desde» es el primero de trabajo) o "descanso".
function validarPatron({ desde, hasta, trabaja, descansa, empieza = "trabajo" }) {
    const errores = []
    if (!esFechaValida(desde) || !esFechaValida(hasta)) errores.push("Indica las fechas desde y hasta")
    else if (hasta < desde) errores.push("La fecha hasta no puede ser anterior a la fecha desde")
    else if (diasEntre(desde, hasta) + 1 > MAXIMO_DIAS_PATRON) errores.push(`El patrón se aplica a lo más a ${MAXIMO_DIAS_PATRON} días seguidos`)
    const t = Number(trabaja)
    const d = Number(descansa)
    if (!Number.isInteger(t) || t < 1 || t > 30) errores.push("Los días de trabajo del patrón deben ser de 1 a 30")
    if (!Number.isInteger(d) || d < 1 || d > 30) errores.push("Los días de descanso del patrón deben ser de 1 a 30")
    if (!["trabajo", "descanso"].includes(empieza)) errores.push("Indica si el patrón empieza con trabajo o con descanso")
    return errores
}

function diasDePatron({ desde, hasta, trabaja, descansa, empieza = "trabajo" }) {
    const t = Number(trabaja)
    const d = Number(descansa)
    const ciclo = t + d
    const corrimiento = empieza === "descanso" ? t : 0
    const dias = []
    for (let i = 0; i <= diasEntre(desde, hasta); i++) {
        dias.push({ fecha: sumarDias(desde, i), trabaja: (i + corrimiento) % ciclo < t })
    }
    return dias
}

// Valor de una celda de la planilla: T (trabaja), D (descansa) o vacío (sin programar).
function leerCelda(valor) {
    const texto = String(valor ?? "").trim().toUpperCase()
    if (texto === "") return { trabaja: null }
    // «—» (día sin jornada del art. 25 en la planilla descargada) no cambia nada.
    if (["—", "-", "–"].includes(texto)) return { ignorar: true }
    if (["T", "TRABAJA", "1", "X"].includes(texto)) return { trabaja: true }
    if (["D", "DESCANSA", "DESCANSO", "0", "L", "LIBRE"].includes(texto)) return { trabaja: false }
    return { error: `«${String(valor).trim()}» no es T (trabaja), D (descansa) ni vacío` }
}

const columnaDia = (dia) => `d${String(dia).padStart(2, "0")}`

// Planilla del mes: rut, dv, nombre (se ignora) y una columna por día (d01 … d31) con T, D o vacío.
// relacionesPorRut: «rut-dv» → { id, nombre }. actuales: trabajador_id → Map(fecha → true/false).
// aplica(trabajadorId, fecha): si ese día el trabajador está en una jornada del art. 25.
function revisarPlanilla({ filas, anio, mes, relacionesPorRut, actuales, aplica, maximoFilas = 500 }) {
    const { limpiarRut } = require("../shared/rut.js")
    const texto = (v) => String(v ?? "").trim()
    const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate()
    const mm = String(mes).padStart(2, "0")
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
        else if (vistos.has(relacion.id)) motivos.push(`repite el trabajador de la fila ${vistos.get(relacion.id)}`)
        if (relacion) vistos.set(relacion.id, numero)
        const dias = []
        for (let dia = 1; dia <= ultimo; dia++) {
            const fecha = `${anio}-${mm}-${String(dia).padStart(2, "0")}`
            const celda = leerCelda(fila[columnaDia(dia)])
            if (celda.error) { motivos.push(`día ${dia}: ${celda.error}`); continue }
            if (celda.ignorar) continue
            if (!relacion) continue
            const anterior = actuales.get(relacion.id)?.get(fecha)
            const antes = anterior === undefined ? null : anterior
            if (celda.trabaja === antes) continue
            if (celda.trabaja !== null && !aplica(relacion.id, fecha)) {
                motivos.push(`día ${dia}: ese día no tiene una jornada del art. 25 (o está fuera de su contrato)`)
                continue
            }
            dias.push({ fecha, trabaja: celda.trabaja })
        }
        if (motivos.length) {
            errores.push({ fila: numero, rut: `${texto(fila.rut)}-${texto(fila.dv)}`, motivos })
            return
        }
        if (dias.length === 0) { sinCambio++; return }
        cambios.push({ fila: numero, trabajador_id: relacion.id, nombre: relacion.nombre, rut: `${rut}-${dv}`, dias })
    })
    return { errores, cambios, sinCambio }
}

// Avisos de un día del art. 25 según lo programado y los turnos registrados (no cambian el sueldo).
// Un día de trabajo sin turno solo se avisa cuando ya pasó; una ausencia justificada (vacaciones, permiso, licencia,
// inasistencia ya marcada) no se avisa.
function avisoDelDia({ fecha, programado, turnos, hoy, justificado = false }) {
    if (programado === true && turnos === 0 && fecha < hoy && !justificado) return "Programado para trabajar y sin turno de conducción registrado"
    if (programado === false && turnos > 0) return "Turno de conducción registrado en un día de descanso programado"
    return null
}

module.exports = { MAXIMO_DIAS_PATRON, sumarDias, validarPatron, diasDePatron, leerCelda, columnaDia, revisarPlanilla, avisoDelDia }
