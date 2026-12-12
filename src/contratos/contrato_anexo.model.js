const { DataTypes } = require("sequelize")
const { sequelize } = require("../shared/database.js")

const ContratoAnexo = sequelize.define("ContratoAnexo", {
    contrato_id: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    fecha_vigencia: {
        type: DataTypes.DATEONLY,
        allowNull: false
    },
    campo_modificado: {
        type: DataTypes.STRING,
        allowNull: false
    },
    // TEXT: el anexo de sucursal guarda sucursal, lugar y comuna juntos (ver anexo_sucursal.js).
    valor_anterior: {
        type: DataTypes.TEXT,
        allowNull: true
    },
    valor_nuevo: {
        type: DataTypes.TEXT,
        allowNull: false
    },
    motivo: {
        type: DataTypes.TEXT,
        allowNull: false
    },
    estado_firma: {
        type: DataTypes.ENUM("pendiente", "firmado", "rechazado"),
        defaultValue: "pendiente"
    },
    fecha_firma: {
        type: DataTypes.DATEONLY,
        allowNull: true
    },
    usuario_creo_id: {
        type: DataTypes.INTEGER,
        allowNull: false,
    },
    usuario_firmo_id: {
        type: DataTypes.INTEGER,
        allowNull: true
    },
    // Paquete AS: anexo firmado anulado por error (conserva su firma para que conste).
    fecha_anulacion: { type: DataTypes.DATEONLY, allowNull: true },
    motivo_anulacion: { type: DataTypes.TEXT, allowNull: true },
    usuario_anulo_id: { type: DataTypes.INTEGER, allowNull: true },
    // Anexo de horas o días que acompaña a un cambio de jornada (se firma, descarta y anula con el principal).
    anexo_principal_id: { type: DataTypes.INTEGER, allowNull: true }
}, {
    tableName: "contratos_anexo",
    // Paquete AS: un anexo anulado no existe para ningún cálculo (contrato del mes, libro, Previred, LRE,
    // finiquito, documento original...). Solo la lista de anexos y su PDF lo leen, con ContratoAnexo.unscoped().
    defaultScope: { where: { fecha_anulacion: null } }
}
)

module.exports = {
    ContratoAnexo
}