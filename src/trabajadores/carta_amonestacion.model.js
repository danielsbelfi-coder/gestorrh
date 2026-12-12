// Paquete BY: cartas tipo de la empresa y cartas de amonestación de cada trabajador. Ver carta_amonestacion.service.js.
const { DataTypes } = require("sequelize")
const { sequelize } = require("../shared/database.js")

const PlantillaCarta = sequelize.define("PlantillaCarta", {
    empresa_id: { type: DataTypes.INTEGER, allowNull: false },
    tipo: { type: DataTypes.STRING(30), allowNull: false, defaultValue: "amonestacion" },
    nombre: { type: DataTypes.STRING(120), allowNull: false },
    asunto: { type: DataTypes.STRING(200), allowNull: false },
    cuerpo: { type: DataTypes.TEXT, allowNull: false },
    copia_inspeccion: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    activa: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    usuario_registro_id: { type: DataTypes.INTEGER, allowNull: true }
}, { tableName: "plantillas_carta", name: { singular: "PlantillaCarta", plural: "PlantillasCarta" } })

const CartaAmonestacion = sequelize.define("CartaAmonestacion", {
    trabajador_id: { type: DataTypes.INTEGER, allowNull: false },
    plantilla_id: { type: DataTypes.INTEGER, allowNull: true },
    fecha: { type: DataTypes.DATEONLY, allowNull: false },
    fecha_hechos: { type: DataTypes.DATEONLY, allowNull: true },
    hechos: { type: DataTypes.TEXT, allowNull: true },
    asunto: { type: DataTypes.STRING(200), allowNull: false },
    cuerpo: { type: DataTypes.TEXT, allowNull: false },
    copia_inspeccion: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    // borrador → emitida → (anulada). entrega: firmada | se_nego | correo | null.
    estado: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "borrador" },
    fecha_emision: { type: DataTypes.DATEONLY, allowNull: true },
    entrega: { type: DataTypes.STRING(20), allowNull: true },
    fecha_entrega: { type: DataTypes.DATEONLY, allowNull: true },
    testigo: { type: DataTypes.STRING(150), allowNull: true },
    motivo_anulacion: { type: DataTypes.TEXT, allowNull: true },
    usuario_creo_id: { type: DataTypes.INTEGER, allowNull: true },
    usuario_emitio_id: { type: DataTypes.INTEGER, allowNull: true }
}, { tableName: "cartas_amonestacion", name: { singular: "CartaAmonestacion", plural: "CartasAmonestacion" } })

module.exports = { PlantillaCarta, CartaAmonestacion }
