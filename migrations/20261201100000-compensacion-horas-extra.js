'use strict';

// Paquete AM: compensación de horas extra con días adicionales de feriado (art. 32 inc. 4°, Ley 21.561; Dict. DT
// 199/05). Pacto escrito en el contrato; cada mes se elige cuántas horas extra al 50 % se compensan (1 h = 1,5 h de
// feriado), con tope de 5 días hábiles por anualidad del contrato; se usan con una solicitud de vacaciones de tipo
// «compensacion_he» dentro de los 6 meses siguientes; si no, se pagan como horas extra al valor del mes de origen.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("contratos_trabajo", "pacto_compensacion_he", { type: Sequelize.DATEONLY, allowNull: true })
    await queryInterface.createTable("compensaciones_horas_extra", {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      trabajador_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: "trabajadores", key: "id" }, onDelete: "CASCADE" },
      periodo_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: "periodos_remuneracion", key: "id" }, onDelete: "CASCADE" },
      mes: { type: Sequelize.DATEONLY, allowNull: false },
      horas: { type: Sequelize.DECIMAL(6, 2), allowNull: false },
      minutos_feriado: { type: Sequelize.INTEGER, allowNull: false },
      usuario_registro_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "usuarios", key: "id" }, onDelete: "SET NULL" },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false }
    })
    await queryInterface.addIndex("compensaciones_horas_extra", ["trabajador_id", "periodo_id"], { unique: true, name: "compensaciones_he_trabajador_periodo" })
    // Un valor nuevo de un ENUM no se puede agregar dentro de una transacción en versiones antiguas de PostgreSQL: va solo.
    await queryInterface.sequelize.query(`ALTER TYPE "enum_vacaciones_tipo" ADD VALUE IF NOT EXISTS 'compensacion_he'`)
    await queryInterface.addColumn("vacaciones", "minutos", { type: Sequelize.INTEGER, allowNull: true })
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`DELETE FROM asistencias WHERE vacacion_id IN (SELECT id FROM vacaciones WHERE tipo = 'compensacion_he')`)
    await queryInterface.sequelize.query(`DELETE FROM vacaciones WHERE tipo = 'compensacion_he'`)
    await queryInterface.removeColumn("vacaciones", "minutos")
    // PostgreSQL no permite quitar un valor de un ENUM: 'compensacion_he' queda en el tipo, sin uso.
    await queryInterface.dropTable("compensaciones_horas_extra")
    await queryInterface.removeColumn("contratos_trabajo", "pacto_compensacion_he")
  }
};
