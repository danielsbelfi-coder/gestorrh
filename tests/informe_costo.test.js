const test = require("node:test")
const assert = require("node:assert/strict")
const { mesesDelRango, armarInformeCosto } = require("../src/remuneraciones/informe_costo.js")

test("rango de meses", () => {
    assert.deepEqual(mesesDelRango("2026-11", "2027-02").meses, ["2026-11", "2026-12", "2027-01", "2027-02"])
    assert.deepEqual(mesesDelRango("2027-01", "2027-01").meses, ["2027-01"])
    assert.match(mesesDelRango("2027-02", "2027-01").error, /posterior/)
    assert.match(mesesDelRango("2027-1", "2027-02").error, /AAAA-MM/)
    assert.match(mesesDelRango("2025-01", "2027-02").error, /24 meses/)
})

test("costo por centro y mes: haberes + aportes, trabajadores distintos y sin centro al final", () => {
    const OP = { id: 1, codigo: "OP", nombre: "Operaciones" }
    const TAL = { id: 2, codigo: "TAL", nombre: "Taller" }
    const informe = armarInformeCosto({
        meses: ["2026-12", "2027-01"],
        filas: [
            { mes: "2026-12", trabajador_id: 1, centro: TAL, haberes: 1000, aportes: 50 },
            { mes: "2026-12", trabajador_id: 2, centro: OP, haberes: 800, aportes: 40 },
            { mes: "2027-01", trabajador_id: 1, centro: TAL, haberes: 1100, aportes: 55 },
            { mes: "2027-01", trabajador_id: 3, centro: null, haberes: 500, aportes: 25 }
        ]
    })
    assert.deepEqual(informe.centros.map((c) => c.codigo || c.nombre), ["OP", "TAL", "Sin centro de costo"])
    const tal = informe.centros[1]
    assert.deepEqual(tal.porMes["2026-12"], { trabajadores: 1, haberes: 1000, aportes: 50, costo: 1050 })
    assert.deepEqual(tal.total, { trabajadores: 1, haberes: 2100, aportes: 105, costo: 2205 })
    assert.deepEqual(informe.totalPorMes["2027-01"], { trabajadores: 2, haberes: 1600, aportes: 80, costo: 1680 })
    assert.deepEqual(informe.total, { trabajadores: 3, haberes: 3400, aportes: 170, costo: 3570 })
    assert.deepEqual(informe.centros[0].porMes["2027-01"], { trabajadores: 0, haberes: 0, aportes: 0, costo: 0 })
})
