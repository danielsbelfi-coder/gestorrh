'use strict';

// Paquete CG: días de trabajo y descanso programados de los choferes del art. 25 (sin horario: solo qué días viene).
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("programaciones_dia", {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      trabajador_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: "trabajadores", key: "id" }, onDelete: "CASCADE" },
      fecha: { type: Sequelize.DATEONLY, allowNull: false },
      trabaja: { type: Sequelize.BOOLEAN, allowNull: false },
      usuario_registro_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "usuarios", key: "id" } },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false }
    })
    await queryInterface.addIndex("programaciones_dia", ["trabajador_id", "fecha"], { unique: true })
  },

  async down(queryInterface) {
    await queryInterface.dropTable("programaciones_dia")
  }
};
