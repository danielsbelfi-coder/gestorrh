// Paquete BR: línea de la última liquidación con los descansos del ciclo no gozados al término (ver descansos_ciclo.js).
const { ConceptoRemuneracion } = require("../shared/associations.js")
const { ConflictError } = require("../shared/errors.js")
const { descansosPendientes } = require("./descansos_ciclo.js")
const { jornadaEn } = require("./libro_asistencia.js")

const fecha = (f) => String(f).slice(0, 10).split("-").reverse().join("-")
const formato = (n) => String(n).replace(".", ",")

async function variableDescansosCicloAlTermino(trabajador, contrato, periodo, valorDia, transaction) {
    const sinNada = { variable: null, avisos: [], detalle: null }
    const termino = trabajador.fecha_termino ? String(trabajador.fecha_termino).slice(0, 10) : null
    const clave = `${periodo.anio}-${String(periodo.mes).padStart(2, "0")}`
    if (termino === null || termino.slice(0, 7) !== clave || !contrato) return sinNada
    const { tramosDeJornada, libroDelTrabajador } = require("./libro_asistencia.service.js")
    const jornada = jornadaEn(await tramosDeJornada(contrato, transaction), termino)
    if (jornada?.tipo !== "excepcional") return sinNada
    if (!jornada.inicio_ciclo) {
        return { ...sinNada, avisos: ["Término con jornada del sistema excepcional sin día 1 del ciclo: no se pueden calcular los descansos no gozados; registra su programación de turnos"] }
    }
    // Días del libro desde el inicio del ciclo en curso (puede venir del mes o los meses anteriores; el ciclo es de hasta 56 días).
    const previo = descansosPendientes({ jornada, termino, desde: contrato.fecha_inicio, filas: [] })
    if (previo === null) return sinNada
    const filas = []
    let [anio, mes] = previo.desde.slice(0, 7).split("-").map(Number)
    while (`${anio}-${String(mes).padStart(2, "0")}` <= clave) {
        const libro = await libroDelTrabajador(trabajador, anio, mes, transaction, { conSemanas: false })
        filas.push(...libro.dias)
        mes++
        if (mes > 12) { mes = 1; anio++ }
    }
    const calculo = descansosPendientes({ jornada, termino, desde: contrato.fecha_inicio, filas })
    if (calculo.pendientes <= 0) return { ...sinNada, detalle: { ...calculo, valorDia: Math.round(valorDia * 100) / 100, monto: 0 } }
    const concepto = await ConceptoRemuneracion.findOne({ where: { empresa_id: null, codigo: "DESCANSOS_CICLO" }, transaction })
    if (concepto === null) throw new ConflictError("Falta el concepto común DESCANSOS_CICLO")
    const monto = Math.round(calculo.pendientes * valorDia)
    return {
        variable: { concepto, cantidad: null, monto, fuente: "asistencia", mes_origen: null },
        avisos: [`Término a mitad del ciclo («${jornada.nombre}», día ${calculo.diaDelCiclo} de ${calculo.ciclo}, desde el ${fecha(calculo.desde)}): ${calculo.trabajados} día(s) trabajado(s) × ${formato(calculo.factor)} = ${formato(calculo.ganados)} día(s) de descanso ganados, ${calculo.gozados} ya gozado(s); se pagan ${formato(calculo.pendientes)} a un día de sueldo ($${Math.round(valorDia).toLocaleString("es-CL")})`],
        detalle: { ...calculo, jornada: jornada.nombre, valorDia: Math.round(valorDia * 100) / 100, monto }
    }
}

module.exports = { variableDescansosCicloAlTermino }
