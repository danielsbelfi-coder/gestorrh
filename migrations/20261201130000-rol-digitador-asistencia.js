'use strict';

// Paquete AO: rol ASISTENCIA («Digitador de asistencia»): solo ingresa asistencia (marcas, libro y turnos de
// conducción), sin aprobar y sin ver el resto de la empresa (sueldos, liquidaciones, contratos...).
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    const ahora = new Date()
    await queryInterface.sequelize.query(`
      INSERT INTO roles (codigo, nombre, "createdAt", "updatedAt")
      SELECT 'ASISTENCIA', 'Digitador de asistencia', :ahora, :ahora
      WHERE NOT EXISTS (SELECT 1 FROM roles WHERE codigo = 'ASISTENCIA')
    `, { replacements: { ahora } })
  },

  async down(queryInterface) {
    const [enUso] = await queryInterface.sequelize.query(`SELECT 1 FROM usuarios_empresas_roles u JOIN roles r ON r.id = u.rol_id WHERE r.codigo = 'ASISTENCIA' LIMIT 1`)
    if (enUso.length > 0) {
      throw new Error("Hay usuarios con el rol ASISTENCIA: quítaselo antes de revertir")
    }
    await queryInterface.sequelize.query(`DELETE FROM roles WHERE codigo = 'ASISTENCIA'`)
  }
};
