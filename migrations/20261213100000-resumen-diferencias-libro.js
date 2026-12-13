'use strict';

// Paquete CH: un resumen aprobado que ya no coincide con el libro guarda en qué difiere (lo detecta «Generar desde la
// asistencia»), para encontrarlo con un filtro. Se borra al desaprobarlo o al volver a generarlo.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("resumenes_asistencia", "diferencias_libro", { type: Sequelize.JSONB, allowNull: true })
  },

  async down(queryInterface) {
    await queryInterface.removeColumn("resumenes_asistencia", "diferencias_libro")
  }
};
