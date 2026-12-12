'use strict';

// Paquete BY: cartas de amonestación. Cartas tipo por empresa (con campos automáticos) y cartas por trabajador con el
// cuerpo ya armado y editable mientras es borrador; al emitirla queda fija (PDF y Word), con registro de entrega y
// copia a la Inspección del Trabajo opcional.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("plantillas_carta", {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      empresa_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: "empresas", key: "id" }, onDelete: "CASCADE" },
      tipo: { type: Sequelize.STRING(30), allowNull: false, defaultValue: "amonestacion" },
      nombre: { type: Sequelize.STRING(120), allowNull: false },
      asunto: { type: Sequelize.STRING(200), allowNull: false },
      cuerpo: { type: Sequelize.TEXT, allowNull: false },
      copia_inspeccion: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      activa: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      usuario_registro_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "usuarios", key: "id" } },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false }
    })
    await queryInterface.addIndex("plantillas_carta", ["empresa_id", "tipo", "nombre"], { unique: true })

    await queryInterface.createTable("cartas_amonestacion", {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      trabajador_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: "trabajadores", key: "id" }, onDelete: "CASCADE" },
      plantilla_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "plantillas_carta", key: "id" }, onDelete: "SET NULL" },
      fecha: { type: Sequelize.DATEONLY, allowNull: false },
      fecha_hechos: { type: Sequelize.DATEONLY, allowNull: true },
      hechos: { type: Sequelize.TEXT, allowNull: true },
      asunto: { type: Sequelize.STRING(200), allowNull: false },
      cuerpo: { type: Sequelize.TEXT, allowNull: false },
      copia_inspeccion: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      estado: { type: Sequelize.STRING(20), allowNull: false, defaultValue: "borrador" },
      fecha_emision: { type: Sequelize.DATEONLY, allowNull: true },
      entrega: { type: Sequelize.STRING(20), allowNull: true },
      fecha_entrega: { type: Sequelize.DATEONLY, allowNull: true },
      testigo: { type: Sequelize.STRING(150), allowNull: true },
      motivo_anulacion: { type: Sequelize.TEXT, allowNull: true },
      usuario_creo_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "usuarios", key: "id" } },
      usuario_emitio_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "usuarios", key: "id" } },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false }
    })
    await queryInterface.addIndex("cartas_amonestacion", ["trabajador_id"])
  },

  async down(queryInterface) {
    await queryInterface.dropTable("cartas_amonestacion")
    await queryInterface.dropTable("plantillas_carta")
  }
};
