const test = require("node:test")
const assert = require("node:assert/strict")
const plazos = require("../src/pendientes/plazos.js")
const armar = require("../src/pendientes/armar_pendientes.js")

test("plazoFiniquito: 10 días hábiles de lunes a sábado, sin domingos ni feriados", () => {
    assert.equal(plazos.plazoFiniquito("2027-02-26"), "2027-03-10")
    assert.equal(plazos.plazoFiniquito("2026-12-18", new Set(["2026-12-25"])), "2026-12-31")
    assert.equal(plazos.plazoFiniquito("2026-12-18"), "2026-12-30")
})

test("cuandoEs y dentroDelAviso", () => {
    assert.equal(plazos.cuandoEs("2027-02-01", "2027-02-01"), "hoy")
    assert.equal(plazos.cuandoEs("2027-02-01", "2027-02-02"), "mañana")
    assert.equal(plazos.cuandoEs("2027-02-27", "2027-03-02"), "en 3 días")
    assert.equal(plazos.cuandoEs("2027-02-05", "2027-02-03"), "hace 2 días")
    assert.equal(plazos.dentroDelAviso("2027-02-01", "2027-02-06", 5), true)
    assert.equal(plazos.dentroDelAviso("2027-02-01", "2027-02-07", 5), false)
    assert.equal(plazos.dentroDelAviso("2027-02-01", "2027-01-31", 5), false)
})

test("soloFinales deja el último tramo de periodos seguidos", () => {
    const r = plazos.soloFinales([
        { trabajador_id: 1, fecha_inicio: "2027-01-01", fecha_termino: "2027-01-10" },
        { trabajador_id: 1, fecha_inicio: "2027-01-11", fecha_termino: "2027-01-20" },
        { trabajador_id: 1, fecha_inicio: "2027-02-01", fecha_termino: "2027-02-05" },
        { trabajador_id: 2, fecha_inicio: "2027-01-05", fecha_termino: "2027-01-10" }
    ])
    assert.deepEqual(r.map((x) => `${x.trabajador_id}:${x.fecha_termino}`), ["1:2027-01-20", "1:2027-02-05", "2:2027-01-10"])
})

const trabajador = { id: 7, empresa_id: 3, fecha_termino: null, Persona: { nombres: "Ana", apellido_paterno: "Pérez" }, Empresa: { razon_social: "ACME" } }

test("avisos de pendientes: sin acción y con su texto", () => {
    const plazo = armar.dePlazoPorVencer({ id: 50, fecha_termino: "2027-02-28", Trabajador: trabajador }, "2027-02-25", 1)
    assert.equal(plazo.aviso, true)
    assert.equal(plazo.accion, null)
    assert.equal(plazo.tipo_texto, "Plazo fijo por vencer")
    assert.match(plazo.detalle, /Vence el 28-02-2027 \(en 3 días\)/)
    assert.match(plazo.detalle, /Ya se renovó una vez: otra renovación lo convierte en indefinido/)
    assert.doesNotMatch(armar.dePlazoPorVencer({ id: 50, fecha_termino: "2027-02-28", Trabajador: trabajador }, "2027-02-25", 0).detalle, /renovó/)
    assert.equal(armar.puedeActuar(plazo, { 3: "ADMIN" }, { FIRMAR_CONTRATO: ["ADMIN"] }), false)

    const licencia = armar.deLicenciaPorTerminar({ id: 9, fecha_termino: "2027-02-28", Trabajador: trabajador }, "2027-02-27")
    assert.match(licencia.detalle, /termina el 28-02-2027 \(mañana\): vuelve el 01-03-2027/)
    const vacacion = armar.deVacacionPorTerminar({ id: 4, desde: "2027-02-15", hasta: "2027-02-26", Trabajador: trabajador }, "2027-02-26")
    assert.match(vacacion.detalle, /terminan el 26-02-2027 \(hoy\)/)

    const fin = armar.deFiniquitoPorPagar({ ...trabajador, fecha_termino: "2027-02-26" }, "2027-03-10", "2027-03-11", "emitido")
    assert.equal(fin.clave, "finiquito_por_pagar-7")
    assert.match(fin.detalle, /venció el 10-03-2027 \(ayer\); finiquito emitido, falta registrar el pago/)
    assert.match(armar.deFiniquitoPorPagar({ ...trabajador, fecha_termino: "2027-02-26" }, "2027-03-10", "2027-03-08", "sin").detalle, /vence el 10-03-2027 \(en 2 días\); sin finiquito calculado/)
})
