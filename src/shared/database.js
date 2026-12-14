require("dotenv").config()
const Sequelize = require("sequelize")

const { opcionesSslBaseDatos } = require("./ssl_base_datos.js")

// En la nube la base de datos administrada exige conexión cifrada: DB_SSL=true la activa y comprueba el certificado.
const opcionesSsl = opcionesSslBaseDatos(process.env)

const sequelize = new Sequelize(
    process.env.DB_NAME,
    process.env.DB_USER,
    process.env.DB_PASSWORD,
    {
        host: process.env.DB_HOST,
        port: process.env.DB_PORT || 5432,
        dialect: process.env.DB_DIALECT,
        dialectOptions: opcionesSsl,
        logging: false,
        // Paquete CS: hasta 10 conexiones a la vez (antes 5, el valor por omisión), para las pantallas que calculan
        // varios trabajadores en paralelo.
        pool: { max: Number(process.env.DB_POOL_MAX ?? 10), min: 0, acquire: 60000, idle: 10000 }
    }

)

async function testConnection() {
    try {
        await sequelize.authenticate()

        console.log("autencificacion correcta")
    } catch (error) {
        console.log(error.message)
    }
}

module.exports = {
    sequelize,
    testConnection
}
