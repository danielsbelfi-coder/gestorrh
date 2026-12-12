// Cambio de jornada en un solo anexo: horas y días que acompañan al anexo de jornada.
const test = require("node:test")
const assert = require("node:assert/strict")
const { acompanantesDeJornada } = require("../src/contratos/contrato_anexo.service.js")

test("de lunes a sábado (40 h, 6 días) a un 7x7 (38,5 h, 3,5 días): cambian horas y días", () => {
    assert.deepEqual(acompanantesDeJornada({ horas_semanales: "38.50", dias_trabajados: "3.50" }, { horas_semanales: "40.00", dias_trabajados: "6" }), [
        { campo_modificado: "horas_semanales", valor_nuevo: "38.5" },
        { campo_modificado: "dias_trabajados", valor_nuevo: "3.5" }
    ])
})

test("mismas horas y días: solo cambia el horario", () => {
    assert.deepEqual(acompanantesDeJornada({ horas_semanales: 40, dias_trabajados: 5 }, { horas_semanales: "40.00", dias_trabajados: "5" }), [])
})

test("solo cambian los días", () => {
    assert.deepEqual(acompanantesDeJornada({ horas_semanales: 40, dias_trabajados: 5 }, { horas_semanales: "40", dias_trabajados: "6" }), [{ campo_modificado: "dias_trabajados", valor_nuevo: "5" }])
})
