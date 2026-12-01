'use strict';

// Paquete AQ: rol privado. Un contrato marcado como rol privado deja al trabajador visible solo para ADMIN y
// JEFE_RRHH (RRHH y el digitador siguen registrando su asistencia).
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("contratos_trabajo", "rol_privado", {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false
    })
  },

  async down(queryInterface) {
    await queryInterface.removeColumn("contratos_trabajo", "rol_privado")
  }
};
