// Paquete BO: programación de turnos por trabajador (día 1 del ciclo con fecha desde la que rige).
const test = require("node:test")
const assert = require("node:assert/strict")
const { calcularLibro, aplicarProgramacion, esperadoDelDia } = require("../src/asistencia/libro_asistencia.js")
const { validarJornada, clausulaDistribucion } = require("../src/contratos/jornada_legal.js")

// Ciclo 7x7: días 1 a 7 trabaja 8:00–20:00, 8 a 14 descanso.
const DIAS = Array.from({ length: 14 }, (_, i) => i < 7 ? { dia: i + 1, trabaja: true, entrada: "08:00", salida: "20:00", colacion: 60 } : { dia: i + 1, trabaja: false })
const RESOLUCION = { resolucion_numero: "1234", resolucion_fecha: "2026-06-01", resolucion_vigencia_hasta: "2029-05-31" }
const TRAMO = { desde: "2027-01-01", dias: DIAS, tipo: "excepcional", ciclo_dias: 14, inicio_ciclo: null }

function libro(tramos) {
    return calcularLibro({ anio: 2027, mes: 3, desde: "2027-01-01", tramosJornada: tramos, feriados: [], marcas: [] })
}
const laborales = (r) => r.dias.filter((d) => d.esperado.tipo === "laboral").map((d) => d.fecha.slice(8))

test("la jornada por ciclo se puede crear sin fecha del día 1", () => {
    const r = validarJornada(DIAS, "2026-12-10", { tipo: "excepcional", ciclo_dias: 14, ...RESOLUCION })
    assert.deepEqual(r.errores, [])
    assert.equal(r.inicioCiclo ?? null, null)
    // Si se indica, se valida igual que antes.
    assert.match(validarJornada(DIAS, "2026-12-10", { tipo: "excepcional", ciclo_dias: 14, inicio_ciclo: "07-03-2027", ...RESOLUCION }).errores.join(), /no es válida/)
    assert.match(validarJornada(DIAS, "2026-12-10", { tipo: "promedio", ciclo_dias: 14, inicio_ciclo: "2026-12-09" }).errores.join(), /lunes/)
})

test("sin fecha en la jornada, el contrato solo lleva la distribución por día del ciclo", () => {
    const texto = clausulaDistribucion({ tipo: "excepcional", ciclo_dias: 14, inicio_ciclo: null, dias: DIAS, ...RESOLUCION }, 38.5)
    assert.doesNotMatch(texto, /contados desde el/)
    assert.match(texto, /en ciclos de 14 días cuyo día 1 se fija en la programación de turnos que la empresa informa al TRABAJADOR, con un promedio de 38,5 horas semanales: Días 1 a 7 de 8:00 a 20:00 horas/)
})

test("aplicarProgramacion: parte los tramos en cada cambio y les da el día 1 del trabajador", () => {
    const tramos = aplicarProgramacion([TRAMO], [{ vigente_desde: "2027-03-01", inicio_ciclo: "2027-03-01" }, { vigente_desde: "2027-03-15", inicio_ciclo: "2027-03-18" }])
    assert.deepEqual(tramos.map((t) => [t.desde, t.inicio_ciclo]), [["2027-01-01", null], ["2027-03-01", "2027-03-01"], ["2027-03-15", "2027-03-18"]])
    // Una jornada semanal no se toca por la programación.
    const semanal = { desde: "2027-01-01", dias: [], tipo: "semanal", inicio_ciclo: null }
    assert.deepEqual(aplicarProgramacion([semanal], [{ vigente_desde: "2027-03-01", inicio_ciclo: "2027-03-01" }]).map((t) => t.inicio_ciclo), [null, null])
    // Sin programación, el tramo conserva el día 1 de la jornada.
    assert.deepEqual(aplicarProgramacion([{ ...TRAMO, inicio_ciclo: "2027-01-04" }], []).map((t) => t.inicio_ciclo), ["2027-01-04"])
})

test("dos trabajadores con la misma jornada 7x7 y distinto día 1 trabajan días distintos", () => {
    const grupoA = libro(aplicarProgramacion([TRAMO], [{ vigente_desde: "2027-01-01", inicio_ciclo: "2027-03-01" }]))
    const grupoB = libro(aplicarProgramacion([TRAMO], [{ vigente_desde: "2027-01-01", inicio_ciclo: "2027-03-08" }]))
    assert.deepEqual(laborales(grupoA), ["01", "02", "03", "04", "05", "06", "07", "15", "16", "17", "18", "19", "20", "21", "29", "30", "31"])
    assert.deepEqual(laborales(grupoB), ["08", "09", "10", "11", "12", "13", "14", "22", "23", "24", "25", "26", "27", "28"])
})

test("cambio de programación a mitad de mes y trabajador sin programación", () => {
    const r = libro(aplicarProgramacion([TRAMO], [{ vigente_desde: "2027-01-01", inicio_ciclo: "2027-03-01" }, { vigente_desde: "2027-03-10", inicio_ciclo: "2027-03-12" }]))
    assert.deepEqual(laborales(r), ["01", "02", "03", "04", "05", "06", "07", "12", "13", "14", "15", "16", "17", "18", "26", "27", "28", "29", "30", "31"])
    const sinProgramacion = esperadoDelDia({ fecha: "2027-03-05", desde: "2027-01-01", hasta: null, tramosJornada: [TRAMO], feriados: [], licencias: [] })
    assert.deepEqual(sinProgramacion, { tipo: "sin_horario", motivo: "sin_programacion" })
})

test("aviso de Pendientes: trabajador con turno sin programación", () => {
    const { deSinProgramacion, puedeActuar } = require("../src/pendientes/armar_pendientes.js")
    const item = deSinProgramacion({ id: 7, empresa_id: 3, Persona: { nombres: "Ana", apellido_paterno: "Soto" }, Empresa: { razon_social: "Buses SpA" } }, "Conductores 9x5", "2027-02-01")
    assert.equal(item.tipo_texto, "Turno sin programación")
    assert.equal(item.aviso, true)
    assert.match(item.detalle, /«Conductores 9x5» es por turnos y no tiene programación desde el 01-02-2027/)
    assert.equal(item.enlace, "trabajador.html?id=7&empresa=3")
    assert.equal(puedeActuar(item, { 3: "ADMIN" }, {}), false)
})
