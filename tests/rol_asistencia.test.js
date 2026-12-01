const test = require("node:test")
const assert = require("node:assert/strict")
const { rutaPermitida, limpiar, aplicarRolAsistencia } = require("../src/shared/rol_asistencia.js")

test("rutas del digitador de asistencia", () => {
    assert.ok(rutaPermitida("POST", "/api/asistencias"))
    assert.ok(rutaPermitida("GET", "/api/asistencias/libro?trabajador_id=1"))
    assert.ok(rutaPermitida("PATCH", "/api/turnos-conduccion/5"))
    assert.ok(rutaPermitida("GET", "/api/trabajadores"))
    assert.ok(!rutaPermitida("POST", "/api/trabajadores"))
    assert.ok(!rutaPermitida("GET", "/api/liquidaciones"))
    assert.ok(!rutaPermitida("GET", "/api/contratos"))
    assert.ok(!rutaPermitida("GET", "/api/asistenciasx"))
    // Paquete AQ: la lista de periodos sí; sus liquidaciones y archivos no.
    assert.ok(rutaPermitida("GET", "/api/periodos-remuneracion"))
    assert.ok(rutaPermitida("GET", "/api/periodos-remuneracion/2"))
    assert.ok(!rutaPermitida("GET", "/api/periodos-remuneracion/2/liquidaciones"))
    assert.ok(!rutaPermitida("GET", "/api/periodos-remuneracion/2/liquidaciones/documento"))
    assert.ok(!rutaPermitida("GET", "/api/periodos-remuneracion/2/nomina-bancaria"))
})

test("en otras rutas no ve las empresas donde es digitador; en las suyas, sin datos de dinero ni personales", () => {
    const rolesPorEmpresa = new Map([[1, "ASISTENCIA"], [2, "RRHH"]])
    assert.deepStrictEqual(aplicarRolAsistencia({ metodo: "GET", url: "/api/contratos", empresasPermitidas: [1, 2], rolesPorEmpresa }), { empresasPermitidas: [2], limpiarRespuesta: false })
    assert.deepStrictEqual(aplicarRolAsistencia({ metodo: "GET", url: "/api/contratos", empresasPermitidas: [2], rolesPorEmpresa }), { empresasPermitidas: [2], limpiarRespuesta: false })
    assert.deepStrictEqual(aplicarRolAsistencia({ metodo: "GET", url: "/api/personas", empresasPermitidas: [1], rolesPorEmpresa }), { empresasPermitidas: [1], limpiarRespuesta: true })

    const limpio = limpiar({
        contrato: { id: 3, sueldo_base: 900000, jornada_id: 2, fecha_inicio: "2026-01-01" },
        personas: [{ id: 1, rut: "1", nombres: "Ana", direccion: "X", banco: "BE", numero_cuenta: "123", email: "a@b.cl", afp_id: 2, fecha_nacimiento: "1990-01-01" }],
        resumen: { montoEsperas: 50000, minutosJornada: 600, valorHora: 5000 }
    })
    assert.deepStrictEqual(limpio, { contrato: { id: 3, jornada_id: 2, fecha_inicio: "2026-01-01" }, personas: [{ id: 1, rut: "1", nombres: "Ana" }], resumen: { minutosJornada: 600 } })
})
