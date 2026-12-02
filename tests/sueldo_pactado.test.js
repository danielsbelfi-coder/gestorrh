const test = require("node:test")
const assert = require("node:assert/strict")
const { calcularLiquidacionPorLineas } = require("../src/remuneraciones/calculo_lineas.js")
const { validarPactado, completarPactado, pactadoDelMes } = require("../src/remuneraciones/sueldo_pactado.js")

const c = (codigo, tipo, marcas = {}) => ({ codigo, nombre: codigo, tipo, imponible: false, tributable: false, base_gratificacion: false, recargo_hora_extra: null, ...marcas })
const IMP = { imponible: true, tributable: true, base_gratificacion: true }
const CONCEPTOS = {
    SUELDO_BASE: c("SUELDO_BASE", "haber", IMP), GRATIFICACION: c("GRATIFICACION", "haber", { imponible: true, tributable: true }),
    DESCUENTO_ATRASOS: c("DESCUENTO_ATRASOS", "descuento", IMP), AFP: c("AFP", "descuento"), SALUD: c("SALUD", "descuento"),
    CESANTIA: c("CESANTIA", "descuento"), IMPUESTO_UNICO: c("IMPUESTO_UNICO", "descuento"), DESCUENTO_PAGO_EXCESO: c("DESCUENTO_PAGO_EXCESO", "descuento"),
    AJUSTE_PAGO_EXCESO: c("AJUSTE_PAGO_EXCESO", "haber"), SALUD_ADICIONAL_ISAPRE: c("SALUD_ADICIONAL_ISAPRE", "descuento"), ASIGNACION_FAMILIAR: c("ASIGNACION_FAMILIAR", "haber")
}
const BONO = c("BONO_PACTADO", "haber", IMP)
const VIATICO = c("VIATICO", "haber")
const HE = c("HORAS_EXTRA_50", "haber", { ...IMP, recargo_hora_extra: "50.00" })
const TRAMOS = [
    { desdeUTM: 0, hastaUTM: 13.5, tasa: 0, rebajaUTM: 0 }, { desdeUTM: 13.5, hastaUTM: 30, tasa: 4, rebajaUTM: 0.54 },
    { desdeUTM: 30, hastaUTM: 50, tasa: 8, rebajaUTM: 1.74 }, { desdeUTM: 50, hastaUTM: null, tasa: 13.5, rebajaUTM: 4.49 }
]
const datos = (extra = {}) => ({
    sueldoBase: 600000, horasSemanales: 42, diasPagados: 30, variables: [], minutosAtraso: 0, ingresoMinimoMensual: 500000,
    tasaAfp: 11.27, tasaSalud: 7, planSaludUF: 0, topeImponibleUF: 87.8, valorUF: 39000, valorUTM: 68000,
    tasaCesantia: 0.6, topeCesantiaUF: 131.8, tramos: TRAMOS, saldoPendiente: 0, conceptos: CONCEPTOS, ...extra
})
const conCompletador = (d, concepto, monto) => calcularLiquidacionPorLineas({ ...d, variables: [...d.variables, { concepto, cantidad: null, monto, fuente: "pactado" }] })

test("validar la configuración del pactado", () => {
    assert.deepEqual(validarPactado({ tipo: "liquido", monto: 900000, concepto: BONO }), [])
    assert.equal(validarPactado({ tipo: "imponible", monto: 900000, concepto: VIATICO }).length, 1, "un imponible necesita un concepto imponible")
    assert.equal(validarPactado({ tipo: "otro", monto: 0, concepto: null }).length, 3)
    assert.equal(validarPactado({ tipo: "liquido", monto: 1, concepto: { ...BONO, calculado_por_sistema: true } }).length, 1)
    // Paquete BC: no un concepto variable (art. 71) ni de devengo diario.
    assert.match(validarPactado({ tipo: "liquido", monto: 1, concepto: { ...BONO, nombre: "Comisión", codigo_lre: 2103 } })[0], /art\. 71/)
    assert.match(validarPactado({ tipo: "liquido", monto: 1, concepto: { ...BONO, nombre: "Trato", devengo_diario: true } })[0], /semana corrida/)
})

test("líquido pactado con un bono imponible: el líquido después de los descuentos legales es el pactado", () => {
    const d = datos()
    const r = completarPactado(d, { tipo: "liquido", monto: 900000, concepto: BONO }, calcularLiquidacionPorLineas)
    assert.equal(r.objetivo, 900000)
    const liquidacion = conCompletador(d, BONO, r.monto)
    assert.ok(liquidacion.liquidoAPagar >= 900000 && liquidacion.liquidoAPagar <= 900002, `líquido ${liquidacion.liquidoAPagar}`)
    // Un peso menos ya no llega: es el mínimo.
    assert.ok(conCompletador(d, BONO, r.monto - 1).liquidoAPagar < 900000)
})

test("líquido pactado con viático no imponible: es la diferencia exacta", () => {
    const d = datos()
    const base = calcularLiquidacionPorLineas(d).liquidoAPagar
    const r = completarPactado(d, { tipo: "liquido", monto: 900000, concepto: VIATICO }, calcularLiquidacionPorLineas)
    assert.equal(r.monto, 900000 - base)
})

test("imponible pactado y proporcional a los días pagados", () => {
    const d = datos({ diasPagados: 15 })
    const r = completarPactado(d, { tipo: "imponible", monto: 1200000, concepto: BONO }, calcularLiquidacionPorLineas)
    assert.equal(r.objetivo, 600000)
    assert.equal(conCompletador(d, BONO, r.monto).rentaImponible, r.alcanzado)
    assert.ok(r.alcanzado >= 600000 && r.alcanzado <= 600001)
})

test("solo lo fijo: las horas extra, el adicional de isapre y los préstamos van aparte", () => {
    const d = datos({ variables: [{ concepto: HE, cantidad: "10", monto: null, fuente: "asistencia" }], planSaludUF: 5, saldoPendiente: 30000 })
    const sinExtras = completarPactado(datos(), { tipo: "liquido", monto: 900000, concepto: BONO }, calcularLiquidacionPorLineas)
    const conExtras = completarPactado(d, { tipo: "liquido", monto: 900000, concepto: BONO }, calcularLiquidacionPorLineas)
    assert.equal(conExtras.monto, sinExtras.monto, "el completador no cambia por lo variable del mes")
})

test("si lo fijo ya supera el pactado, el completador queda en 0 con aviso", () => {
    const r = completarPactado(datos({ sueldoBase: 2000000 }), { tipo: "liquido", monto: 500000, concepto: BONO }, calcularLiquidacionPorLineas)
    assert.equal(r.monto, 0)
    assert.match(r.avisos[0], /queda en \$0/)
})

test("pactado vigente en el mes", () => {
    const historial = [
        { vigente_desde: "2026-10-01", tipo: "liquido", monto: 800000 },
        { vigente_desde: "2027-01-15", tipo: "liquido", monto: 900000 },
        { vigente_desde: "2027-03-01", tipo: "sin_pactado" }
    ]
    assert.equal(pactadoDelMes(historial, 2026, 9), null)
    assert.equal(pactadoDelMes(historial, 2026, 12).monto, 800000)
    assert.equal(pactadoDelMes(historial, 2027, 1).monto, 900000)
    assert.equal(pactadoDelMes(historial, 2027, 1, "2027-01-10").monto, 800000)
    assert.equal(pactadoDelMes(historial, 2027, 3), null)
})
