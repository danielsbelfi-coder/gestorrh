// Paquete CA: comprueba que un respaldo se puede restaurar, en la base LOCAL de este computador.
//
// Uso (desde la raíz del proyecto, con el .env local, NO el de la nube):
//   node --env-file=.env scripts/probar-respaldo.js respaldos/gestorrh-AAAA-MM-DD-HHMM.dump
//
// Crea (o reemplaza) una base local aparte llamada gestorrh_prueba_respaldo, restaura ahí el respaldo y compara
// las filas de cada tabla con las que tenía la nube al respaldar (archivo .conteo.json). No toca tu base local
// de trabajo ni la nube: se niega a correr contra un servidor que no sea este computador.
const { execFileSync } = require("child_process")
const fs = require("fs")
const { Client } = require("pg")
const { contarFilas } = require("./respaldo-nube.js")

const BASE_PRUEBA = "gestorrh_prueba_respaldo"
const LOCALES = ["localhost", "127.0.0.1", "::1"]

function esLocal(host) {
    return LOCALES.includes(String(host ?? "localhost").toLowerCase())
}

function diferencias(esperado, obtenido) {
    const tablas = [...new Set([...Object.keys(esperado), ...Object.keys(obtenido)])].sort()
    return tablas
        .filter((tabla) => esperado[tabla] !== obtenido[tabla])
        .map((tabla) => `${tabla}: nube ${esperado[tabla] ?? "—"}, restaurado ${obtenido[tabla] ?? "—"}`)
}

async function main(archivo, env = process.env) {
    if (!archivo || !fs.existsSync(archivo)) {
        throw new Error("Indica el archivo .dump, por ejemplo: respaldos/gestorrh-2026-12-12-1500.dump")
    }
    const archivoConteo = archivo.replace(/\.dump$/, ".conteo.json")
    if (!fs.existsSync(archivoConteo)) {
        throw new Error(`No está ${archivoConteo} (lo crea respaldo-nube.js junto al .dump).`)
    }
    if (!esLocal(env.DB_HOST)) {
        throw new Error(`DB_HOST es ${env.DB_HOST}: esta prueba solo se hace en la base local. Usa --env-file=.env, no .env.nube.`)
    }

    const conexion = (database) => ({
        host: env.DB_HOST || "localhost", port: Number(env.DB_PORT || 5432), database, user: env.DB_USER, password: env.DB_PASSWORD
    })

    const admin = new Client(conexion("postgres"))
    await admin.connect()
    try {
        await admin.query(`DROP DATABASE IF EXISTS ${BASE_PRUEBA}`)
        await admin.query(`CREATE DATABASE ${BASE_PRUEBA}`)
    } finally {
        await admin.end()
    }

    console.log(`Restaurando ${archivo} en la base local ${BASE_PRUEBA}…`)
    execFileSync("pg_restore", ["--no-owner", "--no-privileges", "--exit-on-error", "--dbname", BASE_PRUEBA, archivo], {
        env: { ...process.env, PGHOST: env.DB_HOST || "localhost", PGPORT: String(env.DB_PORT || 5432), PGUSER: env.DB_USER, PGPASSWORD: env.DB_PASSWORD },
        stdio: "inherit"
    })

    const cliente = new Client(conexion(BASE_PRUEBA))
    await cliente.connect()
    let obtenido
    try {
        obtenido = await contarFilas(cliente)
    } finally {
        await cliente.end()
    }

    const esperado = JSON.parse(fs.readFileSync(archivoConteo, "utf8")).tablas
    const distintas = diferencias(esperado, obtenido)
    if (distintas.length > 0) {
        throw new Error(`El respaldo restaurado no coincide:\n  ${distintas.join("\n  ")}`)
    }
    const filas = Object.values(obtenido).reduce((suma, n) => suma + n, 0)
    console.log(`Respaldo comprobado: ${Object.keys(obtenido).length} tablas y ${filas} filas, iguales a la nube al respaldar.`)
    console.log(`La base ${BASE_PRUEBA} queda en tu computador para mirarla; puedes borrarla cuando quieras.`)
}

if (require.main === module) {
    main(process.argv[2]).catch((error) => {
        console.error("La prueba del respaldo falló:", error.message)
        process.exit(1)
    })
}

module.exports = { esLocal, diferencias, main }
