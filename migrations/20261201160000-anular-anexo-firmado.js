'use strict';

// Paquete AS: anular un anexo firmado por error. Queda guardado (con su firma, el motivo, la fecha y quién lo anuló)
// y el contrato vuelve al valor anterior.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("contratos_anexo", "fecha_anulacion", { type: Sequelize.DATEONLY, allowNull: true })
    await queryInterface.addColumn("contratos_anexo", "motivo_anulacion", { type: Sequelize.TEXT, allowNull: true })
    await queryInterface.addColumn("contratos_anexo", "usuario_anulo_id", { type: Sequelize.INTEGER, allowNull: true, references: { model: "usuarios", key: "id" } })
  },

  async down(queryInterface) {
    await queryInterface.removeColumn("contratos_anexo", "usuario_anulo_id")
    await queryInterface.removeColumn("contratos_anexo", "motivo_anulacion")
    await queryInterface.removeColumn("contratos_anexo", "fecha_anulacion")
  }
};
