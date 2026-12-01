'use strict';

// Paquete AL: días adicionales de descanso de los sistemas excepcionales (D.S. 48 de 2023, arts. 7 y 17; Dict. DT
// 601/26). La resolución indica cuántos al año («Días adicionales feriado»); se ganan por período de vacaciones en
// proporción al tiempo con esa jornada, se usan con una solicitud de vacaciones de tipo «adicional» y al término se
// pagan como el feriado (art. 73), en la indemnización por feriado (LRE 2313).
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("jornadas", "dias_adicionales_feriado", { type: Sequelize.DECIMAL(5, 2), allowNull: true })
    await queryInterface.addColumn("vacaciones", "tipo", { type: Sequelize.ENUM("legal", "adicional"), allowNull: false, defaultValue: "legal" })
    await queryInterface.addColumn("finiquitos", "monto_adicionales_ds48", { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 })
  },

  async down(queryInterface) {
    await queryInterface.removeColumn("finiquitos", "monto_adicionales_ds48")
    await queryInterface.removeColumn("vacaciones", "tipo")
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_vacaciones_tipo"')
    await queryInterface.removeColumn("jornadas", "dias_adicionales_feriado")
  }
};
