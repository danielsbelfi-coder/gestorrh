'use strict';

// Paquete BL: logo de cada empresa para sus documentos (contratos, anexos, liquidaciones, finiquitos, cartas de aviso,
// certificados). Tabla aparte, para no cargar la imagen en cada consulta de empresas.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("empresa_logos", {
      empresa_id: { type: Sequelize.INTEGER, primaryKey: true, allowNull: false, references: { model: "empresas", key: "id" }, onDelete: "CASCADE" },
      datos: { type: Sequelize.BLOB, allowNull: false },
      tipo: { type: Sequelize.STRING(4), allowNull: false },
      ancho: { type: Sequelize.INTEGER, allowNull: false },
      alto: { type: Sequelize.INTEGER, allowNull: false },
      usuario_registro_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "usuarios", key: "id" } },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false }
    })
  },

  async down(queryInterface) {
    await queryInterface.dropTable("empresa_logos")
  }
};
