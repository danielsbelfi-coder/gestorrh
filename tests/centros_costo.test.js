const test = require("node:test")
const assert = require("node:assert/strict")
const { validarCentro, centroEnFecha, centroDelMes, totalesPorCentro, leerFiltroCentro, ultimoDiaDelMes } = require("../src/empresas/centros_costo.js")

test("validar centro de costo: código en mayúsculas y nombre", () => {
    assert.deepEqual(validarCentro({ codigo: " obra-01 ", nombre: " Obra Los Robles " }, { crear: true }), { datos: { codigo: "OBRA-01", nombre: "Obra Los Robles" }, errores: [] })
    assert.equal(validarCentro({ codigo: "", nombre: "X" }, { crear: true }).errores.length, 2)
    assert.equal(validarCentro({ codigo: "con espacio", nombre: "Bien" }, { crear: true }).errores.length, 1)
    assert.equal(validarCentro({ codigo: "A".repeat(21), nombre: "Bien" }, { crear: true }).errores.length, 1)
    assert.deepEqual(validarCentro({ activo: false }), { datos: { activo: false }, errores: [] })
    assert.equal(validarCentro({ activo: "no" }).errores.length, 1)
})

const historial = [
    { vigente_desde: "2026-12-01", centro_costo_id: 1 },
    { vigente_desde: "2027-02-20", centro_costo_id: 2 },
    { vigente_desde: "2027-04-01", centro_costo_id: null }
]

test("centro vigente en una fecha", () => {
    assert.equal(centroEnFecha(historial, "2026-11-30"), null)
    assert.equal(centroEnFecha(historial, "2026-12-01"), 1)
    assert.equal(centroEnFecha(historial, "2027-02-19"), 1)
    assert.equal(centroEnFecha(historial, "2027-02-20"), 2)
    assert.equal(centroEnFecha(historial, "2027-04-15"), null, "sin centro desde abril")
    assert.equal(centroEnFecha([], "2027-01-01"), null)
})

test("el mes cuenta para el centro vigente al cierre o al término", () => {
    assert.equal(ultimoDiaDelMes(2027, 2), "2027-02-28")
    assert.equal(centroDelMes(historial, 2027, 2), 2, "cambió el 20 de febrero: febrero va al nuevo")
    assert.equal(centroDelMes(historial, 2027, 1), 1)
    assert.equal(centroDelMes(historial, 2027, 2, "2027-02-10"), 1, "terminó antes del cambio")
    assert.equal(centroDelMes(historial, 2027, 2, "2027-05-31"), 2, "término posterior: el cierre del mes")
})

test("totales por centro y filtro de descargas", () => {
    const totales = totalesPorCentro([
        { centro_costo_id: 1, trabajador_id: 1, total_haberes: "100", total_descuentos: "20", liquido_a_pagar: "80" },
        { centro_costo_id: 1, trabajador_id: 2, total_haberes: "50", total_descuentos: "5", liquido_a_pagar: "45" },
        { centro_costo_id: null, trabajador_id: 3, total_haberes: "10", total_descuentos: "1", liquido_a_pagar: "9" }
    ])
    assert.deepEqual(totales, [
        { centro_costo_id: 1, trabajadores: 2, haberes: 150, descuentos: 25, liquido: 125 },
        { centro_costo_id: null, trabajadores: 1, haberes: 10, descuentos: 1, liquido: 9 }
    ])
    assert.equal(leerFiltroCentro(undefined), undefined)
    assert.equal(leerFiltroCentro(""), undefined)
    assert.equal(leerFiltroCentro("sin"), null)
    assert.equal(leerFiltroCentro("7"), 7)
    assert.equal(leerFiltroCentro("abc"), "invalido")
    assert.equal(leerFiltroCentro("0"), "invalido")
})
