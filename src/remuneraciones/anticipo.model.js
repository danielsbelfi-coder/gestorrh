// Paquete BV: anticipo registrado de un trabajador en un mes (se descuenta en su liquidación). Ver anticipo.service.js.
const { DataTypes } = require("sequelize")
const { sequelize } = require("../shared/database.js")

const Anticipo = sequelize.define("Anticipo", {
    empresa_id: { type: DataTypes.INTEGER, allowNull: false },
    trabajador_id: { type: DataTypes.INTEGER, allowNull: false },
    anio: { type: DataTypes.SMALLINT, allowNull: false },
    mes: { type: DataTypes.SMALLINT, allowNull: false },
    fecha_corte: { type: DataTypes.DATEONLY, allowNull: false },
    dias_corte: { type: DataTypes.SMALLINT, allowNull: false },
    dias_descontados: { type: DataTypes.SMALLINT, allowNull: false },
    dias_trabajados: { type: DataTypes.SMALLINT, allowNull: false },
    detalle_descuentos: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
    monto_mensual: { type: DataTypes.INTEGER, allowNull: true },
    monto_calculado: { type: DataTypes.INTEGER, allowNull: false },
    monto: { type: DataTypes.INTEGER, allowNull: false },
    manual: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    usuario_registro_id: { type: DataTypes.INTEGER, allowNull: true }
}, { tableName: "anticipos", name: { singular: "Anticipo", plural: "Anticipos" } })

module.exports = { Anticipo }
