'use strict';

// Paquete CB: los contadores de intentos fallidos (ingreso por email y por IP, código del 2FA) pasan de la memoria del
// servidor a la base: sobreviven a un deploy o reinicio y valen igual con varias instancias.
// Tiempos en milisegundos (como Date.now()). «vence» = cuándo el contador deja de servir y se puede borrar.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("intentos_acceso", {
      clave: { type: Sequelize.STRING(250), primaryKey: true, allowNull: false },
      desde: { type: Sequelize.BIGINT, allowNull: false },
      fallos: { type: Sequelize.INTEGER, allowNull: false },
      bloqueado_hasta: { type: Sequelize.BIGINT, allowNull: true },
      vence: { type: Sequelize.BIGINT, allowNull: false }
    })
    await queryInterface.addIndex("intentos_acceso", ["vence"])
  },

  async down(queryInterface) {
    await queryInterface.dropTable("intentos_acceso")
  }
};
