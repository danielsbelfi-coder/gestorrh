// Paquete BP: plantillas de anexo de cada empresa y anexos personalizados de los contratos. El anexo guarda el texto
// ya armado (lo que se firma); no cambia ningún dato del contrato ni ningún cálculo: el contrato del sistema queda
// igual y estas cláusulas lo complementan.
const { Op } = require("sequelize")
const { PlantillaAnexo, AnexoPersonalizado, ContratoTrabajo, ContratoAnexo, Trabajador, Persona, Empresa, Cargo } = require("../shared/associations.js")
const { NotFoundError, ValidationError, ConflictError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { esFechaValida } = require("../shared/fechas.js")
const { hoyEnChile } = require("./fechas_contrato.js")
const { contratoOriginal } = require("./contrato_original.js")
const ap = require("./armar_anexo_personalizado.js")

const fechaCorta = (f) => String(f).slice(0, 10).split("-").reverse().join("-")

// ---------- Plantillas ----------

function exigirEmpresa(empresaId, empresasPermitidas) {
    const id = Number(empresaId)
    if (!Number.isInteger(id) || !empresasPermitidas.includes(id)) throw new NotFoundError("Empresa no encontrada")
    return id
}

async function plantillaPermitida(id, empresasPermitidas) {
    const plantilla = await PlantillaAnexo.findByPk(id)
    if (plantilla === null || !empresasPermitidas.includes(plantilla.empresa_id)) throw new NotFoundError("Plantilla no encontrada")
    return plantilla
}

async function listarPlantillas(empresaId, empresasPermitidas) {
    const id = exigirEmpresa(empresaId, empresasPermitidas)
    return await PlantillaAnexo.findAll({ where: { empresa_id: id }, order: [["activa", "DESC"], ["nombre", "ASC"]] })
}

async function guardarPlantilla(id, entrada, empresasPermitidas, usuarioId) {
    const existente = id ? await plantillaPermitida(id, empresasPermitidas) : null
    const empresaId = existente ? existente.empresa_id : exigirEmpresa(entrada?.empresa_id, empresasPermitidas)
    await exigirRol(usuarioId, empresaId, PERMISOS.FIRMAR_ANEXO)
    const { errores, plantilla } = ap.validarPlantilla(entrada)
    if (errores.length) throw new ValidationError(errores.join(". "))
    const repetida = await PlantillaAnexo.findOne({ where: { empresa_id: empresaId, nombre: plantilla.nombre, ...(existente ? { id: { [Op.ne]: existente.id } } : {}) } })
    if (repetida) throw new ConflictError(`Ya existe una plantilla llamada «${plantilla.nombre}»`)
    if (existente) return await existente.update({ ...plantilla, usuario_registro_id: usuarioId })
    return await PlantillaAnexo.create({ ...plantilla, empresa_id: empresaId, usuario_registro_id: usuarioId })
}

// Los anexos ya creados conservan su texto (la plantilla queda en null en ellos).
async function eliminarPlantilla(id, empresasPermitidas, usuarioId) {
    const plantilla = await plantillaPermitida(id, empresasPermitidas)
    await exigirRol(usuarioId, plantilla.empresa_id, PERMISOS.FIRMAR_ANEXO)
    await plantilla.destroy()
    return { id: Number(id) }
}

// ---------- Contexto de un contrato ----------

async function contextoContrato(contratoId, empresasPermitidas, { transaction } = {}) {
    const contrato = await ContratoTrabajo.findByPk(contratoId, { include: [Cargo, { model: Trabajador, include: [Persona] }], transaction })
    if (contrato === null || !empresasPermitidas.includes(contrato.Trabajador.empresa_id)) throw new NotFoundError("Contrato no encontrado")
    const empresa = await Empresa.findByPk(contrato.Trabajador.empresa_id, { transaction })
    return { contrato, empresa }
}

function valoresContrato({ contrato, empresa }, fechaAnexo) {
    return ap.valoresDe({
        contrato: contrato.toJSON(), persona: contrato.Trabajador.Persona.toJSON(), empresa: empresa.toJSON(),
        cargo: contrato.Cargo?.nombre ?? "", trabajador: contrato.Trabajador.toJSON(), fechaAnexo
    })
}

function validarFecha(fecha, contrato) {
    if (typeof fecha !== "string" || !esFechaValida(fecha)) throw new ValidationError("Indica la fecha del anexo")
    if (fecha < contrato.fecha_inicio) throw new ValidationError(`El anexo no puede tener fecha anterior al inicio del contrato (${fechaCorta(contrato.fecha_inicio)})`)
    if (contrato.fecha_termino && fecha > contrato.fecha_termino) throw new ValidationError(`El anexo no puede tener fecha posterior al término del contrato (${fechaCorta(contrato.fecha_termino)})`)
}

// Título y cláusulas de un anexo con los campos reemplazados (también los que se escriban a mano al editar).
function armarTexto(entrada, valores, plantilla) {
    const base = entrada?.clausulas ? { titulo: entrada.titulo ?? plantilla?.titulo, clausulas: entrada.clausulas } : plantilla
    if (!base) throw new ValidationError("Elige una plantilla o escribe las cláusulas")
    const { titulo, clausulas, faltan } = ap.armarDesdePlantilla({ titulo: String(base.titulo ?? "").trim(), clausulas: base.clausulas }, valores)
    const errores = ap.erroresClausulas(clausulas, { conCampos: false })
    if (titulo.length > 160) errores.push("El título supera los 160 caracteres")
    if (errores.length) throw new ValidationError(errores.join(". "))
    return { titulo, clausulas, faltan }
}

// Vista previa: la plantilla con los datos del trabajador, para editarla antes de crear el anexo.
async function vistaPrevia({ contrato_id, plantilla_id, fecha }, empresasPermitidas) {
    const contexto = await contextoContrato(contrato_id, empresasPermitidas)
    const plantilla = await plantillaPermitida(plantilla_id, empresasPermitidas)
    if (plantilla.empresa_id !== contexto.empresa.id) throw new NotFoundError("Plantilla no encontrada")
    return ap.armarDesdePlantilla(plantilla, valoresContrato(contexto, fecha || hoyEnChile()))
}

function campos() {
    return ap.CAMPOS.map(([clave, descripcion]) => ({ clave, descripcion }))
}

// ---------- Anexos ----------

async function anexoPermitido(id, empresasPermitidas) {
    const anexo = await AnexoPersonalizado.findByPk(id)
    if (anexo === null) throw new NotFoundError("Anexo no encontrado")
    const contexto = await contextoContrato(anexo.contrato_id, empresasPermitidas).catch(() => { throw new NotFoundError("Anexo no encontrado") })
    return { anexo, ...contexto }
}

async function listarDeContrato(contratoId, empresasPermitidas) {
    const { contrato } = await contextoContrato(contratoId, empresasPermitidas)
    return await AnexoPersonalizado.findAll({ where: { contrato_id: contrato.id }, order: [["fecha", "ASC"], ["id", "ASC"]] })
}

async function crearAnexo(entrada, empresasPermitidas, usuarioId) {
    const contexto = await contextoContrato(entrada?.contrato_id, empresasPermitidas)
    const { contrato, empresa } = contexto
    await exigirRol(usuarioId, empresa.id, PERMISOS.CREAR_ANEXO)
    if (contrato.estado !== "vigente") throw new ConflictError("El contrato no está vigente (terminado o anulado): no se le pueden agregar anexos")
    const fecha = entrada?.fecha || hoyEnChile()
    validarFecha(fecha, contrato)
    let plantilla = null
    if (entrada?.plantilla_id) {
        plantilla = await plantillaPermitida(entrada.plantilla_id, empresasPermitidas)
        if (plantilla.empresa_id !== empresa.id) throw new NotFoundError("Plantilla no encontrada")
    }
    const { titulo, clausulas, faltan } = armarTexto(entrada, valoresContrato(contexto, fecha), plantilla)
    const anexo = await AnexoPersonalizado.create({ contrato_id: contrato.id, plantilla_id: plantilla?.id ?? null, fecha, titulo, clausulas, estado: "pendiente", usuario_creo_id: usuarioId })
    return { ...anexo.toJSON(), faltan }
}

async function corregirAnexo(id, entrada, empresasPermitidas, usuarioId) {
    const contexto = await anexoPermitido(id, empresasPermitidas)
    const { anexo, contrato, empresa } = contexto
    await exigirRol(usuarioId, empresa.id, PERMISOS.CREAR_ANEXO)
    if (anexo.estado !== "pendiente") throw new ConflictError("Solo se corrige un anexo pendiente de firma")
    const fecha = entrada?.fecha || anexo.fecha
    validarFecha(fecha, contrato)
    const { titulo, clausulas, faltan } = armarTexto({ titulo: entrada?.titulo ?? anexo.titulo, clausulas: entrada?.clausulas ?? anexo.clausulas }, valoresContrato(contexto, fecha), null)
    await anexo.update({ fecha, titulo, clausulas })
    return { ...anexo.toJSON(), faltan }
}

async function firmarAnexo(id, entrada, empresasPermitidas, usuarioId) {
    const { anexo, contrato, empresa } = await anexoPermitido(id, empresasPermitidas)
    await exigirRol(usuarioId, empresa.id, PERMISOS.FIRMAR_ANEXO)
    if (anexo.estado !== "pendiente") throw new ConflictError("El anexo ya fue procesado")
    if (contrato.estado !== "vigente") throw new ConflictError("El contrato ya no está vigente: el anexo no se puede firmar")
    const hoy = hoyEnChile()
    const fechaFirma = entrada?.fecha_firma || hoy
    if (!esFechaValida(fechaFirma) || fechaFirma > hoy) throw new ValidationError("La fecha de firma no es válida (no puede ser futura)")
    if (anexo.clausulas.some((c) => `${c.titulo} ${c.texto}`.includes("________"))) {
        throw new ConflictError("El anexo tiene datos sin completar (________): corrígelo antes de firmarlo")
    }
    await anexo.update({ estado: "firmado", fecha_firma: fechaFirma, usuario_firmo_id: usuarioId })
    return anexo
}

async function descartarAnexo(id, empresasPermitidas, usuarioId) {
    const { anexo, empresa } = await anexoPermitido(id, empresasPermitidas)
    await exigirRol(usuarioId, empresa.id, PERMISOS.CREAR_ANEXO)
    if (anexo.estado !== "pendiente") throw new ConflictError("Solo se descarta un anexo pendiente; uno firmado se anula")
    await anexo.destroy()
    return { id: Number(id) }
}

async function anularAnexo(id, motivo, empresasPermitidas, usuarioId) {
    const { anexo, empresa } = await anexoPermitido(id, empresasPermitidas)
    await exigirRol(usuarioId, empresa.id, PERMISOS.FIRMAR_ANEXO)
    if (anexo.estado !== "firmado") throw new ConflictError("Solo se anula un anexo firmado")
    const texto = String(motivo ?? "").trim()
    if (texto.length < 5) throw new ValidationError("Indica el motivo de la anulación")
    await anexo.update({ estado: "anulado", motivo_anulacion: texto.slice(0, 500), fecha_anulacion: hoyEnChile(), usuario_anulo_id: usuarioId })
    return anexo
}

async function documentoAnexo(id, empresasPermitidas) {
    const { anexo, contrato, empresa } = await anexoPermitido(id, empresasPermitidas)
    const anexos = await ContratoAnexo.findAll({ where: { contrato_id: contrato.id } })
    const original = contratoOriginal(contrato.toJSON(), anexos.map((a) => a.toJSON()))
    return {
        ...ap.armarDocumentoPersonalizado({
            anexo: anexo.toJSON(), contrato: contrato.toJSON(), tipoOriginal: original.tipo_contrato,
            persona: contrato.Trabajador.Persona.toJSON(), empresa: empresa.toJSON(), cargo: contrato.Cargo?.nombre ?? ""
        }),
        empresaId: empresa.id,
        archivo: `anexo-${anexo.id}-${contrato.Trabajador.Persona.rut}`
    }
}

// Al crear un contrato: un anexo pendiente por cada plantilla activa marcada «adjuntar a todo contrato nuevo»
// (salvo que el contrato ya tenga uno de esa plantilla, por ejemplo en un reemplazo).
async function adjuntarPlantillas(contrato, empresaId, usuarioId, transaction) {
    const plantillas = await PlantillaAnexo.findAll({ where: { empresa_id: empresaId, activa: true, adjuntar_siempre: true }, order: [["nombre", "ASC"]], transaction })
    if (plantillas.length === 0) return []
    const contexto = await contextoContrato(contrato.id, [empresaId], { transaction })
    const ya = new Set((await AnexoPersonalizado.findAll({ where: { contrato_id: contrato.id }, attributes: ["plantilla_id"], transaction })).map((a) => a.plantilla_id))
    const creados = []
    for (const plantilla of plantillas.filter((p) => !ya.has(p.id))) {
        const fecha = contexto.contrato.fecha_inicio
        const { titulo, clausulas } = ap.armarDesdePlantilla(plantilla, valoresContrato(contexto, fecha))
        creados.push(await AnexoPersonalizado.create({ contrato_id: contrato.id, plantilla_id: plantilla.id, fecha, titulo, clausulas, estado: "pendiente", usuario_creo_id: usuarioId }, { transaction }))
    }
    return creados
}

module.exports = {
    listarPlantillas, guardarPlantilla, eliminarPlantilla, vistaPrevia, campos,
    listarDeContrato, crearAnexo, corregirAnexo, firmarAnexo, descartarAnexo, anularAnexo, documentoAnexo, adjuntarPlantillas
}
