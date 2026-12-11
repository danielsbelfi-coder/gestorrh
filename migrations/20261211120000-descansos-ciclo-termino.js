'use strict';

// Paquete BR: al término de una relación con jornada del sistema excepcional (art. 38 inc. 7), los días de descanso del
// ciclo en curso que el trabajador ganó con los días trabajados y no alcanzó a gozar se pagan en dinero al valor del
// día ordinario (Ord. DT 2316/39 de 2011), en proporción a su ciclo (7x7: 1 por día; 14x7: 0,5 por día). Criterio de
// Daniel: en la última liquidación, como remuneración imponible y tributable (LRE 2123), igual que los domingos del
// art. 38 bis y los festivos al término.
module.exports = {
  async up(queryInterface) {
    const ahora = new Date()
    await queryInterface.sequelize.query(`
      INSERT INTO conceptos_remuneracion (empresa_id, codigo, nombre, tipo, imponible, tributable, base_gratificacion,
        recargo_hora_extra, calculado_por_sistema, codigo_lre, devengo_diario, activo, "createdAt", "updatedAt")
      SELECT NULL, 'DESCANSOS_CICLO', 'Descansos del ciclo no gozados al término', 'haber', true, true, true, NULL, true, 2123, false, true, :ahora, :ahora
      WHERE NOT EXISTS (SELECT 1 FROM conceptos_remuneracion WHERE empresa_id IS NULL AND codigo = 'DESCANSOS_CICLO')
    `, { replacements: { ahora } })
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      DELETE FROM conceptos_remuneracion WHERE empresa_id IS NULL AND codigo = 'DESCANSOS_CICLO'
        AND NOT EXISTS (SELECT 1 FROM liquidacion_lineas l WHERE l.concepto_id = conceptos_remuneracion.id)
    `)
  }
};
