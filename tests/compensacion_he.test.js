const test = require("node:test")
const assert = require("node:assert/strict")
const c = require("../src/asistencia/compensacion_he.js")

test("1 hora extra = 1,5 h de feriado; vence al fin del 6.° mes siguiente y se paga el mes siguiente", () => {
    assert.strictEqual(c.minutosFeriado(4), 360)
    assert.strictEqual(c.horasExtraDe(360), 4)
    assert.strictEqual(c.venceDe("2026-12"), "2027-06-30")
    assert.strictEqual(c.mesDePago("2026-12"), "2027-07")
    assert.strictEqual(c.venceDe("2027-08"), "2028-02-29")
})

test("los usos toman de los meses más antiguos ya terminados y no vencidos", () => {
    const ganados = [{ mes: "2027-01", horas: 4, minutos: 360 }, { mes: "2027-02", horas: 8, minutos: 720 }]
    const { ganados: filas, sinCubrir } = c.repartir(ganados, [{ id: 1, fecha: "2027-03-10", minutos: 504 }])
    assert.deepStrictEqual(filas.map((g) => g.restante), [0, 576])
    assert.deepStrictEqual(sinCubrir, [])

    // En febrero solo hay lo de enero (febrero no ha terminado).
    const feb = c.repartir(ganados, [{ id: 2, fecha: "2027-02-15", minutos: 504 }])
    assert.strictEqual(feb.sinCubrir[0].faltan, 144)

    // Lo de enero venció el 31-07: un uso en agosto solo toma de febrero.
    const ago = c.repartir(ganados, [{ id: 3, fecha: "2027-08-02", minutos: 504 }])
    assert.deepStrictEqual(ago.ganados.map((g) => g.restante), [360, 216])
})

test("saldo disponible y aviso de lo que vence en 30 días", () => {
    const s = c.saldoCompensacion({ ganados: [{ mes: "2027-01", horas: 4, minutos: 360 }], usos: [], referencia: "2027-07-10" })
    assert.strictEqual(s.disponible, 360)
    assert.match(s.avisos[0], /vencen el 31-07-2027.*08-2027/)
    assert.strictEqual(c.saldoCompensacion({ ganados: [{ mes: "2027-01", horas: 4, minutos: 360 }], usos: [], referencia: "2027-08-01" }).disponible, 0)
})

test("tope de 5 días hábiles por anualidad del contrato", () => {
    const ganados = [{ mes: "2027-02", minutos: 1800 }, { mes: "2027-05", minutos: 600 }, { mes: "2026-12", minutos: 900 }]
    // Ingreso 15-03-2026, días de 8,4 h: tope 5 × 8,4 × 60 = 2.520 min; la anualidad 15-03-2026 al 14-03-2027 lleva 2.700.
    const t = c.topeAnualidad({ ganados, mes: "2027-03", inicioRelacion: "2026-03-15", horasDia: 8.4 })
    assert.deepStrictEqual([t.desde, t.hasta, t.tope, t.usados, t.disponible], ["2026-03-15", "2027-03-14", 2520, 2700, 0])
    const nueva = c.topeAnualidad({ ganados, mes: "2027-04", inicioRelacion: "2026-03-15", horasDia: 8.4 })
    assert.deepStrictEqual([nueva.desde, nueva.usados, nueva.disponible], ["2027-03-15", 600, 1920])
    assert.strictEqual(c.topeAnualidad({ ganados, mes: "2027-05", inicioRelacion: "2026-03-15", horasDia: 8.4, excluirMes: "2027-05" }).usados, 0)
})

test("paquete AN: horas al 100 % = 2 h de feriado; al vencer se pagan con su recargo", () => {
    assert.strictEqual(c.minutosFeriado(3, 100), 360)
    assert.strictEqual(c.horasExtraDe(360, 100), 3)
    const { ganados } = c.repartir([{ mes: "2027-01", recargo: 100, horas: 3, minutos: 360 }, { mes: "2027-01", recargo: 50, horas: 2, minutos: 180 }], [{ id: 1, fecha: "2027-02-10", minutos: 240 }])
    // Primero se usa la del 50 % del mismo mes.
    assert.deepStrictEqual(ganados.map((g) => [g.recargo, g.restante]), [[50, 0], [100, 300]])
})
