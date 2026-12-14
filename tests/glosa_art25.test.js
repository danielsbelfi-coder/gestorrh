// Paquete CT: cláusula del art. 25 según si el cargo conduce, y alertas de conducción continua solo para choferes.
const test = require("node:test")
const assert = require("node:assert/strict")
const { clausulaDistribucion } = require("../src/contratos/jornada_legal.js")
const { calcularTurno } = require("../src/asistencia/calculo_turnos.js")

const art25 = { tipo: "art25", horas_mensuales: 180, dias: [] }
const MANEJO = "no manejará más de cinco horas continuas"
const TERMINAL = "cuando arribe a un terminal después de cumplir en la ruta una jornada de ocho o más horas, un descanso mínimo en tierra de ocho horas"

test("chofer (o sin indicar): base común más el límite de manejo", () => {
    for (const conduce of [true, null, undefined]) {
        const texto = clausulaDistribucion(art25, 0, { conduce })
        assert.ok(texto.includes(MANEJO), `conduce=${conduce}`)
        assert.ok(texto.includes(TERMINAL))
        assert.ok(texto.includes("ciento ochenta") || texto.includes("180"))
    }
    assert.ok(clausulaDistribucion(art25, 0).includes(MANEJO), "sin opciones, como antes")
})

test("cargo que no conduce (auxiliar): sin el límite de manejo, con el resto", () => {
    const texto = clausulaDistribucion(art25, 0, { conduce: false })
    assert.ok(!texto.includes("manejar") && !texto.includes("manejará"))
    assert.ok(texto.includes(TERMINAL))
    assert.ok(texto.includes("descanso mínimo ininterrumpido de ocho horas dentro de cada veinticuatro horas"))
    assert.ok(texto.includes("no se imputará a la jornada"))
})

test("otras jornadas no cambian con conduce", () => {
    const semanal = { tipo: "semanal", dias: [{ dia: 1, entrada: "08:00", salida: "17:00", colacion: 60 }] }
    assert.equal(clausulaDistribucion(semanal, 40, { conduce: false }), clausulaDistribucion(semanal, 40))
})

test("alerta de conducción continua: solo si conduce", () => {
    const turno = { fecha: "2027-02-10", hora_inicio: "06:00", hora_fin: "13:00", pausas: [] }
    const tipos = new Map()
    const continua = (a) => a.some((x) => x.includes("conducción continua"))
    assert.ok(continua(calcularTurno(turno, tipos).alertas))
    assert.ok(continua(calcularTurno(turno, tipos, { conduce: true }).alertas))
    assert.ok(!continua(calcularTurno(turno, tipos, { conduce: false }).alertas))
})
