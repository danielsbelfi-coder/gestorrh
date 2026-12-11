// Paquete BO: día 1 del ciclo de un trabajador desde una fecha (ver programacion_turno.service.js).
const { DataTypes } = require("sequelize")
const { sequelize } = require("../shared/database.js")

const ProgramacionTurno = sequelize.define("ProgramacionTurno", {
    trabajador_id: { type: DataTypes.INTEGER, allowNull: false },
    vigente_desde: { type: DataTypes.DATEONLY, allowNull: false },
    // Paquete BQ: jornada que rige desde la fecha (una de las pactadas en el contrato); null = la del contrato.
    jornada_id: { type: DataTypes.INTEGER, allowNull: true },
    inicio_ciclo: { type: DataTypes.DATEONLY, allowNull: true },
    observacion: { type: DataTypes.STRING(200), allowNull: true },
    usuario_registro_id: { type: DataTypes.INTEGER, allowNull: true }
}, { tableName: "programaciones_turno", name: { singular: "ProgramacionTurno", plural: "ProgramacionesTurno" } })

module.exports = { ProgramacionTurno }
