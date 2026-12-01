const test = require("node:test")
const assert = require("node:assert/strict")
const { diasConRelacion, tasaAusentismo, armarAusentismo, filaSaldoVacaciones } = require("../src/informes/informes.js")

test("días con relación en el mes y tasa de ausentismo", () => {
    assert.equal(diasConRelacion(2027, 1, "2020-01-01", null), 31)
    assert.equal(diasConRelacion(2027, 2, "2027-02-15", null), 14)
    assert.equal(diasConRelacion(2027, 1, "2026-01-01", "2027-01-10"), 10)
    assert.equal(diasConRelacion(2027, 3, "2027-04-01", null), 0)
    assert.equal(tasaAusentismo(3, 31), 9.7)
    assert.equal(tasaAusentismo(1, 0), 0)
})

test("ausentismo por centro y mes: las vacaciones no son días perdidos", () => {
    const OP = { id: 1, codigo: "OP", nombre: "Operaciones" }
    const r = armarAusentismo({
        meses: ["2027-01"],
        filas: [
            { mes: "2027-01", centro: OP, dias: 31, inasistencia: 1, licencia: 5, permiso: 0, vacaciones: 10, minutosAtraso: 30 },
            { mes: "2027-01", centro: OP, dias: 31, inasistencia: 0, licencia: 0, permiso: 2, vacaciones: 0, minutosAtraso: 0 },
            { mes: "2027-01", centro: null, dias: 20, inasistencia: 0, licencia: 0, permiso: 0, vacaciones: 0, minutosAtraso: 15 }
        ]
    })
    assert.deepEqual(r.centros.map((c) => c.nombre), ["Operaciones", "Sin centro de costo"])
    assert.deepEqual(r.centros[0].total, { dias: 62, inasistencia: 1, licencia: 5, permiso: 2, vacaciones: 10, minutosAtraso: 30, perdidos: 8, tasa: 12.9 })
    assert.equal(r.total.tasa, 9.8)
})

test("fila del saldo de vacaciones", () => {
    const fila = filaSaldoVacaciones({
        feriado: { ganados: 30, tomados: 12, disponible: 18, enCurso: { proporcional: 4.5 }, anticipados: 0, avisos: ["Acumula 3 períodos"], periodos: [{ cumplido: true, pendientes: 3 }, { cumplido: true, pendientes: 15 }, { cumplido: false, pendientes: 0 }] },
        adicionales: null,
        compensacion: { disponible: 90, avisos: [] }
    })
    assert.deepEqual(fila, { ganados: 30, tomados: 12, disponible: 18, proporcional: 4.5, anticipados: 0, periodosConSaldo: 2, adicionales: null, compensacionMinutos: 90, avisos: ["Acumula 3 períodos"] })
})
