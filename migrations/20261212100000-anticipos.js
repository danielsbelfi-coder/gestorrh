'use strict';

// Paquete BV: anticipos de remuneración. Cada empresa fija su día de corte; cada trabajador puede tener un monto
// mensual de anticipo fijo. El anticipo del mes = monto ÷ días hasta el corte × días trabajados hasta el corte
// (descontando inasistencias, permisos sin goce, licencias y días fuera del contrato), o un monto ingresado a mano.
// Lo registrado se descuenta solo en la liquidación del mes (concepto ANTICIPO).
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("empresas", "dia_corte_anticipo", { type: Sequelize.SMALLINT, allowNull: true })
    await queryInterface.addColumn("trabajadores", "anticipo_mensual", { type: Sequelize.INTEGER, allowNull: true })
    await queryInterface.createTable("anticipos", {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      empresa_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: "empresas", key: "id" }, onDelete: "CASCADE" },
      trabajador_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: "trabajadores", key: "id" }, onDelete: "CASCADE" },
      anio: { type: Sequelize.SMALLINT, allowNull: false },
      mes: { type: Sequelize.SMALLINT, allowNull: false },
      fecha_corte: { type: Sequelize.DATEONLY, allowNull: false },
      dias_corte: { type: Sequelize.SMALLINT, allowNull: false },
      dias_descontados: { type: Sequelize.SMALLINT, allowNull: false },
      dias_trabajados: { type: Sequelize.SMALLINT, allowNull: false },
      detalle_descuentos: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      monto_mensual: { type: Sequelize.INTEGER, allowNull: true },
      monto_calculado: { type: Sequelize.INTEGER, allowNull: false },
      monto: { type: Sequelize.INTEGER, allowNull: false },
      manual: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      usuario_registro_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "usuarios", key: "id" } },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false }
    })
    await queryInterface.addIndex("anticipos", ["trabajador_id", "anio", "mes"], { unique: true })
    await queryInterface.addIndex("anticipos", ["empresa_id", "anio", "mes"])
  },

  async down(queryInterface) {
    await queryInterface.dropTable("anticipos")
    await queryInterface.removeColumn("trabajadores", "anticipo_mensual")
    await queryInterface.removeColumn("empresas", "dia_corte_anticipo")
  }
};
