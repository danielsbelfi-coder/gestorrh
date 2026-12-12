// Paquete CF: plantillas de jornada, cargos existentes y emisión o anulación de cartas de amonestación solo para jefatura.
const test = require("node:test")
const assert = require("node:assert/strict")
const { PERMISOS } = require("../src/shared/permisos.js")

test("RRHH y el digitador no gestionan jornadas ni cargos ni emiten cartas", () => {
    for (const permiso of ["GESTIONAR_JORNADAS", "GESTIONAR_CARGOS", "EMITIR_CARTAS"]) {
        assert.deepEqual(PERMISOS[permiso], ["ADMIN", "JEFE_RRHH"], permiso)
    }
})

test("RRHH sigue gestionando fichas (crear cargos, borradores de cartas, entrega)", () => {
    assert.ok(PERMISOS.GESTIONAR_FICHAS.includes("RRHH"))
})
