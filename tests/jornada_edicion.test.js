// Paquete BU: al editar una jornada en uso solo se bloquea un cambio real de la distribución.
const test = require("node:test")
const assert = require("node:assert/strict")
const { cambiaDistribucion } = require("../src/contratos/jornada.service.js")

const dias = (entrada) => Array.from({ length: 14 }, (_, i) => i < 7 ? { dia: i + 1, trabaja: true, entrada, salida: "19:00", colacion: 0, colacion_imputable: true } : { dia: i + 1, trabaja: false })
const actual = { tipo: "excepcional", ciclo_dias: 14, inicio_ciclo: null, horas_mensuales: null, festivos: "turno", festivo_compensacion: "descanso", dias: dias("07:00"), resolucion_numero: "R-1" }

test("guardar sin cambios, renombrar o renovar la resolución no cambia la distribución", () => {
    // La pantalla reenvía los días con segundos o campos extra: lo mismo.
    const reenviados = dias("07:00:00").map((d) => ({ ...d, extra: 1 }))
    assert.equal(cambiaDistribucion(actual, { ...actual, dias: reenviados, inicio_ciclo: "" }), false)
    assert.equal(cambiaDistribucion(actual, { ...actual, resolucion_numero: "R-2", resolucion_vigencia_hasta: "2029-12-31" }), false)
})

test("cambiar horario, día 1, ciclo o festivos sí la cambia", () => {
    assert.equal(cambiaDistribucion(actual, { ...actual, dias: dias("08:00") }), true)
    assert.equal(cambiaDistribucion(actual, { ...actual, inicio_ciclo: "2027-03-01" }), true)
    assert.equal(cambiaDistribucion(actual, { ...actual, ciclo_dias: 21 }), true)
    assert.equal(cambiaDistribucion(actual, { ...actual, festivos: "descanso" }), true)
    assert.equal(cambiaDistribucion(actual, { ...actual, dias: dias("07:00").map((d) => (d.trabaja ? { ...d, colacion_imputable: false } : d)) }), true)
})
