'use strict';

// Paquete BO: programación de turnos por trabajador. En una jornada por ciclo (excepcional, bisemanal, rotativa,
// promedio) cada trabajador tiene su propio día 1 del ciclo, que la empresa puede cambiar desde una fecha. La fecha
// de inicio de la jornada pasa a ser opcional (solo referencia).
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("programaciones_turno", {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      trabajador_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: "trabajadores", key: "id" }, onDelete: "CASCADE" },
      vigente_desde: { type: Sequelize.DATEONLY, allowNull: false },
      inicio_ciclo: { type: Sequelize.DATEONLY, allowNull: false },
      observacion: { type: Sequelize.STRING(200), allowNull: true },
      usuario_registro_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "usuarios", key: "id" } },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false }
    })
    await queryInterface.addIndex("programaciones_turno", ["trabajador_id", "vigente_desde"], { unique: true })
  },

  async down(queryInterface) {
    await queryInterface.dropTable("programaciones_turno")
  }
};
