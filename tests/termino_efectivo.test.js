// Paquete CO: el finiquito anticipado de un plazo fijo corta el libro y la programación en su fecha.
const test = require("node:test")
const assert = require("node:assert/strict")
const { terminoEfectivo } = require("../src/contratos/contrato_original.js")

test("plazo fijo con finiquito anticipado: manda la fecha del finiquito", () => {
    assert.equal(terminoEfectivo({ tipo_contrato: "plazo_fijo", fecha_termino: "2026-12-31" }, { fecha_termino: "2026-12-03" }), "2026-12-03")
})

test("plazo fijo sin finiquito: su término pactado", () => {
    assert.equal(terminoEfectivo({ tipo_contrato: "plazo_fijo", fecha_termino: "2026-12-31" }, { fecha_termino: null }), "2026-12-31")
})

test("indefinido: solo cuenta el finiquito", () => {
    assert.equal(terminoEfectivo({ tipo_contrato: "indefinido", fecha_termino: "2026-06-30" }, { fecha_termino: "2026-12-03" }), "2026-12-03")
    assert.equal(terminoEfectivo({ tipo_contrato: "indefinido", fecha_termino: null }, { fecha_termino: null }), null)
})

test("finiquito posterior al término pactado: manda el término pactado", () => {
    assert.equal(terminoEfectivo({ tipo_contrato: "plazo_fijo", fecha_termino: "2026-11-30" }, { fecha_termino: "2026-12-03" }), "2026-11-30")
})
