'use strict';

// Paquete CC: cada cuenta decide si exige la verificación en dos pasos a todos sus usuarios (hallazgo 4 de la
// auditoría). Sin exigirla, solo los administradores de cuenta y el personal de la plataforma están obligados.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("cuentas", "exigir_2fa", { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false })
  },

  async down(queryInterface) {
    await queryInterface.removeColumn("cuentas", "exigir_2fa")
  }
};
