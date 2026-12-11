// Paquete BR: descansos del ciclo no gozados al término (sistema excepcional).
const test = require("node:test")
const assert = require("node:assert/strict")
const { descansosPendientes, diaTrabajado } = require("../src/asistencia/descansos_ciclo.js")

const ciclo = (trabajo, descanso) => Array.from({ length: trabajo + descanso }, (_, i) => i < trabajo ? { dia: i + 1, trabaja: true, entrada: "08:00", salida: "20:00", colacion: 60 } : { dia: i + 1, trabaja: false })
const jornada = (trabajo, descanso, inicio = "2027-03-01") => ({ tipo: "excepcional", dias: ciclo(trabajo, descanso), ciclo_dias: trabajo + descanso, inicio_ciclo: inicio, desde: "0000-01-01" })
// Filas del libro: laborales según la plantilla; ausencias opcionales.
function filas(j, desde, hasta, marcas = {}) {
    const lista = []
    for (let d = new Date(`${desde}T00:00:00Z`); d.toISOString().slice(0, 10) <= hasta; d.setUTCDate(d.getUTCDate() + 1)) {
        const fecha = d.toISOString().slice(0, 10)
        const n = ((Math.round((d - new Date(`${j.inicio_ciclo}T00:00:00Z`)) / 86400000) % j.ciclo_dias) + j.ciclo_dias) % j.ciclo_dias
        lista.push({ fecha, esperado: { tipo: j.dias[n].trabaja ? "laboral" : "libre" }, marca: marcas[fecha] ? { tipo: marcas[fecha], estado_aprobacion: "aprobada" } : null })
    }
    return lista
}

test("7x7: término el día 5 del ciclo → 5 descansos", () => {
    const j = jornada(7, 7)
    const r = descansosPendientes({ jornada: j, termino: "2027-03-05", desde: "2026-01-01", filas: filas(j, "2027-03-01", "2027-03-05") })
    assert.deepEqual([r.diaDelCiclo, r.trabajados, r.factor, r.ganados, r.gozados, r.pendientes], [5, 5, 1, 5, 0, 5])
})

test("14x7 (2:1): término el día 5 → 2,5; el día 14 → 7; ya en descanso el día 17 → 4", () => {
    const j = jornada(14, 7)
    const f = filas(j, "2027-03-01", "2027-03-21")
    assert.equal(descansosPendientes({ jornada: j, termino: "2027-03-05", desde: "2026-01-01", filas: f }).pendientes, 2.5)
    assert.equal(descansosPendientes({ jornada: j, termino: "2027-03-14", desde: "2026-01-01", filas: f }).pendientes, 7)
    const r = descansosPendientes({ jornada: j, termino: "2027-03-17", desde: "2026-01-01", filas: f })
    assert.deepEqual([r.trabajados, r.ganados, r.gozados, r.pendientes], [14, 7, 3, 4])
    // Último día de descanso: nada pendiente.
    assert.equal(descansosPendientes({ jornada: j, termino: "2027-03-21", desde: "2026-01-01", filas: f }).pendientes, 0)
})

test("4x3: 0,75 por día; ausencias y licencias no generan descanso; permiso con goce sí", () => {
    const j = jornada(4, 3)
    const f = filas(j, "2027-03-01", "2027-03-04", { "2027-03-02": "inasistencia", "2027-03-03": "permiso_con_goce" })
    const r = descansosPendientes({ jornada: j, termino: "2027-03-04", desde: "2026-01-01", filas: f })
    assert.deepEqual([r.trabajados, r.factor, r.pendientes], [3, 0.75, 2.25])
    assert.equal(diaTrabajado({ esperado: { tipo: "laboral" }, marca: { tipo: "licencia_medica", estado_aprobacion: "aprobada" } }), false)
    assert.equal(diaTrabajado({ esperado: { tipo: "laboral" }, marca: { tipo: "inasistencia", estado_aprobacion: "pendiente" } }), true)
    assert.equal(diaTrabajado({ esperado: { tipo: "licencia" }, marca: null }), false)
})

test("ciclo que viene del mes anterior y contrato que empezó a mitad de ciclo", () => {
    const j = jornada(7, 7, "2027-02-24")
    const f = filas(j, "2027-02-24", "2027-03-02")
    // Término el 02-03 = día 7: trabajó del 24-02 al 02-03.
    assert.equal(descansosPendientes({ jornada: j, termino: "2027-03-02", desde: "2026-01-01", filas: f }).pendientes, 7)
    // Contrato desde el 27-02: solo 4 días.
    const r = descansosPendientes({ jornada: j, termino: "2027-03-02", desde: "2027-02-27", filas: f })
    assert.deepEqual([r.desde, r.trabajados, r.pendientes], ["2027-02-27", 4, 4])
})

test("no aplica: otra jornada, sin día 1 o sin descansos", () => {
    assert.equal(descansosPendientes({ jornada: { ...jornada(7, 7), tipo: "bisemanal" }, termino: "2027-03-05", desde: "2026-01-01", filas: [] }), null)
    assert.equal(descansosPendientes({ jornada: { ...jornada(7, 7), inicio_ciclo: null }, termino: "2027-03-05", desde: "2026-01-01", filas: [] }), null)
    assert.equal(descansosPendientes({ jornada: jornada(7, 0), termino: "2027-03-05", desde: "2026-01-01", filas: [] }), null)
})
