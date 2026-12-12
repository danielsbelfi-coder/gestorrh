// Paquete CA: partes puras de los scripts de respaldo.
const test = require("node:test")
const assert = require("node:assert/strict")
const { faltan, marcaDeTiempo, versionMayor, entornoPg } = require("../scripts/respaldo-nube.js")
const { esLocal, diferencias } = require("../scripts/probar-respaldo.js")

test("versión mayor de pg_dump y del servidor", () => {
    assert.equal(versionMayor("pg_dump (PostgreSQL) 17.2"), 17)
    assert.equal(versionMayor("16.15 (Ubuntu 16.15-0ubuntu0.24.04.1)"), 16)
    assert.equal(versionMayor("sin número"), null)
})

test("nombre del respaldo con fecha y hora local", () => {
    assert.equal(marcaDeTiempo(new Date(2026, 11, 12, 9, 5)), "2026-12-12-0905")
})

test("variables que faltan para respaldar", () => {
    assert.deepEqual(faltan({}), ["DB_HOST", "DB_NAME", "DB_USER", "DB_PASSWORD"])
    assert.deepEqual(faltan({ DB_HOST: "h", DB_NAME: "n", DB_USER: "u", DB_PASSWORD: "p" }), [])
})

test("la conexión a la nube va cifrada y la contraseña por variable de entorno", () => {
    const env = entornoPg({ DB_HOST: "ep.neon.tech", DB_NAME: "n", DB_USER: "u", DB_PASSWORD: "secreta", DB_SSL: "true" })
    assert.equal(env.PGSSLMODE, "require")
    assert.equal(env.PGPASSWORD, "secreta")
    assert.equal(env.PGPORT, "5432")
})

test("la prueba de restauración solo corre en este computador", () => {
    assert.equal(esLocal("localhost"), true)
    assert.equal(esLocal("127.0.0.1"), true)
    assert.equal(esLocal(undefined), true)
    assert.equal(esLocal("ep-algo.neon.tech"), false)
})

test("diferencias de filas entre la nube y lo restaurado", () => {
    assert.deepEqual(diferencias({ a: 1, b: 2 }, { a: 1, b: 2 }), [])
    assert.deepEqual(diferencias({ a: 1, b: 2 }, { a: 1, b: 3, c: 0 }), ["b: nube 2, restaurado 3", "c: nube —, restaurado 0"])
})
