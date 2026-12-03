// Paquete BF: carta de aviso de término registrada. Ver armar_carta_aviso.js y carta_aviso.service.js.
const { DataTypes } = require("sequelize")
const { sequelize } = require("../shared/database.js")

const CartaAviso = sequelize.define("CartaAviso", {
    trabajador_id: { type: DataTypes.INTEGER, allowNull: false },
    causal: { type: DataTypes.SMALLINT, allowNull: false },
    fecha_carta: { type: DataTypes.DATEONLY, allowNull: false },
    fecha_termino: { type: DataTypes.DATEONLY, allowNull: false },
    medio: { type: DataTypes.ENUM("personal", "certificada"), allowNull: false },
    modalidad_finiquito: { type: DataTypes.ENUM("presencial", "electronica"), allowNull: false },
    aviso_anticipado: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    hechos: { type: DataTypes.TEXT, allowNull: true },
    // "finiquito" (montos del finiquito calculado) o "estimado" (calculados a la fecha de término sin finiquito).
    fuente_montos: { type: DataTypes.STRING(20), allowNull: true },
    total: { type: DataTypes.INTEGER, allowNull: true },
    contenido: { type: DataTypes.JSONB, allowNull: false },
    fecha_entrega: { type: DataTypes.DATEONLY, allowNull: true },
    fecha_copia_inspeccion: { type: DataTypes.DATEONLY, allowNull: true },
    fecha_anulacion: { type: DataTypes.DATEONLY, allowNull: true },
    motivo_anulacion: { type: DataTypes.TEXT, allowNull: true },
    usuario_anulo_id: { type: DataTypes.INTEGER, allowNull: true },
    usuario_registro_id: { type: DataTypes.INTEGER, allowNull: false }
}, {
    tableName: "cartas_aviso",
    name: { singular: "CartaAviso", plural: "CartasAviso" }
})

module.exports = { CartaAviso }
