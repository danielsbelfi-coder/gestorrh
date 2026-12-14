"use strict"

// Paquete CT: el cargo indica si conduce vehículos. En la jornada del art. 25, la cláusula del contrato agrega el límite
// de manejo (5 horas continuas) solo a quien conduce, y las alertas de conducción continua de los turnos son solo para
// choferes. null = sin indicar (se trata como chofer, como hasta ahora); false = no conduce (auxiliar u otro).
module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.addColumn("cargos", "conduce", { type: Sequelize.BOOLEAN, allowNull: true, defaultValue: null })
    },
    async down(queryInterface) {
        await queryInterface.removeColumn("cargos", "conduce")
    }
}
