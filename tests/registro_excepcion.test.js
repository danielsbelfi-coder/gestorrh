// Paquete CJ: registro por excepción. Lo que registra la jefatura queda aprobado; lo de RRHH y el digitador, pendiente.
const test = require("node:test")
const assert = require("node:assert/strict")
const permisos = require("../src/shared/permisos.js")
const { aprobacionAlRegistrar } = require("../src/asistencia/asistencia.service.js")

const original = permisos.tieneRol
test.after(() => { permisos.tieneRol = original })

function conRol(codigo) {
    permisos.tieneRol = async (_usuario, _empresa, roles) => roles.includes(codigo)
}

test("solo ADMIN y JEFE_RRHH aprueban asistencia", () => {
    assert.deepEqual(permisos.PERMISOS.APROBAR_ASISTENCIA, ["ADMIN", "JEFE_RRHH"])
})

for (const rol of ["ADMIN", "JEFE_RRHH"]) {
    test(`${rol}: la marca queda aprobada a su nombre`, async () => {
        conRol(rol)
        const a = await aprobacionAlRegistrar(7, 1)
        assert.equal(a.estado_aprobacion, "aprobada")
        assert.equal(a.aprobado_por_id, 7)
        assert.ok(a.fecha_aprobacion instanceof Date)
    })
}

for (const rol of ["RRHH", "ASISTENCIA"]) {
    test(`${rol}: la marca queda pendiente`, async () => {
        conRol(rol)
        assert.deepEqual(await aprobacionAlRegistrar(7, 1), { estado_aprobacion: "pendiente", aprobado_por_id: null, fecha_aprobacion: null })
    })
}
