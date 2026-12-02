'use strict';

// Paquete BB: sueldo pactado por trabajador (líquido o imponible) con el concepto que lo completa. Historial por fecha
// de vigencia; una fila «sin_pactado» lo termina. No va en el contrato.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("sueldos_pactados", {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      trabajador_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: "trabajadores", key: "id" }, onDelete: "CASCADE" },
      tipo: { type: Sequelize.ENUM("liquido", "imponible", "sin_pactado"), allowNull: false },
      monto: { type: Sequelize.DECIMAL(14, 0), allowNull: true },
      concepto_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "conceptos_remuneracion", key: "id" } },
      vigente_desde: { type: Sequelize.DATEONLY, allowNull: false },
      usuario_registro_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "usuarios", key: "id" } },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false }
    })
    await queryInterface.addIndex("sueldos_pactados", ["trabajador_id", "vigente_desde"], { unique: true, name: "sueldos_pactados_trabajador_desde" })
  },

  async down(queryInterface) {
    await queryInterface.dropTable("sueldos_pactados")
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_sueldos_pactados_tipo"')
  }
};
