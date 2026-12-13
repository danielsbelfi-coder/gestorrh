// Paquete CI: celdas y totales de la grilla «Asistencia del mes».
const test = require("node:test")
const assert = require("node:assert/strict")
const { celdaDelDia, totalesDe } = require("../src/asistencia/asistencia_mes.service.js")

const dia = (extra) => ({ fecha: "2027-02-01", esperado: { tipo: "laboral" }, marca: null, minutosDescuento: 0, advertencias: [], ...extra })

test("un día de trabajo sin marca queda vacío (trabaja según su jornada)", () => {
    const c = celdaDelDia(dia())
    assert.equal(c.letra, null)
    assert.equal(c.esperado, "laboral")
    assert.equal(c.marca, null)
    assert.equal(c.avisos, undefined)
})

test("cada tipo de marca muestra su letra", () => {
    const pares = { inasistencia: "F", permiso_con_goce: "P", permiso_sin_goce: "S", vacaciones: "V", licencia_medica: "L", atraso: "A" }
    for (const [tipo, letra] of Object.entries(pares)) {
        assert.equal(celdaDelDia(dia({ marca: { id: 1, tipo, estado_aprobacion: "aprobada" } })).letra, letra, tipo)
    }
})

test("la licencia del libro se ve como L aunque no haya marca", () => {
    assert.equal(celdaDelDia(dia({ esperado: { tipo: "licencia" } })).letra, "L")
})

test("una marca normal con descuento se ve como atraso con sus minutos", () => {
    const c = celdaDelDia(dia({ marca: { id: 2, tipo: "normal", estado_aprobacion: "aprobada", hora_entrada: "08:20" }, minutosDescuento: 20 }))
    assert.equal(c.letra, "A")
    assert.equal(c.atraso, 20)
})

test("una marca rechazada no cuenta", () => {
    const c = celdaDelDia(dia({ marca: { id: 3, tipo: "inasistencia", estado_aprobacion: "rechazada" } }))
    assert.equal(c.letra, null)
    assert.equal(c.marca, null)
})

test("la marca de vacaciones avisa que viene de Vacaciones", () => {
    const c = celdaDelDia(dia({ marca: { id: 4, tipo: "vacaciones", estado_aprobacion: "aprobada", vacacion_id: 9 } }))
    assert.equal(c.marca.vacaciones, true)
})

test("la programación del art. 25 y los avisos pasan a la celda", () => {
    const c = celdaDelDia(dia({ esperado: { tipo: "turnos", programado: false }, advertencias: ["Programado de descanso y tiene marca"] }))
    assert.equal(c.programado, false)
    assert.deepEqual(c.avisos, ["Programado de descanso y tiene marca"])
})

test("totales del mes: no cuentan los días fuera de contrato", () => {
    const celdas = [
        celdaDelDia(dia({ marca: { id: 1, tipo: "inasistencia", estado_aprobacion: "pendiente" } })),
        celdaDelDia(dia({ marca: { id: 2, tipo: "inasistencia", estado_aprobacion: "aprobada" } })),
        celdaDelDia(dia({ marca: { id: 3, tipo: "permiso_con_goce", estado_aprobacion: "aprobada" } })),
        celdaDelDia(dia({ marca: { id: 4, tipo: "permiso_sin_goce", estado_aprobacion: "aprobada" } })),
        celdaDelDia(dia({ marca: { id: 5, tipo: "atraso", estado_aprobacion: "aprobada" }, minutosDescuento: 15 })),
        celdaDelDia(dia({ esperado: { tipo: "licencia" }, advertencias: ["x"] })),
        { ...celdaDelDia(dia({ marca: { id: 6, tipo: "inasistencia", estado_aprobacion: "aprobada" } })), esperado: "fuera_contrato" }
    ]
    assert.deepEqual(totalesDe(celdas), { fallas: 2, permisos: 1, sin_goce: 1, vacaciones: 0, licencias: 1, minutos_atraso: 15, pendientes: 1, avisos: 1 })
})

// Paquete CK: el digitador ve la grilla, pero no cierra ni reabre la asistencia del mes.
test("el digitador no tiene las rutas de cierre", () => {
    const { rutaPermitida } = require("../src/shared/rol_asistencia.js")
    assert.equal(rutaPermitida("GET", "/api/asistencia-mes?empresa_id=1&anio=2027&mes=2"), true)
    assert.equal(rutaPermitida("POST", "/api/asistencia-mes/cerrar"), false)
    assert.equal(rutaPermitida("POST", "/api/asistencia-mes/reabrir"), false)
})

// Paquete CM: el feriado (de descanso o trabajado por turno) llega a la celda con su nombre.
test("la celda trae el nombre del feriado", () => {
    assert.equal(celdaDelDia(dia({ esperado: { tipo: "feriado", nombre: "Navidad" } })).feriado, "Navidad")
    assert.equal(celdaDelDia(dia({ esperado: { tipo: "laboral", festivo: true, nombre: "Navidad" } })).feriado, "Navidad")
    assert.equal(celdaDelDia(dia()).feriado, null)
})
