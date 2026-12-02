const { DataTypes } = require("sequelize")
const { sequelize } = require("../shared/database.js")

// Paquete BA: registro de auditoría (ver informes/auditoria.js).
const Auditoria = sequelize.define("Auditoria", {
    empresa_id: { type: DataTypes.INTEGER, allowNull: true },
    usuario_id: { type: DataTypes.INTEGER, allowNull: true },
    metodo: { type: DataTypes.STRING(10), allowNull: false },
    ruta: { type: DataTypes.STRING(300), allowNull: false },
    accion: { type: DataTypes.STRING(150), allowNull: false },
    entidad: { type: DataTypes.STRING(60), allowNull: false },
    entidad_id: { type: DataTypes.INTEGER, allowNull: true },
    trabajador_id: { type: DataTypes.INTEGER, allowNull: true },
    motivo: { type: DataTypes.TEXT, allowNull: true },
    estado_http: { type: DataTypes.INTEGER, allowNull: false }
}, {
    tableName: "auditoria"
})

module.exports = { Auditoria }
