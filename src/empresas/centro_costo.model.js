const { DataTypes } = require("sequelize")
const { sequelize } = require("../shared/database.js")

// Paquete AR: centro de costo de la empresa (código y nombre únicos en la empresa).
const CentroCosto = sequelize.define("CentroCosto", {
    empresa_id: { type: DataTypes.INTEGER, allowNull: false },
    codigo: { type: DataTypes.STRING(20), allowNull: false },
    nombre: { type: DataTypes.STRING(100), allowNull: false },
    activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, {
    tableName: "centros_costo"
})

// Historial del centro de cada trabajador: desde vigente_desde rige centro_costo_id (null = sin centro).
const CentroCostoTrabajador = sequelize.define("CentroCostoTrabajador", {
    trabajador_id: { type: DataTypes.INTEGER, allowNull: false },
    centro_costo_id: { type: DataTypes.INTEGER, allowNull: true },
    vigente_desde: { type: DataTypes.DATEONLY, allowNull: false },
    usuario_registro_id: { type: DataTypes.INTEGER, allowNull: true }
}, {
    tableName: "centros_costo_trabajador"
})

// Paquete AW: centros de costo a los que está limitado un usuario RRHH o digitador.
const UsuarioCentroCosto = sequelize.define("UsuarioCentroCosto", {
    usuario_id: { type: DataTypes.INTEGER, allowNull: false },
    centro_costo_id: { type: DataTypes.INTEGER, allowNull: false }
}, {
    tableName: "usuarios_centros_costo"
})

module.exports = { CentroCosto, CentroCostoTrabajador, UsuarioCentroCosto }
