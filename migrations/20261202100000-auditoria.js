'use strict';

// Paquete BA: registro de auditoría. Desde ahora, cada acción que cambia datos (crear, aprobar, firmar, emitir,
// pagar, anular, eliminar...) queda con quién, cuándo, en qué empresa y sobre qué. No guarda los datos enviados,
// solo el motivo cuando lo hay.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("auditoria", {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      empresa_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "empresas", key: "id" }, onDelete: "CASCADE" },
      usuario_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "usuarios", key: "id" }, onDelete: "SET NULL" },
      metodo: { type: Sequelize.STRING(10), allowNull: false },
      ruta: { type: Sequelize.STRING(300), allowNull: false },
      accion: { type: Sequelize.STRING(150), allowNull: false },
      entidad: { type: Sequelize.STRING(60), allowNull: false },
      entidad_id: { type: Sequelize.INTEGER, allowNull: true },
      trabajador_id: { type: Sequelize.INTEGER, allowNull: true },
      motivo: { type: Sequelize.TEXT, allowNull: true },
      estado_http: { type: Sequelize.INTEGER, allowNull: false },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false }
    })
    await queryInterface.addIndex("auditoria", ["empresa_id", "createdAt"], { name: "auditoria_empresa_fecha" })
  },

  async down(queryInterface) {
    await queryInterface.dropTable("auditoria")
  }
};
