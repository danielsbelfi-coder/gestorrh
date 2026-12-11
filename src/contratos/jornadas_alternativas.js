// Paquete BQ: jornadas alternativas pactadas. El contrato (o un anexo firmado) puede incluir otras distribuciones de
// jornada con la misma duración semanal; la programación de turnos indica desde qué fecha rige cuál. La Dirección del
// Trabajo acepta pactar varias distribuciones si el trabajador las conoce y las acepta de antemano.
const { Op } = require("sequelize")
const { ValidationError, NotFoundError, ConflictError } = require("../shared/errors.js")
const { clausulaDistribucion } = require("./jornada_legal.js")

const MAX_ALTERNATIVAS = 6
const LETRAS = "abcdefghij"

function normalizarAlternativas(valor) {
    if (valor === undefined || valor === null || valor === "") return []
    if (!Array.isArray(valor)) throw new ValidationError("Las jornadas alternativas deben ser una lista")
    const ids = valor.map(Number)
    if (ids.some((id) => !Number.isInteger(id) || id < 1)) throw new ValidationError("Jornada alternativa no válida")
    return [...new Set(ids)]
}

// Revisa las alternativas de un contrato: de la empresa, activas (o ya asignadas), distintas de la principal y con
// las mismas horas semanales que el contrato.
async function validarAlternativas(ids, { empresaId, jornadaPrincipalId, horasSemanales, tipoJornada, yaAsignadas = [] }) {
    if (ids.length === 0) return []
    const { Jornada } = require("../shared/associations.js")
    if (ids.length > MAX_ALTERNATIVAS) throw new ValidationError(`Máximo ${MAX_ALTERNATIVAS} jornadas alternativas por contrato`)
    if (tipoJornada === "excluido_limitacion") throw new ConflictError("Un contrato excluido de la limitación de jornada no lleva jornadas alternativas")
    if (!jornadaPrincipalId) throw new ValidationError("Para pactar jornadas alternativas el contrato debe tener una jornada principal")
    if (ids.includes(Number(jornadaPrincipalId))) throw new ValidationError("La jornada principal no puede estar también como alternativa")
    const jornadas = await Jornada.findAll({ where: { id: ids } })
    for (const id of ids) {
        const j = jornadas.find((x) => x.id === id)
        if (!j || j.empresa_id !== empresaId || (!j.activo && !yaAsignadas.map(Number).includes(id))) throw new NotFoundError("Jornada alternativa no encontrada")
        if (Number(j.horas_semanales) !== Number(horasSemanales)) {
            throw new ConflictError(`La jornada alternativa «${j.nombre}» es de ${Number(j.horas_semanales)} horas semanales y el contrato de ${Number(horasSemanales)}: las alternativas deben tener la misma duración`)
        }
    }
    return ids
}

// Ids de las jornadas que el trabajador puede tener programadas en una fecha: la del contrato en esa fecha (con sus
// anexos de jornada), las alternativas del contrato y las agregadas por anexo firmado vigente a esa fecha.
async function jornadasPactadas(contrato, fecha, { transaction } = {}) {
    const { ContratoAnexo } = require("../shared/associations.js")
    const anexos = await ContratoAnexo.findAll({
        where: { contrato_id: contrato.id, campo_modificado: ["jornada_id", "jornada_alternativa"], estado_firma: "firmado", fecha_vigencia: { [Op.lte]: fecha } },
        order: [["fecha_vigencia", "ASC"], ["id", "ASC"]], transaction
    })
    const cambios = anexos.filter((a) => a.campo_modificado === "jornada_id")
    const principal = cambios.length ? Number(cambios[cambios.length - 1].valor_nuevo) : Number(contrato.jornada_id) || null
    const ids = new Set([principal, ...(contrato.jornadas_alternativas ?? []).map(Number), ...anexos.filter((a) => a.campo_modificado === "jornada_alternativa").map((a) => Number(a.valor_nuevo))])
    ids.delete(null)
    ids.delete(0)
    return { principal, ids: [...ids] }
}

// Texto del contrato para las alternativas (después de la cláusula de la jornada principal).
function clausulaAlternativas(jornadas, horasSemanales, diasAviso) {
    if (!jornadas?.length) return null
    const detalle = jornadas.map((j, i) => {
        const texto = clausulaDistribucion(j, horasSemanales)
        return `${LETRAS[i]}) «${j.nombre}»: ${texto.charAt(0).toLowerCase()}${texto.slice(1).replace(/\.$/, "")}`
    }).join("; ")
    const aviso = Number(diasAviso) > 0 ? `, con a lo menos ${diasAviso} día${Number(diasAviso) === 1 ? "" : "s"} de anticipación` : ""
    return `Asimismo, las partes acuerdan las siguientes distribuciones alternativas de la jornada ordinaria, de igual duración semanal, en cualquiera de las cuales podrá desempeñarse el TRABAJADOR según la programación de turnos que el EMPLEADOR le informe por escrito${aviso}: ${detalle}.`
}

module.exports = { MAX_ALTERNATIVAS, normalizarAlternativas, validarAlternativas, jornadasPactadas, clausulaAlternativas }
