const test = require("node:test")
const assert = require("node:assert/strict")
const { armarLibro, filasHoja } = require("../src/informes/libro_remuneraciones.js")

const fila = (mes, rut, lineas, totales) => ({ mes, rut, nombre: rut === "1-9" ? "Ana" : "Luis", cargo: "C", centro: "X", tipo_contrato: "Indefinido", estado: "Emitida", dias: { diasPagados: 30, minutosAtraso: 60 }, lineas, ...totales })
const L = (codigo, tipo, imponible, monto, cantidad = null, orden = 1) => ({ codigo, nombre: codigo, tipo, imponible, monto, cantidad, orden })

const filas = [
    fila("2027-01", "1-9", [L("SUELDO_BASE", "haber", true, 800000, 30, 1), L("GRATIFICACION", "haber", true, 200000, null, 3), L("COLACION", "haber", false, 50000, null, 4), L("DESCUENTO_ATRASOS", "descuento", true, 5000, 60, 5), L("AFP", "descuento", false, 100000, null, 6), L("APORTE_SIS", "aporte_empleador", false, 15000, null, 9)],
        { total_haberes: 1045000, total_descuentos: 100000, liquido: 945000 }),
    fila("2027-02", "1-9", [L("SUELDO_BASE", "haber", true, 800000, 30, 1), L("HORAS_EXTRA_50", "haber", true, 40000, 5, 2), L("AFP", "descuento", false, 104000, null, 6)],
        { total_haberes: 840000, total_descuentos: 104000, liquido: 736000 }),
    fila("2027-01", "2-7", [L("SUELDO_BASE", "haber", true, 600000, 30, 1), L("AFP", "descuento", false, 60000, null, 6)],
        { total_haberes: 600000, total_descuentos: 60000, liquido: 540000 })
]

test("conceptos en columnas por grupo y orden; atraso como haber imponible negativo", () => {
    const libro = armarLibro(filas)
    assert.deepEqual(libro.conceptos.map((c) => `${c.grupo}:${c.codigo}${c.conCantidad ? "#" : ""}`), [
        "haber_imponible:SUELDO_BASE#", "haber_imponible:HORAS_EXTRA_50#", "haber_imponible:GRATIFICACION", "haber_imponible:DESCUENTO_ATRASOS#",
        "haber_no_imponible:COLACION", "descuento:AFP", "aporte_empleador:APORTE_SIS"
    ])
    const ana = libro.filas[0]
    assert.equal(ana.montos["haber_imponible|DESCUENTO_ATRASOS"], -5000)
    assert.deepEqual(ana.totales, { imponible: 995000, no_imponible: 50000, haberes: 1045000, descuentos: 100000, liquido: 945000, aportes: 15000, costo: 1060000 })
})

test("total por trabajador y total general", () => {
    const libro = armarLibro(filas)
    assert.deepEqual(libro.porTrabajador.map((t) => [t.nombre, t.meses, t.totales.liquido, t.cantidades["haber_imponible|SUELDO_BASE"], t.dias.diasPagados]), [["Ana", 2, 1681000, 60, 60], ["Luis", 1, 540000, 30, 30]])
    assert.equal(libro.totales.totales.liquido, 2221000)
    assert.equal(libro.totales.montos["haber_imponible|SUELDO_BASE"], 2200000)
})

test("filas de la hoja: encabezado con cantidades y totales; fila TOTAL", () => {
    const libro = armarLibro(filas)
    const hoja = filasHoja(libro, libro.filas, { conMes: true, total: libro.totales })
    const enc = hoja[0]
    assert.ok(enc.includes("SUELDO_BASE (SUELDO_BASE) - cantidad"))
    assert.ok(!enc.includes("GRATIFICACION (GRATIFICACION) - cantidad"))
    assert.deepEqual(enc.slice(-2), ["TOTAL APORTES EMPLEADOR", "COSTO EMPRESA"])
    const iLiquido = enc.indexOf("LÍQUIDO A PAGAR")
    assert.deepEqual(hoja.slice(1).map((f) => f[iLiquido]), [945000, 736000, 540000, 2221000])
    assert.equal(hoja[hoja.length - 1][0], "TOTAL")
    assert.equal(hoja[1][enc.indexOf("Minutos de atraso")], 60)
    const resumen = filasHoja(libro, libro.porTrabajador, { conMes: false, total: libro.totales })
    assert.deepEqual(resumen[0].slice(0, 5), ["RUT", "Nombre", "Cargo", "Centro de costo", "Meses"])
    assert.equal(resumen[resumen.length - 1][0], "TOTAL")
})
