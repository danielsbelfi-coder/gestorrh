'use strict';

// Paquete BF: cartas de aviso de término (art. 162). Se guarda el contenido armado, para descargarla igual después,
// y las fechas de entrega al trabajador y de la copia a la Inspección del Trabajo. Una carta se anula, no se borra.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("cartas_aviso", {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      trabajador_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: "trabajadores", key: "id" }, onDelete: "CASCADE" },
      causal: { type: Sequelize.SMALLINT, allowNull: false },
      fecha_carta: { type: Sequelize.DATEONLY, allowNull: false },
      fecha_termino: { type: Sequelize.DATEONLY, allowNull: false },
      medio: { type: Sequelize.ENUM("personal", "certificada"), allowNull: false },
      modalidad_finiquito: { type: Sequelize.ENUM("presencial", "electronica"), allowNull: false },
      aviso_anticipado: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      hechos: { type: Sequelize.TEXT, allowNull: true },
      fuente_montos: { type: Sequelize.STRING(20), allowNull: true },
      total: { type: Sequelize.INTEGER, allowNull: true },
      contenido: { type: Sequelize.JSONB, allowNull: false },
      fecha_entrega: { type: Sequelize.DATEONLY, allowNull: true },
      fecha_copia_inspeccion: { type: Sequelize.DATEONLY, allowNull: true },
      fecha_anulacion: { type: Sequelize.DATEONLY, allowNull: true },
      motivo_anulacion: { type: Sequelize.TEXT, allowNull: true },
      usuario_anulo_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "usuarios", key: "id" } },
      usuario_registro_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: "usuarios", key: "id" } },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false }
    })
    await queryInterface.addIndex("cartas_aviso", ["trabajador_id"])
  },

  async down(queryInterface) {
    await queryInterface.dropTable("cartas_aviso")
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_cartas_aviso_medio"; DROP TYPE IF EXISTS "enum_cartas_aviso_modalidad_finiquito";')
  }
};
