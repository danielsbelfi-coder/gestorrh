// Paquete CG: día de trabajo (trabaja = true) o de descanso (false) programado para un chofer del art. 25.
// Sin fila: día sin programar.
const { DataTypes } = require("sequelize")
const { sequelize } = require("../shared/database.js")

const ProgramacionDia = sequelize.define("ProgramacionDia", {
    trabajador_id: { type: DataTypes.INTEGER, allowNull: false },
    fecha: { type: DataTypes.DATEONLY, allowNull: false },
    trabaja: { type: DataTypes.BOOLEAN, allowNull: false },
    usuario_registro_id: { type: DataTypes.INTEGER, allowNull: true }
}, {
    tableName: "programaciones_dia"
})

module.exports = { ProgramacionDia }
