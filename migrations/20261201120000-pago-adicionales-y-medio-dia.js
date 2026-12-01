'use strict';

// Paquete AN:
// - Pago en dinero de días adicionales del D.S. 48 durante la relación (por acuerdo, Dict. DT 601/26): tabla
//   pagos_dias_adicionales y concepto común PAGO_ADICIONALES_DS48 (no imponible ni tributable, LRE 2313; criterio de
//   Daniel, 01-12-2026).
// - Medio día de feriado por horas extra compensadas (art. 32 inc. 4°): vacaciones.medio_dia.
// - Horas extra al 100 % compensadas (1 h = 2 h de feriado): compensaciones_horas_extra.horas_100.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("pagos_dias_adicionales", {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      trabajador_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: "trabajadores", key: "id" }, onDelete: "CASCADE" },
      periodo_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: "periodos_remuneracion", key: "id" }, onDelete: "CASCADE" },
      dias: { type: Sequelize.DECIMAL(5, 2), allowNull: false },
      observaciones: { type: Sequelize.STRING(300), allowNull: true },
      usuario_registro_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: "usuarios", key: "id" }, onDelete: "SET NULL" },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false }
    })
    await queryInterface.addIndex("pagos_dias_adicionales", ["trabajador_id", "periodo_id"], { unique: true, name: "pagos_adicionales_trabajador_periodo" })
    const ahora = new Date()
    await queryInterface.sequelize.query(`
      INSERT INTO conceptos_remuneracion (empresa_id, codigo, nombre, tipo, imponible, tributable, base_gratificacion,
        recargo_hora_extra, calculado_por_sistema, codigo_lre, devengo_diario, activo, "createdAt", "updatedAt")
      SELECT NULL, 'PAGO_ADICIONALES_DS48', 'Compensación en dinero de días adicionales de descanso (D.S. 48)', 'haber', false, false, false, NULL, true, 2313, false, true, :ahora, :ahora
      WHERE NOT EXISTS (SELECT 1 FROM conceptos_remuneracion WHERE empresa_id IS NULL AND codigo = 'PAGO_ADICIONALES_DS48')
    `, { replacements: { ahora } })
    await queryInterface.addColumn("vacaciones", "medio_dia", { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false })
    await queryInterface.addColumn("compensaciones_horas_extra", "horas_100", { type: Sequelize.DECIMAL(6, 2), allowNull: false, defaultValue: 0 })
  },

  async down(queryInterface) {
    await queryInterface.removeColumn("compensaciones_horas_extra", "horas_100")
    await queryInterface.removeColumn("vacaciones", "medio_dia")
    await queryInterface.sequelize.query(`
      DELETE FROM conceptos_remuneracion WHERE empresa_id IS NULL AND codigo = 'PAGO_ADICIONALES_DS48'
        AND NOT EXISTS (SELECT 1 FROM liquidacion_lineas l WHERE l.concepto_id = conceptos_remuneracion.id)
    `)
    await queryInterface.dropTable("pagos_dias_adicionales")
  }
};
