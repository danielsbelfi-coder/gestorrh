const test = require("node:test")
const assert = require("node:assert/strict")
const { Op } = require("sequelize")
const {
    esRutaDeAsistencia, esListaParaAsistencia, empresasSinRolPrivado, columnaFiltrada, condicionPara,
    aplicarFiltro, limpiarOcultos, reglaDeLimpieza
} = require("../src/shared/rol_privado.js")
const { limpiar } = require("../src/shared/rol_asistencia.js")

const OCULTOS = { trabajadores: [7], personas: [70], contratos: [700, 701] }
const Trabajador = { name: "Trabajador", rawAttributes: { id: {}, persona_id: { allowNull: false } } }
const Liquidacion = { name: "Liquidacion", rawAttributes: { id: {}, trabajador_id: { allowNull: false } } }
const Periodo = { name: "PeriodoRemuneracion", rawAttributes: { id: {} } }
const Anexo = { name: "ContratoAnexo", rawAttributes: { id: {}, contrato_id: {} } }
const Prevision = { name: "PrevisionPersona", rawAttributes: { id: {}, persona_id: {} } }
const Linea = { name: "LiquidacionLinea", rawAttributes: { id: {}, liquidacion_id: { allowNull: false } } }

test("rutas exentas: la asistencia y las listas con ?vista=asistencia", () => {
    assert.ok(esRutaDeAsistencia("/api/asistencias/libro?trabajador_id=7"))
    assert.ok(esRutaDeAsistencia("/api/turnos-conduccion/trabajadores?anio=2026"))
    assert.ok(!esRutaDeAsistencia("/api/resumenes-asistencia"))
    assert.ok(!esRutaDeAsistencia("/api/liquidaciones"))
    assert.ok(esListaParaAsistencia("GET", "/api/trabajadores?vista=asistencia"))
    assert.ok(esListaParaAsistencia("GET", "/api/personas?vista=asistencia"))
    assert.ok(!esListaParaAsistencia("GET", "/api/trabajadores"))
    assert.ok(!esListaParaAsistencia("PATCH", "/api/trabajadores?vista=asistencia"))
    assert.ok(!esListaParaAsistencia("GET", "/api/contratos?vista=asistencia"))
})

test("solo RRHH y ASISTENCIA dejan de ver el rol privado", () => {
    const roles = new Map([[1, "ADMIN"], [2, "JEFE_RRHH"], [3, "RRHH"], [4, "ASISTENCIA"]])
    assert.deepEqual(empresasSinRolPrivado([1, 2, 3, 4], roles), [3, 4])
})

test("columna que se filtra en cada modelo", () => {
    assert.deepEqual(columnaFiltrada(Trabajador), { columna: "id", conjunto: "trabajadores" })
    assert.deepEqual(columnaFiltrada(Liquidacion), { columna: "trabajador_id", conjunto: "trabajadores" })
    assert.deepEqual(columnaFiltrada(Anexo), { columna: "contrato_id", conjunto: "contratos" })
    assert.deepEqual(columnaFiltrada(Prevision), { columna: "persona_id", conjunto: "personas" })
    assert.equal(columnaFiltrada(Periodo), null)
    assert.deepEqual(condicionPara(Liquidacion, OCULTOS), { trabajador_id: { [Op.notIn]: [7] } })
    assert.equal(condicionPara(Liquidacion, { trabajadores: [] }), null)
})

test("filtro en la consulta principal, sin perder el where original", () => {
    const opciones = aplicarFiltro(Liquidacion, { where: { periodo_id: 3 } }, OCULTOS)
    assert.deepEqual(opciones.where, { [Op.and]: [{ periodo_id: 3 }, { trabajador_id: { [Op.notIn]: [7] } }] })
    const sinWhere = aplicarFiltro(Trabajador, {}, OCULTOS)
    assert.deepEqual(sinWhere.where, { id: { [Op.notIn]: [7] } })
})

test("include: hacia abajo queda opcional, hacia el dueño obligatorio", () => {
    // Un periodo con sus liquidaciones (hasMany): el periodo no se oculta.
    const periodo = aplicarFiltro(Periodo, { include: [{ model: Liquidacion, association: { associationType: "HasMany" } }] }, OCULTOS)
    assert.equal(periodo.where, undefined)
    assert.equal(periodo.include[0].required, false)
    assert.deepEqual(periodo.include[0].where, { trabajador_id: { [Op.notIn]: [7] } })
    // Una línea con su liquidación (belongsTo, clave obligatoria): la línea se oculta con la liquidación.
    const linea = aplicarFiltro(Linea, { include: [{ model: Liquidacion, association: { associationType: "BelongsTo", source: Linea, foreignKey: "liquidacion_id" } }] }, OCULTOS)
    assert.equal(linea.include[0].required, true)
    // Anidado: liquidación → trabajador → persona.
    const Persona = { name: "Persona", rawAttributes: { id: {} } }
    const anidado = aplicarFiltro(Liquidacion, { include: [{ model: Trabajador, include: [{ model: Persona }] }] }, OCULTOS)
    assert.deepEqual(anidado.include[0].include[0].where, { id: { [Op.notIn]: [70] } })
    // Un include con where propio sigue obligatorio, como antes.
    const conWhere = aplicarFiltro(Periodo, { include: [{ model: Liquidacion, where: { vigente: true } }] }, OCULTOS)
    assert.equal(conWhere.include[0].required, true)
})

test("asistencia: el de rol privado aparece sin montos", () => {
    const lista = [{ id: 7, sueldo_base: 900000, persona_id: 70 }, { id: 8, sueldo_base: 500000, persona_id: 80 }]
    const limpia = limpiarOcultos(lista, { conjunto: [7], clave: "id", limpiar })
    assert.equal(limpia[0].sueldo_base, undefined)
    assert.equal(limpia[0].id, 7)
    assert.equal(limpia[1].sueldo_base, 500000)
    // Libro de un trabajador oculto: se limpia la respuesta completa.
    const libro = limpiarOcultos({ dias: [], valor_hora: 5000 }, { conjunto: [7], clave: "trabajador_id", trabajadorPedido: "7", limpiar })
    assert.equal(libro.valor_hora, undefined)
    // Sin ocultos no cambia nada.
    assert.equal(limpiarOcultos(lista, { conjunto: [], clave: "id", limpiar }), lista)
    assert.deepEqual(reglaDeLimpieza("/api/personas?vista=asistencia"), { conjunto: "personas", clave: "id" })
    assert.deepEqual(reglaDeLimpieza("/api/turnos-conduccion?trabajador_id=7"), { conjunto: "trabajadores", clave: "trabajador_id" })
})
