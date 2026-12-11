'use strict';

// Paquete BP: anexos personalizados. Cada empresa guarda plantillas de cláusulas propias (funciones, obligaciones,
// prohibiciones, etc.) con campos automáticos; el anexo de un contrato guarda el texto ya armado (lo que se firma) y
// no cambia ningún dato del contrato ni ningún cálculo. El contrato del sistema queda igual.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("plantillas_anexo", {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      empresa_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: "empresas", key: "id" }, onDelete: "CASCADE" },
      nombre: { type: Sequelize.STRING(120), allowNull: false },
      titulo: { type: Sequelize.STRING(160), allowNull: false },
      clausulas: { type: Sequelize.JSONB, allowNull: false },
      adjuntar_siempre: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      activa: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      usuario_registro_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "usuarios", key: "id" } },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false }
    })
    await queryInterface.addIndex("plantillas_anexo", ["empresa_id", "nombre"], { unique: true })

    await queryInterface.createTable("anexos_personalizados", {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      contrato_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: "contratos_trabajo", key: "id" }, onDelete: "CASCADE" },
      plantilla_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "plantillas_anexo", key: "id" }, onDelete: "SET NULL" },
      fecha: { type: Sequelize.DATEONLY, allowNull: false },
      titulo: { type: Sequelize.STRING(160), allowNull: false },
      clausulas: { type: Sequelize.JSONB, allowNull: false },
      estado: { type: Sequelize.STRING(20), allowNull: false, defaultValue: "pendiente" },
      fecha_firma: { type: Sequelize.DATEONLY, allowNull: true },
      motivo_anulacion: { type: Sequelize.TEXT, allowNull: true },
      fecha_anulacion: { type: Sequelize.DATEONLY, allowNull: true },
      usuario_creo_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "usuarios", key: "id" } },
      usuario_firmo_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "usuarios", key: "id" } },
      usuario_anulo_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "usuarios", key: "id" } },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false }
    })
    await queryInterface.addIndex("anexos_personalizados", ["contrato_id"])
  },

  async down(queryInterface) {
    await queryInterface.dropTable("anexos_personalizados")
    await queryInterface.dropTable("plantillas_anexo")
  }
};
