const crypto = require("crypto")
const { AppError } = require("../errors.js")

// Paquete CB: lo que queda en el registro de un error inesperado. Nunca el error completo: en los errores de la base
// ese objeto trae la consulta SQL y a veces valores (RUT, montos) que no deben quedar en los registros del hosting.
// Solo el tipo, el código, un mensaje corto, dónde ocurrió (las primeras líneas de la pila, que no traen datos)
// y una referencia que también recibe el usuario, para encontrar el registro si lo reporta.
function resumenDelError(err, req, referencia) {
    const ruta = String(req.originalUrl ?? "").split("?")[0].replace(/\/\d+(?=\/|$)/g, "/:id")
    const codigo = err?.parent?.code ?? err?.code ?? ""
    const esBaseDeDatos = String(err?.name ?? "").startsWith("Sequelize")
    // El mensaje de Postgres describe el problema (columna, tabla, restricción); igual se corta y se le quitan
    // los valores entre comillas o paréntesis que pudiera traer.
    const mensaje = String(err?.message ?? "").replace(/\s+/g, " ").replace(/\(([^)]*)\)=\(([^)]*)\)/g, "($1)=(…)").slice(0, 200)
    const donde = String(err?.stack ?? "").split("\n").slice(1, 4).map((linea) => linea.trim()).join(" | ")
    return `[error ${referencia}] ${req.method} ${ruta} ${err?.name ?? "Error"}${codigo ? ` ${codigo}` : ""}: ${esBaseDeDatos ? mensaje.replace(/"[^"]*"/g, (m) => m.length > 40 ? '"…"' : m) : mensaje} @ ${donde}`
}

function manejarErrores(err, req, res, next) {
    if (err.type === "entity.parse.failed") {
        return res.status(400).json({
            error: "JSON mal formado en el body de la petición"
        })
    }

    if (err instanceof AppError) {
        if (err.reintentarEnSegundos) {
            res.set("Retry-After", String(err.reintentarEnSegundos))
        }
        return res.status(err.statusCode).json({ error: err.message })
    }

    if (err.name === "SequelizeUniqueConstraintError") {
        return res.status(409).json({ error: "Ya existe un registro con esos datos" })
    }

    if (err.name === "SequelizeValidationError") {
        const campos = err.errors.map((e) => e.path).join(", ")
        return res.status(400).json({ error: `Faltan datos obligatorios o tienen un formato inválido: ${campos}` })
    }
    if (err.name === "SequelizeForeignKeyConstraintError") {
        return res.status(400).json({ error: "Uno de los registros relacionados no existe" })
    }
    // Paquete CB: red de seguridad. Un número inválido que llegó a la consulta como NaN (Postgres lo lee como una
    // columna «nan» que no existe) es un dato mal enviado, no una falla del servidor.
    if (err.name === "SequelizeDatabaseError" && err.parent?.code === "42703" && /column "nan" does not exist/i.test(err.parent?.message ?? "")) {
        return res.status(400).json({ error: "Falta un dato o no es un número válido" })
    }
    if (err.name === "SequelizeDatabaseError" && err.parent?.code?.startsWith("22")) {
        return res.status(400).json({ error: "Alguno de los datos enviados tiene un valor no permitido" })
    }

    const referencia = crypto.randomBytes(4).toString("hex")
    console.error(resumenDelError(err, req, referencia))
    res.status(500).json({
        error: `Error interno del servidor (referencia ${referencia})`,
        referencia
    })
}

module.exports = manejarErrores
module.exports.resumenDelError = resumenDelError