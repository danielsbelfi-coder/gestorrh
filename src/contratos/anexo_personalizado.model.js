// Paquete BP: plantillas de anexo de la empresa y anexos personalizados de cada contrato
// (ver anexo_personalizado.service.js). No modifican ningún dato del contrato ni cálculos.
const { DataTypes } = require("sequelize")
const { sequelize } = require("../shared/database.js")

const PlantillaAnexo = sequelize.define("PlantillaAnexo", {
    empresa_id: { type: DataTypes.INTEGER, allowNull: false },
    nombre: { type: DataTypes.STRING(120), allowNull: false },
    titulo: { type: DataTypes.STRING(160), allowNull: false },
    // [{ titulo, texto }], con campos automáticos {trabajador}, {cargo}, …
    clausulas: { type: DataTypes.JSONB, allowNull: false },
    adjuntar_siempre: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    activa: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    usuario_registro_id: { type: DataTypes.INTEGER, allowNull: true }
}, { tableName: "plantillas_anexo", name: { singular: "PlantillaAnexo", plural: "PlantillasAnexo" } })

const AnexoPersonalizado = sequelize.define("AnexoPersonalizado", {
    contrato_id: { type: DataTypes.INTEGER, allowNull: false },
    plantilla_id: { type: DataTypes.INTEGER, allowNull: true },
    fecha: { type: DataTypes.DATEONLY, allowNull: false },
    titulo: { type: DataTypes.STRING(160), allowNull: false },
    // [{ titulo, texto }] ya armadas: lo que se firma.
    clausulas: { type: DataTypes.JSONB, allowNull: false },
    estado: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "pendiente" },
    fecha_firma: { type: DataTypes.DATEONLY, allowNull: true },
    motivo_anulacion: { type: DataTypes.TEXT, allowNull: true },
    fecha_anulacion: { type: DataTypes.DATEONLY, allowNull: true },
    usuario_creo_id: { type: DataTypes.INTEGER, allowNull: true },
    usuario_firmo_id: { type: DataTypes.INTEGER, allowNull: true },
    usuario_anulo_id: { type: DataTypes.INTEGER, allowNull: true }
}, { tableName: "anexos_personalizados", name: { singular: "AnexoPersonalizado", plural: "AnexosPersonalizados" } })

module.exports = { PlantillaAnexo, AnexoPersonalizado }
