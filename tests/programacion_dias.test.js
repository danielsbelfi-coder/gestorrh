// Paquete CG: días de trabajo y descanso de los choferes del art. 25.
const test = require("node:test")
const assert = require("node:assert/strict")
const P = require("../src/asistencia/programacion_dias.js")

test("patrón 6x1 desde el 1 de enero, empezando con trabajo", () => {
    const dias = P.diasDePatron({ desde: "2027-01-01", hasta: "2027-01-15", trabaja: 6, descansa: 1 })
    assert.equal(dias.length, 15)
    assert.deepEqual(dias.filter((d) => !d.trabaja).map((d) => d.fecha), ["2027-01-07", "2027-01-14"])
})

test("patrón 5x2 que empieza con descanso", () => {
    const dias = P.diasDePatron({ desde: "2027-01-01", hasta: "2027-01-08", trabaja: 5, descansa: 2, empieza: "descanso" })
    assert.deepEqual(dias.map((d) => (d.trabaja ? "T" : "D")).join(""), "DDTTTTTD")
})

test("validación del patrón", () => {
    assert.deepEqual(P.validarPatron({ desde: "2027-01-01", hasta: "2027-01-31", trabaja: 6, descansa: 1 }), [])
    assert.equal(P.validarPatron({ desde: "2027-02-01", hasta: "2027-01-01", trabaja: 6, descansa: 1 }).length, 1)
    assert.equal(P.validarPatron({ desde: "2027-01-01", hasta: "2028-06-01", trabaja: 6, descansa: 1 }).length, 1)
    assert.equal(P.validarPatron({ desde: "2027-01-01", hasta: "2027-01-31", trabaja: 0, descansa: 31, empieza: "x" }).length, 3)
})

test("celdas de la planilla", () => {
    assert.deepEqual(P.leerCelda("t"), { trabaja: true })
    assert.deepEqual(P.leerCelda(" D "), { trabaja: false })
    assert.deepEqual(P.leerCelda(""), { trabaja: null })
    assert.match(P.leerCelda("Z").error, /no es T/)
    assert.deepEqual(P.leerCelda("—"), { ignorar: true })
})

test("planilla: cambios, sin cambio, errores y días fuera del art. 25", () => {
    const relacionesPorRut = new Map([["11111111-1", { id: 1, nombre: "Ana" }], ["22222222-2", { id: 2, nombre: "Beto" }]])
    const actuales = new Map([[1, new Map([["2027-02-01", true]])], [2, new Map([["2027-02-01", true]])]])
    const aplica = (id, fecha) => !(id === 2 && fecha === "2027-02-03")
    const filas = [
        { rut: "11.111.111", dv: "1", d01: "T", d02: "D" },
        { rut: "22222222", dv: "2", d01: "T", d03: "T" },
        { rut: "33333333", dv: "3", d01: "T" },
        { rut: "11111111", dv: "1", d01: "Q" }
    ]
    const r = P.revisarPlanilla({ filas, anio: 2027, mes: 2, relacionesPorRut, actuales, aplica })
    assert.deepEqual(r.cambios, [{ fila: 2, trabajador_id: 1, nombre: "Ana", rut: "11111111-1", dias: [{ fecha: "2027-02-02", trabaja: false }] }])
    assert.equal(r.errores.length, 3)
    assert.match(r.errores[0].motivos[0], /día 3: ese día no tiene una jornada del art. 25/)
    assert.match(r.errores[1].motivos[0], /no hay un trabajador vigente/)
    assert.ok(r.errores[2].motivos.some((m) => /repite/.test(m)) && r.errores[2].motivos.some((m) => /día 1: «Q»/.test(m)))
    // la columna vacía borra lo programado
    const b = P.revisarPlanilla({ filas: [{ rut: "11111111", dv: "1" }], anio: 2027, mes: 2, relacionesPorRut, actuales, aplica })
    assert.deepEqual(b.cambios[0].dias, [{ fecha: "2027-02-01", trabaja: null }])
})

test("avisos del día", () => {
    assert.match(P.avisoDelDia({ fecha: "2027-01-05", programado: true, turnos: 0, hoy: "2027-01-10" }), /sin turno/)
    assert.equal(P.avisoDelDia({ fecha: "2027-01-15", programado: true, turnos: 0, hoy: "2027-01-10" }), null)
    assert.equal(P.avisoDelDia({ fecha: "2027-01-05", programado: true, turnos: 0, hoy: "2027-01-10", justificado: true }), null)
    assert.match(P.avisoDelDia({ fecha: "2027-01-05", programado: false, turnos: 2, hoy: "2027-01-10" }), /día de descanso/)
    assert.equal(P.avisoDelDia({ fecha: "2027-01-05", programado: null, turnos: 0, hoy: "2027-01-10" }), null)
})
