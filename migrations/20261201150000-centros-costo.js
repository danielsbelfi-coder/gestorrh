'use strict';

// Paquete AR: centros de costo de la empresa y el historial del centro de cada trabajador (uno a la vez, con fecha
// de vigencia). El mes cuenta para el centro vigente al cierre del mes (o al término, si terminó antes).
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("centros_costo", {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      empresa_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: "empresas", key: "id" }, onDelete: "CASCADE" },
      codigo: { type: Sequelize.STRING(20), allowNull: false },
      nombre: { type: Sequelize.STRING(100), allowNull: false },
      activo: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false }
    })
    await queryInterface.addIndex("centros_costo", ["empresa_id", "codigo"], { unique: true, name: "centros_costo_empresa_codigo" })
    await queryInterface.addIndex("centros_costo", ["empresa_id", "nombre"], { unique: true, name: "centros_costo_empresa_nombre" })

    await queryInterface.createTable("centros_costo_trabajador", {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      trabajador_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: "trabajadores", key: "id" }, onDelete: "CASCADE" },
      // null = sin centro de costo desde esa fecha.
      centro_costo_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "centros_costo", key: "id" } },
      vigente_desde: { type: Sequelize.DATEONLY, allowNull: false },
      usuario_registro_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "usuarios", key: "id" } },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false }
    })
    await queryInterface.addIndex("centros_costo_trabajador", ["trabajador_id", "vigente_desde"], { unique: true, name: "centros_costo_trabajador_desde" })
  },

  async down(queryInterface) {
    await queryInterface.dropTable("centros_costo_trabajador")
    await queryInterface.dropTable("centros_costo")
  }
};
