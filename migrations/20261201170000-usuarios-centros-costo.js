'use strict';

// Paquete AW: centros de costo de un usuario RRHH o digitador. Con al menos uno asignado en una empresa, el usuario
// solo ve a los trabajadores cuyo centro vigente hoy es uno de los suyos (más los postulantes).
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("usuarios_centros_costo", {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      usuario_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: "usuarios", key: "id" }, onDelete: "CASCADE" },
      centro_costo_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: "centros_costo", key: "id" }, onDelete: "CASCADE" },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false }
    })
    await queryInterface.addIndex("usuarios_centros_costo", ["usuario_id", "centro_costo_id"], { unique: true, name: "usuarios_centros_costo_unico" })
  },

  async down(queryInterface) {
    await queryInterface.dropTable("usuarios_centros_costo")
  }
};
