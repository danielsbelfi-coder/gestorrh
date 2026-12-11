// Paquete BQ: jornadas alternativas pactadas y cambio de jornada por la programación de turnos.
const test = require("node:test")
const assert = require("node:assert/strict")
const { calcularLibro, aplicarProgramacion } = require("../src/asistencia/libro_asistencia.js")
const { normalizarAlternativas, clausulaAlternativas } = require("../src/contratos/jornadas_alternativas.js")
const { textoModificacion } = require("../src/contratos/armar_anexo.js")

// Lunes a sábado 07:00–14:00 (42 h) y 7x7 (ciclo 14) de 12 h con 1 h de colación (38,5 h promedio).
const SEMANA = Array.from({ length: 7 }, (_, i) => i < 6 ? { dia: i + 1, trabaja: true, entrada: "07:00", salida: "14:00", colacion: 0 } : { dia: 7, trabaja: false })
const CICLO = Array.from({ length: 14 }, (_, i) => i < 7 ? { dia: i + 1, trabaja: true, entrada: "08:00", salida: "20:00", colacion: 60 } : { dia: i + 1, trabaja: false })
const RES = { resolucion_numero: "1234", resolucion_fecha: "2026-06-01", resolucion_vigencia_hasta: "2029-05-31" }
const T_SEMANA = { desde: "0000-01-01", dias: SEMANA, tipo: "semanal", ciclo_dias: 7, inicio_ciclo: null, jornada_id: 1, nombre: "Lunes a sábado" }
const T_CICLO = { dias: CICLO, tipo: "excepcional", ciclo_dias: 14, inicio_ciclo: null, jornada_id: 2, nombre: "7x7" }
const laborales = (tramos) => calcularLibro({ anio: 2027, mes: 3, desde: "2027-01-01", tramosJornada: tramos, feriados: [], marcas: [] })
    .dias.filter((d) => d.esperado.tipo === "laboral").map((d) => d.fecha.slice(8)).join(" ")

test("la programación cambia a una jornada alternativa desde su fecha y vuelve a la principal", () => {
    const tramos = aplicarProgramacion([T_SEMANA], [
        { vigente_desde: "2027-03-15", inicio_ciclo: "2027-03-17", tramo: { ...T_CICLO, desde: "2027-03-15" } },
        { vigente_desde: "2027-03-29", inicio_ciclo: null, tramo: { ...T_SEMANA, desde: "2027-03-29" } }
    ])
    assert.deepEqual(tramos.map((t) => [t.desde, t.nombre, t.inicio_ciclo]), [["0000-01-01", "Lunes a sábado", null], ["2027-03-15", "7x7", "2027-03-17"], ["2027-03-29", "Lunes a sábado", null]])
    // 1–13: lunes a sábado (sin domingos 7); 15–16 son días 13 y 14 del ciclo que parte el 17 → descanso; 17–23 trabaja; 24–28 descanso; 29–31 lunes a miércoles.
    assert.equal(laborales(tramos), "01 02 03 04 05 06 08 09 10 11 12 13 17 18 19 20 21 22 23 29 30 31")
})

test("un cambio de jornada no hereda el día 1 anterior; una fase posterior sí aplica", () => {
    const tramos = aplicarProgramacion([{ ...T_CICLO, desde: "0000-01-01" }], [
        { vigente_desde: "2027-03-01", inicio_ciclo: "2027-03-01" },
        { vigente_desde: "2027-03-10", inicio_ciclo: null, tramo: { ...T_CICLO, jornada_id: 3, nombre: "7x7 B", desde: "2027-03-10" } },
        { vigente_desde: "2027-03-20", inicio_ciclo: "2027-03-20" }
    ])
    assert.deepEqual(tramos.map((t) => [t.desde, t.nombre, t.inicio_ciclo]), [["0000-01-01", "7x7", null], ["2027-03-01", "7x7", "2027-03-01"], ["2027-03-10", "7x7 B", null], ["2027-03-20", "7x7 B", "2027-03-20"]])
})

test("un anexo de jornada posterior al cambio programado vuelve a mandar", () => {
    const tramos = aplicarProgramacion([T_SEMANA, { ...T_SEMANA, desde: "2027-03-20", jornada_id: 4, nombre: "Nueva principal" }], [
        { vigente_desde: "2027-03-10", inicio_ciclo: "2027-03-10", tramo: { ...T_CICLO, desde: "2027-03-10" } }
    ])
    assert.deepEqual(tramos.map((t) => [t.desde, t.nombre]), [["0000-01-01", "Lunes a sábado"], ["2027-03-10", "7x7"], ["2027-03-20", "Nueva principal"]])
})

test("normalizar y cláusula del contrato con las alternativas", () => {
    assert.deepEqual(normalizarAlternativas(["3", 3, 5]), [3, 5])
    assert.deepEqual(normalizarAlternativas(null), [])
    assert.throws(() => normalizarAlternativas("3"), /lista/)
    assert.throws(() => normalizarAlternativas([0]), /no válida/)
    const texto = clausulaAlternativas([{ ...T_SEMANA }, { ...T_CICLO, ...RES }])
    assert.equal(texto, [
        "Turno «Lunes a sábado»:", "• Lunes a sábado: 7:00 a 14:00 horas",
        "Turno «7x7» (sistema excepcional, art. 38 del Código del Trabajo), ciclo de 14 días:", "• Días 1 a 7: 8:00 a 20:00 horas", "• Días 8 a 14: descanso", "• Colación: 60 minutos diarios, no imputable a la jornada.",
        "El turno que rige y su día 1 se informan por escrito en la programación de turnos."
    ].join("\n"))
    // Contrato con principal y alternativa: una sola cláusula breve.
    const { clausulaTurnos } = require("../src/contratos/jornada_legal.js")
    const contrato = clausulaTurnos([{ ...T_SEMANA }, { ...T_CICLO, ...RES }], 42)
    assert.match(contrato, /^La jornada ordinaria será de 42 horas semanales en promedio, en los siguientes turnos pactados:\nTurno «Lunes a sábado», principal:\n• Lunes a sábado: 7:00 a 14:00 horas\nTurno «7x7» \(sistema excepcional, art. 38 del Código del Trabajo; ciclo de 14 días\):\n/)
    assert.match(contrato, /\nEl turno que rige y su día 1 se informan por escrito en la programación de turnos\.$/)
    assert.doesNotMatch(contrato, /anticipación|1234|2029/)
    assert.equal(clausulaAlternativas([], 42, 7), null)
})

test("texto del anexo que agrega una jornada alternativa", () => {
    const texto = textoModificacion({ campo_modificado: "jornada_alternativa", fecha_vigencia: "2027-03-01", valor_nuevo: "2" }, { ...T_CICLO, ...RES, horas_semanales: 42 }, { dias_aviso_turnos: 10 })
    assert.match(texto, /^Las partes acuerdan que, a contar del 1 de marzo de 2027, además de la jornada vigente y con la misma duración semanal, el TRABAJADOR podrá desempeñarse en el siguiente turno:\nTurno «7x7» \(sistema excepcional/)
    assert.match(texto, /\nEl turno que rige y su día 1 se informan por escrito en la programación de turnos\.$/)
    assert.doesNotMatch(texto, /anticipación|1234/)
})
