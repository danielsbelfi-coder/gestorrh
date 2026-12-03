const test = require("node:test")
const assert = require("node:assert/strict")
const { revisarAsignaciones, buscarCentro } = require("../src/empresas/importacion_centros.js")

const centros = [{ id: 1, codigo: "RM", nombre: "Ruta Mejillones" }, { id: 2, codigo: "TAL", nombre: "Taller Antofagasta" }]
const relacionesPorRut = new Map([["11111111-1", { id: 10, nombre: "Ana", fecha_termino: null }], ["22222222-2", { id: 20, nombre: "Luis", fecha_termino: "2027-01-31" }]])
const sinCierre = () => null

test("buscarCentro por código o nombre; «sin centro» quita", () => {
    assert.equal(buscarCentro(centros, "rm").id, 1)
    assert.equal(buscarCentro(centros, "taller antofagasta").id, 2)
    assert.equal(buscarCentro(centros, "Sin centro"), null)
    assert.equal(buscarCentro(centros, "otro"), undefined)
})

test("filas correctas", () => {
    const r = revisarAsignaciones({ filas: [{ rut: "11.111.111", dv: "1", centro: "RM", desde: "01-2027" }, { rut: "22222222", dv: "2", centro: "sin centro", desde: "15-01-2027" }], relacionesPorRut, centros, cerradoDesde: sinCierre })
    assert.deepEqual(r.errores, [])
    assert.deepEqual(r.cambios.map((c) => [c.trabajador_id, c.centro_costo_id, c.centro, c.vigente_desde]), [[10, 1, "RM · Ruta Mejillones", "2027-01-01"], [20, null, "Sin centro de costo", "2027-01-15"]])
})

test("errores: RUT, centro, fecha, cierre, término, repetido y centros del usuario", () => {
    const r = revisarAsignaciones({
        filas: [
            { rut: "33333333", dv: "3", centro: "RM", desde: "01-2027" },
            { rut: "11111111", dv: "1", centro: "XX", desde: "01-2027" },
            { rut: "11111111", dv: "1", centro: "RM", desde: "ayer" },
            { rut: "11111111", dv: "1", centro: "RM", desde: "12-2026" },
            { rut: "22222222", dv: "2", centro: "TAL", desde: "02-2027" },
            { rut: "11111111", dv: "1", centro: "TAL", desde: "03-2027" },
            { rut: "11111111", dv: "1", centro: "RM", desde: "03-2027" },
            { rut: "11111111", dv: "1", centro: "", desde: "04-2027" }
        ],
        relacionesPorRut, centros, cerradoDesde: (f) => (f < "2027-01-01" ? "12-2026" : null)
    })
    const m = Object.fromEntries(r.errores.map((e) => [e.fila, e.motivos.join(" | ")]))
    assert.match(m[2], /no hay un trabajador vigente/)
    assert.match(m[3], /«XX» no existe/)
    assert.match(m[4], /«ayer» no se entiende/)
    assert.match(m[5], /12-2026 está cerrado/)
    assert.match(m[6], /termina antes/)
    assert.match(m[8], /repite el trabajador y la fecha de la fila 7/)
    assert.match(m[9], /Falta el centro/)
    assert.equal(r.cambios.length, 1)
    const limitado = revisarAsignaciones({ filas: [{ rut: "11111111", dv: "1", centro: "TAL", desde: "02-2027" }, { rut: "11111111", dv: "1", centro: "sin centro", desde: "03-2027" }], relacionesPorRut, centros, permitidos: new Set([1]), cerradoDesde: sinCierre })
    assert.equal(limitado.errores.length, 2)
    assert.match(limitado.errores[0].motivos[0], /limitado/)
})
