// Paquete BV: anticipos (días hasta el corte y monto proporcional).
const test = require("node:test")
const assert = require("node:assert/strict")
const { fechaCorte, diasAlCorte, montoProporcional, textoDescuentos } = require("../src/remuneraciones/anticipo.js")

const filas = (anio, mes, especiales = {}) => Array.from({ length: 31 }, (_, i) => {
    const fecha = `${anio}-${String(mes).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`
    const e = especiales[i + 1]
    if (e === "fuera") return { fecha, esperado: { tipo: "fuera_contrato" }, marca: null }
    if (e === "licencia") return { fecha, esperado: { tipo: "licencia" }, marca: null }
    return { fecha, esperado: { tipo: "laboral" }, marca: e ? { tipo: e, estado_aprobacion: e === "pendiente" ? "pendiente" : "aprobada" } : null }
})

test("corte el 15 sin descuentos: 15 de 15; monto completo", () => {
    const r = diasAlCorte({ filas: filas(2027, 3), anio: 2027, mes: 3, diaCorte: 15 })
    assert.deepEqual([r.fechaCorte, r.diasCorte, r.diasTrabajados, r.diasDescontados], ["2027-03-15", 15, 15, 0])
    assert.equal(montoProporcional(300000, r.diasTrabajados, r.diasCorte), 300000)
})

test("descuenta inasistencias, permisos sin goce, licencias y días antes del ingreso; no el permiso con goce ni lo pendiente", () => {
    const especiales = { 1: "fuera", 2: "fuera", 3: "inasistencia", 5: "permiso_sin_goce", 6: "licencia", 7: "licencia", 8: "permiso_con_goce", 9: "vacaciones", 10: "pendiente", 20: "inasistencia" }
    const r = diasAlCorte({ filas: filas(2027, 3, especiales), anio: 2027, mes: 3, diaCorte: 15 })
    assert.deepEqual(r.detalle, { fuera_contrato: 2, inasistencia: 1, permiso_sin_goce: 1, licencia: 2 })
    assert.deepEqual([r.diasDescontados, r.diasTrabajados], [6, 9])
    assert.equal(montoProporcional(300000, r.diasTrabajados, r.diasCorte), 180000)
    assert.equal(textoDescuentos(r.detalle), "2 fuera del contrato, 1 inasistencia, 1 permiso sin goce, 2 licencia médica")
})

test("corte mayor que el mes y montos sin fijo", () => {
    assert.deepEqual(fechaCorte(2027, 2, 30), { dia: 28, fecha: "2027-02-28" })
    assert.equal(montoProporcional(null, 10, 15), 0)
    assert.equal(montoProporcional(100000, 10, 15), 66667)
    // Sin libro (sin contrato en el mes): todo fuera del contrato.
    assert.equal(diasAlCorte({ filas: [], anio: 2027, mes: 3, diaCorte: 10 }).diasTrabajados, 0)
})

test("carga masiva de montos mensuales: cambios, sin cambio, quitar y errores", () => {
    const { revisarMontosAnticipo } = require("../src/remuneraciones/anticipo.js")
    const relacionesPorRut = new Map([
        ["11111111-1", { id: 1, nombre: "Ana", anticipo_mensual: null }],
        ["22222222-2", { id: 2, nombre: "Beto", anticipo_mensual: 200000 }],
        ["33333333-3", { id: 3, nombre: "Caro", anticipo_mensual: 150000 }]
    ])
    const ok = revisarMontosAnticipo({ relacionesPorRut, filas: [
        { rut: "11.111.111", dv: "1", nombre: "x", monto_mensual: "$300.000" },
        { rut: "22222222", dv: "2", monto_mensual: "200000" },
        { rut: "33333333", dv: "3", monto_mensual: "" }
    ] })
    assert.deepEqual(ok.errores, [])
    assert.equal(ok.sinCambio, 1)
    assert.deepEqual(ok.cambios.map((c) => [c.trabajador_id, c.anterior, c.nuevo]), [[1, null, 300000], [3, 150000, null]])
    const mal = revisarMontosAnticipo({ relacionesPorRut, filas: [
        { rut: "11111111", dv: "9", monto_mensual: "1000" },
        { rut: "22222222", dv: "2", monto_mensual: "10,5" },
        { rut: "33333333", dv: "3", monto_mensual: "1000" },
        { rut: "33333333", dv: "3", monto_mensual: "2000" }
    ] })
    assert.deepEqual(mal.errores.map((e) => e.fila), [2, 3, 5])
    assert.match(mal.errores[0].motivos[0], /no hay un trabajador vigente/)
    assert.match(mal.errores[1].motivos[0], /decimales/)
    assert.match(mal.errores[2].motivos[0], /repite el trabajador de la fila 4/)
})
