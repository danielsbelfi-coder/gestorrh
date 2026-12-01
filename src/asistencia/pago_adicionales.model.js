const { DataTypes } = require("sequelize")
const { sequelize } = require("../shared/database.js")

// Paquete AN: días adicionales de descanso del D.S. 48 pagados en dinero durante la relación (por acuerdo, Dict. DT
// 601/26). Rebajan el saldo y se pagan en la liquidación del periodo (PAGO_ADICIONALES_DS48).
const PagoDiasAdicionales = sequelize.define("PagoDiasAdicionales", {
    trabajador_id: { type: DataTypes.INTEGER, allowNull: false },
    periodo_id: { type: DataTypes.INTEGER, allowNull: false },
    dias: { type: DataTypes.DECIMAL(5, 2), allowNull: false },
    observaciones: { type: DataTypes.STRING(300), allowNull: true },
    usuario_registro_id: { type: DataTypes.INTEGER, allowNull: true }
}, {
    tableName: "pagos_dias_adicionales",
    name: { singular: "PagoDiasAdicionales", plural: "PagosDiasAdicionales" }
})

module.exports = { PagoDiasAdicionales }
