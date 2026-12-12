'use strict';

// Cambio de jornada completo en un solo anexo: si la jornada nueva tiene otras horas semanales o días, el sistema
// crea junto al anexo de jornada los anexos de horas y días (anexos «acompañantes», ligados al principal), que se
// firman, descartan y anulan con él. Así el historial sigue campo por campo (contrato del mes, contrato original).
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("contratos_anexo", "anexo_principal_id", {
      type: Sequelize.INTEGER, allowNull: true, references: { model: "contratos_anexo", key: "id" }, onDelete: "CASCADE"
    })
  },

  async down(queryInterface) {
    await queryInterface.removeColumn("contratos_anexo", "anexo_principal_id")
  }
};
