const test = require("node:test")
const assert = require("node:assert/strict")
const { LimitadorIntentos, almacenEnMemoria, almacenEnBase, trasFallo } = require("../src/auth/limitador_intentos.js")
const { crearLimiteLogin } = require("../src/auth/limite_login.js")
const { TooManyRequestsError } = require("../src/shared/errors.js")

function reloj() {
    let t = 1_000_000
    return { ahora: () => t, avanzar: (ms) => { t += ms } }
}
const MIN = 60 * 1000

test("limitador bloquea al llegar al máximo y libera al pasar el bloqueo", async () => {
    const r = reloj()
    const l = new LimitadorIntentos({ nombre: "t", maxIntentos: 3, ventanaMs: 15 * MIN, bloqueoMs: 10 * MIN, ahora: r.ahora, almacen: almacenEnMemoria() })
    await l.registrarFallo("a"); await l.registrarFallo("a")
    assert.equal(await l.bloqueadoPorMs("a"), 0)
    await l.registrarFallo("a")
    assert.equal(await l.bloqueadoPorMs("a"), 10 * MIN)
    r.avanzar(4 * MIN)
    assert.equal(await l.bloqueadoPorMs("a"), 6 * MIN)
    r.avanzar(6 * MIN)
    assert.equal(await l.bloqueadoPorMs("a"), 0)
})

test("los fallos fuera de la ventana no se acumulan", async () => {
    const r = reloj()
    const l = new LimitadorIntentos({ nombre: "t", maxIntentos: 3, ventanaMs: 15 * MIN, bloqueoMs: 10 * MIN, ahora: r.ahora, almacen: almacenEnMemoria() })
    await l.registrarFallo("a"); await l.registrarFallo("a")
    r.avanzar(16 * MIN)
    await l.registrarFallo("a")
    assert.equal(await l.bloqueadoPorMs("a"), 0)
})

test("un acierto reinicia el contador y las claves son independientes", async () => {
    const l = new LimitadorIntentos({ nombre: "t", maxIntentos: 2, ventanaMs: 15 * MIN, bloqueoMs: 10 * MIN, almacen: almacenEnMemoria() })
    await l.registrarFallo("a"); await l.reiniciar("a"); await l.registrarFallo("a")
    assert.equal(await l.bloqueadoPorMs("a"), 0)
    await l.registrarFallo("b"); await l.registrarFallo("b")
    assert.ok(await l.bloqueadoPorMs("b") > 0)
    assert.equal(await l.bloqueadoPorMs("a"), 0)
})

test("login: 5 fallos del mismo email bloquean con 429 y mensaje en minutos", async () => {
    const r = reloj()
    const lim = crearLimiteLogin(r.ahora, almacenEnMemoria())
    for (let i = 0; i < 5; i++) {
        await lim.exigirPermitido("1.1.1.1", "Ana@Correo.cl")
        await lim.registrarFallo("1.1.1.1", "Ana@Correo.cl")
    }
    await assert.rejects(() => lim.exigirPermitido("9.9.9.9", " ana@correo.cl "), (e) => {
        assert.ok(e instanceof TooManyRequestsError)
        assert.equal(e.statusCode, 429)
        assert.equal(e.reintentarEnSegundos, 900)
        assert.match(e.message, /15 minutos/)
        return true
    })
    // otra cuenta desde otra IP sigue pudiendo entrar
    await lim.exigirPermitido("9.9.9.9", "otra@correo.cl")
})

test("login: un acierto limpia los fallos de ese email", async () => {
    const lim = crearLimiteLogin(reloj().ahora, almacenEnMemoria())
    for (let i = 0; i < 4; i++) await lim.registrarFallo("1.1.1.1", "a@a.cl")
    await lim.registrarExito("a@a.cl")
    await lim.registrarFallo("1.1.1.1", "a@a.cl")
    await lim.exigirPermitido("1.1.1.1", "a@a.cl")
})

test("login: 30 fallos desde una IP con emails distintos bloquean la IP", async () => {
    const lim = crearLimiteLogin(reloj().ahora, almacenEnMemoria())
    for (let i = 0; i < 30; i++) await lim.registrarFallo("2.2.2.2", `u${i}@a.cl`)
    await assert.rejects(() => lim.exigirPermitido("2.2.2.2", "nuevo@a.cl"), TooManyRequestsError)
})

test("login: emails vacíos o no texto no rompen el limitador", async () => {
    const lim = crearLimiteLogin(reloj().ahora, almacenEnMemoria())
    await lim.registrarFallo("1.1.1.1", undefined)
    await lim.registrarFallo("1.1.1.1", { x: 1 })
    await lim.exigirPermitido("1.1.1.1", null)
})

// Paquete CB: la regla que también sigue la sentencia SQL del almacén en la base.
test("trasFallo: cuenta en la ventana, reinicia fuera de ella y bloquea al llegar al máximo", () => {
    const reglas = { maxIntentos: 3, ventanaMs: 15 * MIN, bloqueoMs: 10 * MIN }
    let r = trasFallo(null, 0, reglas)
    assert.deepEqual(r, { desde: 0, fallos: 1, bloqueadoHasta: null })
    r = trasFallo(r, MIN, reglas)
    r = trasFallo(r, 2 * MIN, reglas)
    assert.deepEqual(r, { desde: 0, fallos: 3, bloqueadoHasta: 12 * MIN })
    assert.deepEqual(trasFallo(r, 16 * MIN, reglas), { desde: 16 * MIN, fallos: 1, bloqueadoHasta: null })
})
