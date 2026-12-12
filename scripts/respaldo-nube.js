// Paquete CA: respaldo de la base de la nube en este computador (fuera de Neon).
//
// Uso (desde la raíz del proyecto):
//   node --env-file=.env.nube scripts/respaldo-nube.js
//
// Solo LEE la base: no cambia nada en la nube. Deja en la carpeta respaldos/ dos archivos:
//   gestorrh-AAAA-MM-DD-HHMM.dump          copia completa (formato de pg_dump, comprimido)
//   gestorrh-AAAA-MM-DD-HHMM.conteo.json   filas de cada tabla al momento del respaldo, para comprobarlo después
// La carpeta respaldos/ está en .gitignore: contiene datos reales y nunca debe subirse a git.
//
// Requiere pg_dump instalado (herramientas de línea de comandos de PostgreSQL), de una versión igual o mayor
// que la de la base.
const { execFileSync } = require("child_process")
const fs = require("fs")
const path = require("path")
const { Client } = require("pg")
const { opcionesSslBaseDatos } = require("../src/shared/ssl_base_datos.js")

const CARPETA = path.join(__dirname, "..", "respaldos")

function faltan(env) {
    return ["DB_HOST", "DB_NAME", "DB_USER", "DB_PASSWORD"].filter((clave) => !env[clave])
}

function marcaDeTiempo(fecha = new Date()) {
    const dos = (n) => String(n).padStart(2, "0")
    return `${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}-${dos(fecha.getDate())}-${dos(fecha.getHours())}${dos(fecha.getMinutes())}`
}

// Versión mayor de un texto como «pg_dump (PostgreSQL) 17.2» o «17.5 (...)».
function versionMayor(texto) {
    const encontrada = String(texto).match(/(\d+)(?:\.\d+)?/)
    return encontrada ? Number(encontrada[1]) : null
}

// Cantidad exacta de filas de cada tabla del esquema public.
async function contarFilas(cliente) {
    const { rows } = await cliente.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename")
    const conteo = {}
    for (const { tablename } of rows) {
        const resultado = await cliente.query(`SELECT count(*)::int AS n FROM "${tablename.replace(/"/g, '""')}"`)
        conteo[tablename] = resultado.rows[0].n
    }
    return conteo
}

// Variables que entienden pg_dump y pg_restore. La contraseña va por variable de entorno: no aparece en la consola.
function entornoPg(env) {
    return {
        ...process.env,
        PGHOST: env.DB_HOST,
        PGPORT: String(env.DB_PORT || 5432),
        PGDATABASE: env.DB_NAME,
        PGUSER: env.DB_USER,
        PGPASSWORD: env.DB_PASSWORD,
        // Conexión cifrada. (Comprobar además el certificado exigiría instalar el de la autoridad en este equipo.)
        PGSSLMODE: env.DB_SSL === "true" ? "require" : "prefer"
    }
}

async function main(env = process.env) {
    const ausentes = faltan(env)
    if (ausentes.length > 0) {
        throw new Error(`Faltan variables: ${ausentes.join(", ")}. ¿Usaste node --env-file=.env.nube?`)
    }

    let versionPgDump
    try {
        versionPgDump = execFileSync("pg_dump", ["--version"], { encoding: "utf8" }).trim()
    } catch {
        throw new Error("No se encontró pg_dump. Instala las herramientas de línea de comandos de PostgreSQL (ver SPEC, paquete CA).")
    }

    const cliente = new Client({
        host: env.DB_HOST, port: Number(env.DB_PORT || 5432), database: env.DB_NAME,
        user: env.DB_USER, password: env.DB_PASSWORD, ssl: opcionesSslBaseDatos(env).ssl
    })
    await cliente.connect()
    let conteo, versionServidor
    try {
        versionServidor = (await cliente.query("SHOW server_version")).rows[0].server_version
        if (versionMayor(versionPgDump) < versionMayor(versionServidor)) {
            throw new Error(`pg_dump es ${versionMayor(versionPgDump)} y la base es ${versionMayor(versionServidor)}: instala pg_dump ${versionMayor(versionServidor)} o mayor.`)
        }
        conteo = await contarFilas(cliente)
    } finally {
        await cliente.end()
    }

    fs.mkdirSync(CARPETA, { recursive: true })
    const nombre = `gestorrh-${marcaDeTiempo()}`
    const archivo = path.join(CARPETA, `${nombre}.dump`)

    console.log(`Base: ${env.DB_NAME} en ${env.DB_HOST} (PostgreSQL ${versionServidor})`)
    console.log(`Usando ${versionPgDump}`)
    console.log("Respaldando…")
    execFileSync("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", "--file", archivo], { env: entornoPg(env), stdio: "inherit" })

    // Comprobación inmediata: el archivo se puede leer y trae los datos de todas las tablas.
    const indice = execFileSync("pg_restore", ["--list", archivo], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    const conDatos = Object.keys(conteo).filter((tabla) => new RegExp(`TABLE DATA public ${tabla} `).test(indice))
    if (conDatos.length !== Object.keys(conteo).length) {
        const sin = Object.keys(conteo).filter((tabla) => !conDatos.includes(tabla))
        throw new Error(`El respaldo no trae los datos de: ${sin.join(", ")}`)
    }

    fs.writeFileSync(path.join(CARPETA, `${nombre}.conteo.json`), JSON.stringify({
        base: env.DB_NAME, servidor: versionServidor, fecha: new Date().toISOString(), tablas: conteo
    }, null, 2))

    const megas = (fs.statSync(archivo).size / 1024 / 1024).toFixed(2)
    const filas = Object.values(conteo).reduce((suma, n) => suma + n, 0)
    console.log(`Listo: respaldos/${nombre}.dump (${megas} MB), ${Object.keys(conteo).length} tablas, ${filas} filas.`)
    console.log(`Para comprobar que se puede restaurar: node --env-file=.env scripts/probar-respaldo.js respaldos/${nombre}.dump`)
}

if (require.main === module) {
    main().catch((error) => {
        console.error("No se pudo respaldar:", error.message)
        process.exit(1)
    })
}

module.exports = { faltan, marcaDeTiempo, versionMayor, contarFilas, entornoPg, main }
