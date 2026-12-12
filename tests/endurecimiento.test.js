// Paquete CB: identificadores numéricos y registro de errores sin datos.
const test = require("node:test")
const assert = require("node:assert/strict")
const { enteroPositivo } = require("../src/shared/ids.js")
const manejarErrores = require("../src/shared/middlewares/error.middleware.js")
const { resumenDelError } = manejarErrores

test("enteroPositivo acepta enteros positivos y rechaza lo demás con 400", () => {
    assert.equal(enteroPositivo("15"), 15)
    assert.equal(enteroPositivo(7), 7)
    assert.equal(enteroPositivo(" 42 "), 42)
    for (const malo of [undefined, null, "", "0", "-3", "1.5", "abc", "12abc", "NaN", "99999999999", "2147483648"]) {
        assert.throws(() => enteroPositivo(malo, "el trabajador"), (e) => e.statusCode === 400 && /el trabajador/.test(e.message), String(malo))
    }
})

function respuesta() {
    const r = { estado: null, cuerpo: null, cabeceras: {} }
    r.status = (s) => { r.estado = s; return r }
    r.json = (c) => { r.cuerpo = c; return r }
    r.set = (k, v) => { r.cabeceras[k] = v }
    return r
}

test("un NaN que llegó a la base responde 400, no 500", () => {
    const err = new Error('column "nan" does not exist')
    err.name = "SequelizeDatabaseError"; err.parent = { code: "42703", message: 'column "nan" does not exist' }
    const res = respuesta()
    manejarErrores(err, { method: "GET", originalUrl: "/api/x" }, res, () => {})
    assert.equal(res.estado, 400)
})

test("el registro de un error inesperado no trae la consulta ni los valores", () => {
    const err = new Error('duplicate key value violates unique constraint "personas_rut" Key (rut, dv)=(12345678, 9) already exists.')
    err.name = "SequelizeDatabaseError"; err.parent = { code: "23505" }
    err.sql = "INSERT INTO personas (rut, sueldo) VALUES ('12345678', 950000)"
    const linea = resumenDelError(err, { method: "POST", originalUrl: "/api/personas/15/cargas/3?rut=12345678" }, "a1b2c3d4")
    assert.match(linea, /^\[error a1b2c3d4\] POST \/api\/personas\/:id\/cargas\/:id SequelizeDatabaseError 23505: /)
    assert.doesNotMatch(linea, /12345678|950000|INSERT/)
})

test("un error 500 se registra resumido y la respuesta trae la referencia", () => {
    const original = console.error
    const registradas = []
    console.error = (...x) => registradas.push(x)
    try {
        const err = new Error("algo falló"); err.sql = "SELECT * FROM personas WHERE rut = '11111111'"
        const res = respuesta()
        manejarErrores(err, { method: "GET", originalUrl: "/api/personas" }, res, () => {})
        assert.equal(res.estado, 500)
        assert.match(res.cuerpo.referencia, /^[0-9a-f]{8}$/)
        assert.match(res.cuerpo.error, new RegExp(res.cuerpo.referencia))
        assert.equal(registradas.length, 1)
        assert.equal(typeof registradas[0][0], "string")
        assert.doesNotMatch(registradas[0][0], /11111111|SELECT/)
    } finally {
        console.error = original
    }
})
