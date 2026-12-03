'use strict';

// Paquete BE: días de anticipación con que se avisan los plazos por vencer (plazo fijo, fin de licencia y de
// vacaciones, plazo del finiquito) en Pendientes e Inicio. Por empresa, 5 por defecto.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("empresas", "dias_aviso_plazos", { type: Sequelize.INTEGER, allowNull: false, defaultValue: 5 })
  },

  async down(queryInterface) {
    await queryInterface.removeColumn("empresas", "dias_aviso_plazos")
  }
};
