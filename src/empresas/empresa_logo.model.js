// Paquete BL: logo de la empresa (PNG o JPG), ver shared/logo_empresa.js.
const { DataTypes } = require("sequelize")
const { sequelize } = require("../shared/database.js")

const EmpresaLogo = sequelize.define("EmpresaLogo", {
    empresa_id: { type: DataTypes.INTEGER, primaryKey: true, allowNull: false },
    datos: { type: DataTypes.BLOB, allowNull: false },
    tipo: { type: DataTypes.STRING(4), allowNull: false },
    ancho: { type: DataTypes.INTEGER, allowNull: false },
    alto: { type: DataTypes.INTEGER, allowNull: false },
    usuario_registro_id: { type: DataTypes.INTEGER, allowNull: true }
}, { tableName: "empresa_logos" })

module.exports = { EmpresaLogo }
