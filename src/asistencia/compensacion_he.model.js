const { DataTypes } = require("sequelize")
const { sequelize } = require("../shared/database.js")

// Horas extra al 50 % de un mes que se compensan con días adicionales de feriado (art. 32 inc. 4°, paquete AM): no se
// pagan en el mes; dan minutos_feriado = horas × 1,5 × 60. Una por trabajador y periodo.
const CompensacionHorasExtra = sequelize.define("CompensacionHorasExtra", {
    trabajador_id: { type: DataTypes.INTEGER, allowNull: false },
    periodo_id: { type: DataTypes.INTEGER, allowNull: false },
    mes: { type: DataTypes.DATEONLY, allowNull: false },
    horas: { type: DataTypes.DECIMAL(6, 2), allowNull: false },
    minutos_feriado: { type: DataTypes.INTEGER, allowNull: false },
    usuario_registro_id: { type: DataTypes.INTEGER, allowNull: true }
}, {
    tableName: "compensaciones_horas_extra",
    name: { singular: "CompensacionHorasExtra", plural: "CompensacionesHorasExtra" }
})

module.exports = { CompensacionHorasExtra }
