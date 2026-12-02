const test = require("node:test")
const assert = require("node:assert/strict")
const { leerFechaDesde, buscarConcepto, revisarPactados, revisarPermanentes } = require("../src/remuneraciones/importacion_condiciones.js")

const relacionesPorRut = new Map([
    ["11111111-1", { id: 10, nombre: "Ana Pérez", fecha_termino: null }],
    ["22222222-2", { id: 20, nombre: "Luis Soto", fecha_termino: "2027-02-28" }]
])
const BONO = { id: 1, codigo: "BONO_PACTADO", nombre: "Bono pactado", tipo: "haber", imponible: true, codigo_lre: 2199 }
const VIATICO = { id: 2, codigo: "VIATICO", nombre: "Viático", tipo: "haber", imponible: false, codigo_lre: 2303 }
const PRESTAMO = { id: 3, codigo: "PRESTAMO", nombre: "Préstamo de la empresa", tipo: "descuento", codigo_lre: 3183 }
const sinCerrados = () => null

test("leerFechaDesde acepta dd-mm-aaaa, aaaa-mm-dd y mm-aaaa", () => {
    assert.equal(leerFechaDesde("15-01-2027"), "2027-01-15")
    assert.equal(leerFechaDesde("2027-01-15"), "2027-01-15")
    assert.equal(leerFechaDesde("02-2027"), "2027-02-01")
    assert.equal(leerFechaDesde("mañana"), null)
})

test("buscarConcepto por código o nombre, sin tildes ni mayúsculas", () => {
    assert.equal(buscarConcepto([BONO, VIATICO], "viatico").id, 2)
    assert.equal(buscarConcepto([BONO, VIATICO], "bono_pactado").id, 1)
    assert.equal(buscarConcepto([BONO, VIATICO], ""), null)
})

test("revisarPactados: filas correctas", () => {
    const r = revisarPactados({
        filas: [
            { rut: "11.111.111", dv: "1", tipo: "Líquido", monto: "900.000", concepto: "Bono pactado", desde: "01-2027" },
            { rut: "22222222", dv: "2", tipo: "sin pactado", monto: "", concepto: "", desde: "01-02-2027" }
        ],
        relacionesPorRut, conceptos: [BONO, VIATICO], cerradoDesde: sinCerrados
    })
    assert.deepEqual(r.errores, [])
    assert.equal(r.cambios.length, 2)
    assert.deepEqual({ ...r.cambios[0] }, { fila: 2, trabajador_id: 10, nombre: "Ana Pérez", rut: "11111111-1", tipo: "liquido", monto: 900000, concepto_id: 1, concepto: "Bono pactado", vigente_desde: "2027-01-01" })
    assert.equal(r.cambios[1].tipo, "sin_pactado")
    assert.equal(r.cambios[1].concepto_id, null)
})

test("revisarPactados: errores de RUT, tipo, concepto, periodo cerrado y duplicado", () => {
    const r = revisarPactados({
        filas: [
            { rut: "33333333", dv: "3", tipo: "liquido", monto: "800000", concepto: "Bono pactado", desde: "01-2027" },
            { rut: "11111111", dv: "1", tipo: "bruto", monto: "800000", concepto: "Bono pactado", desde: "01-2027" },
            { rut: "11111111", dv: "1", tipo: "imponible", monto: "800000", concepto: "Colación", desde: "02-2027" },
            { rut: "11111111", dv: "1", tipo: "imponible", monto: "800000", concepto: "", desde: "12-2026" },
            { rut: "22222222", dv: "2", tipo: "imponible", monto: "800000", concepto: "bono pactado", desde: "02-2027" },
            { rut: "22222222", dv: "2", tipo: "liquido", monto: "700000", concepto: "viatico", desde: "02-2027" },
            { rut: "22222222", dv: "2", tipo: "imponible", monto: "800000", concepto: "viatico", desde: "01-2027" },
            { rut: "22222222", dv: "2", tipo: "liquido", monto: "700000", concepto: "viatico", desde: "03-2027" }
        ],
        relacionesPorRut, conceptos: [BONO, VIATICO], cerradoDesde: (fecha) => (fecha < "2027-01-01" ? "12-2026" : null)
    })
    assert.equal(r.cambios.length, 1)
    const motivos = Object.fromEntries(r.errores.map((e) => [e.fila, e.motivos.join(" | ")]))
    assert.match(motivos[2], /no hay un trabajador vigente/)
    assert.match(motivos[3], /tipo «bruto»/)
    assert.match(motivos[4], /concepto «Colación» no existe/)
    assert.match(motivos[5], /12-2026 está cerrado/)
    assert.match(motivos[5], /Elige/)
    assert.match(motivos[7], /repite el trabajador y la fecha de la fila 6/)
    assert.match(motivos[8], /debe ser imponible/)
    assert.match(motivos[9], /termina antes de esa fecha/)
})

test("revisarPermanentes: permanente y préstamo en cuotas", () => {
    const r = revisarPermanentes({
        filas: [
            { rut: "11111111", dv: "1", concepto: "Viático", tipo: "", monto: "50000", cuotas: "", proporcional: "sí", desde: "01-2027", hasta: "06-2027", glosa: "Viático obra" },
            { rut: "22222222", dv: "2", concepto: "prestamo", tipo: "cuotas", monto: "300000", cuotas: "3", proporcional: "", desde: "2027-01", hasta: "", glosa: "" }
        ],
        relacionesPorRut, conceptos: [VIATICO, PRESTAMO], mesCerrado: sinCerrados
    })
    assert.deepEqual(r.errores, [])
    assert.equal(r.cambios[0].tipo, "permanente")
    assert.equal(r.cambios[0].proporcional, true)
    assert.equal(r.cambios[0].desde_mes, "2027-01-01")
    assert.equal(r.cambios[0].hasta_mes, "2027-06-01")
    assert.equal(r.cambios[0].glosa, "Viático obra")
    assert.equal(r.cambios[1].tipo, "cuotas")
    assert.equal(r.cambios[1].cuotas, 3)
    assert.equal(r.cambios[1].concepto_id, 3)
})

test("revisarPermanentes: errores", () => {
    const r = revisarPermanentes({
        filas: [
            { rut: "11111111", dv: "1", concepto: "Viático", tipo: "cuotas", monto: "300000", cuotas: "3", proporcional: "", desde: "01-2027", hasta: "", glosa: "" },
            { rut: "11111111", dv: "1", concepto: "Sueldo base", tipo: "", monto: "1000", cuotas: "", proporcional: "", desde: "01-2027", hasta: "", glosa: "" },
            { rut: "11111111", dv: "1", concepto: "Viático", tipo: "", monto: "0", cuotas: "", proporcional: "quizás", desde: "12-2026", hasta: "", glosa: "" },
            { rut: "22222222", dv: "2", concepto: "Viático", tipo: "", monto: "1000", cuotas: "", proporcional: "", desde: "03-2027", hasta: "", glosa: "" }
        ],
        relacionesPorRut, conceptos: [VIATICO, PRESTAMO], mesCerrado: (mes) => (mes.startsWith("2026-12") ? "12-2026" : null)
    })
    assert.equal(r.cambios.length, 0)
    const motivos = Object.fromEntries(r.errores.map((e) => [e.fila, e.motivos.join(" | ")]))
    assert.match(motivos[2], /préstamo en cuotas va con un concepto de descuento/)
    assert.match(motivos[3], /concepto «Sueldo base» no existe/)
    assert.match(motivos[4], /proporcional «quizás»/)
    assert.match(motivos[4], /12-2026 ya está cerrado/)
    assert.match(motivos[5], /termina antes de ese mes/)
})
