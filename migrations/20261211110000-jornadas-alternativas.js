'use strict';

// Paquete BQ: jornadas alternativas pactadas. El contrato (o un anexo firmado) puede incluir otras distribuciones de
// jornada de igual duración semanal; la programación de turnos indica desde qué fecha rige cuál. La empresa fija con
// cuántos días de anticipación se informa un cambio (advertencia, no bloqueo).
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("contratos_trabajo", "jornadas_alternativas", { type: Sequelize.JSONB, allowNull: false, defaultValue: [] })
    await queryInterface.addColumn("programaciones_turno", "jornada_id", { type: Sequelize.INTEGER, allowNull: true, references: { model: "jornadas", key: "id" } })
    await queryInterface.changeColumn("programaciones_turno", "inicio_ciclo", { type: Sequelize.DATEONLY, allowNull: true })
    await queryInterface.addColumn("empresas", "dias_aviso_turnos", { type: Sequelize.INTEGER, allowNull: false, defaultValue: 7 })
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.removeColumn("empresas", "dias_aviso_turnos")
    await queryInterface.sequelize.query("DELETE FROM programaciones_turno WHERE inicio_ciclo IS NULL")
    await queryInterface.changeColumn("programaciones_turno", "inicio_ciclo", { type: Sequelize.DATEONLY, allowNull: false })
    await queryInterface.removeColumn("programaciones_turno", "jornada_id")
    await queryInterface.removeColumn("contratos_trabajo", "jornadas_alternativas")
  }
};
