const test = require("node:test")
const assert = require("node:assert/strict")
const { compararPeriodos } = require("../src/informes/comparacion.js")

const liq = (id, nombre, lineas) => {
    const suma = (tipo) => lineas.filter((l) => l.tipo === tipo).reduce((s, l) => s + l.monto, 0)
    return { trabajador_id: id, rut: `${id}-9`, nombre, centro: null, haberes: suma("haber"), descuentos: suma("descuento"), liquido: suma("haber") - suma("descuento"), aportes: suma("aporte_empleador"), lineas }
}
const L = (codigo, nombre, tipo, monto) => ({ codigo, nombre, tipo, monto })

test("comparación entre periodos: diferencias, motivos, ingresos y salidas", () => {
    const anterior = [
        liq(1, "Ana", [L("SUELDO", "Sueldo base", "haber", 600000), L("AFP", "AFP", "descuento", 60000), L("SIS", "SIS", "aporte_empleador", 9000)]),
        liq(2, "Beto", [L("SUELDO", "Sueldo base", "haber", 500000)])
    ]
    const actual = [
        liq(1, "Ana", [L("SUELDO", "Sueldo base", "haber", 600000), L("HE50", "Horas extra 50 %", "haber", 45000), L("AFP", "AFP", "descuento", 64500), L("SIS", "SIS", "aporte_empleador", 9675)]),
        liq(3, "Carla", [L("SUELDO", "Sueldo base", "haber", 550000)])
    ]
    const r = compararPeriodos({ anterior, actual })
    const ana = r.trabajadores.find((t) => t.nombre === "Ana")
    assert.deepEqual(ana.diferencia, { haberes: 45000, descuentos: 4500, liquido: 40500, aportes: 675, costo: 45675 })
    assert.deepEqual(ana.motivos, ["Horas extra 50 %: +$45.000 (nuevo)", "AFP (descuento): +$4.500"])
    assert.match(r.trabajadores.find((t) => t.nombre === "Carla").motivos[0], /Ingreso/)
    assert.match(r.trabajadores.find((t) => t.nombre === "Beto").motivos[0], /Sin liquidación en el periodo actual/)
    assert.equal(r.trabajadores[0].nombre, "Carla", "ordenados por el mayor cambio de costo")
    assert.deepEqual([r.totales.ingresos, r.totales.salidas, r.totales.anterior.trabajadores, r.totales.actual.trabajadores], [1, 1, 2, 2])
    assert.equal(r.totales.diferencia.haberes, 1195000 - 1100000)
    assert.deepEqual(r.conceptos.map((c) => [c.tipo, c.codigo, c.diferencia]), [["haber", "SUELDO", 50000], ["haber", "HE50", 45000], ["descuento", "AFP", 4500], ["aporte_empleador", "SIS", 675]])
})
