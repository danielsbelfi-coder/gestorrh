const { DataTypes } = require("sequelize")
const { sequelize } = require("../shared/database.js")

// Paquete BB: sueldo pactado por trabajador (ver sueldo_pactado.js).
const SueldoPactado = sequelize.define("SueldoPactado", {
    trabajador_id: { type: DataTypes.INTEGER, allowNull: false },
    tipo: { type: DataTypes.ENUM("liquido", "imponible", "sin_pactado"), allowNull: false },
    monto: { type: DataTypes.DECIMAL(14, 0), allowNull: true },
    concepto_id: { type: DataTypes.INTEGER, allowNull: true },
    vigente_desde: { type: DataTypes.DATEONLY, allowNull: false },
    usuario_registro_id: { type: DataTypes.INTEGER, allowNull: true }
}, {
    tableName: "sueldos_pactados"
})

module.exports = { SueldoPactado }
