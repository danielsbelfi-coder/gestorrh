// Paquete BY: cartas de amonestación (ver armar_carta_amonestacion.js). Cartas tipo por empresa; la carta del
// trabajador guarda el cuerpo armado, editable mientras es borrador; emitida queda fija; registro de entrega; anulación.
const { Op } = require("sequelize")
const { PlantillaCarta, CartaAmonestacion, Trabajador, Persona, Empresa, ContratoTrabajo, Cargo } = require("../shared/associations.js")
const { NotFoundError, ValidationError, ConflictError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { esFechaValida } = require("../shared/fechas.js")
const ca = require("./armar_carta_amonestacion.js")

const hoyChile = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())

function exigirEmpresa(empresaId, empresasPermitidas) {
    const id = Number(empresaId)
    if (!Number.isInteger(id) || !empresasPermitidas.includes(id)) throw new NotFoundError("Empresa no encontrada")
    return id
}

// ---------- Cartas tipo ----------

async function listarPlantillas(empresaId, empresasPermitidas) {
    const id = exigirEmpresa(empresaId, empresasPermitidas)
    const propias = await PlantillaCarta.findAll({ where: { empresa_id: id, tipo: "amonestacion" }, order: [["activa", "DESC"], ["nombre", "ASC"]] })
    return { propias, sistema: ca.CARTA_TIPO, campos: ca.CAMPOS_CARTA.map(([clave, descripcion]) => ({ clave, descripcion })) }
}

async function plantillaPermitida(id, empresasPermitidas) {
    const plantilla = await PlantillaCarta.findByPk(id)
    if (plantilla === null || !empresasPermitidas.includes(plantilla.empresa_id)) throw new NotFoundError("Carta tipo no encontrada")
    return plantilla
}

async function guardarPlantilla(id, entrada, empresasPermitidas, usuarioId) {
    const existente = id ? await plantillaPermitida(id, empresasPermitidas) : null
    const empresaId = existente ? existente.empresa_id : exigirEmpresa(entrada?.empresa_id, empresasPermitidas)
    await exigirRol(usuarioId, empresaId, PERMISOS.GESTIONAR_FICHAS)
    const { errores, plantilla } = ca.validarPlantillaCarta(entrada)
    if (errores.length) throw new ValidationError(errores.join(". "))
    const repetida = await PlantillaCarta.findOne({ where: { empresa_id: empresaId, tipo: "amonestacion", nombre: plantilla.nombre, ...(existente ? { id: { [Op.ne]: existente.id } } : {}) } })
    if (repetida) throw new ConflictError(`Ya existe una carta tipo llamada «${plantilla.nombre}»`)
    if (existente) return await existente.update({ ...plantilla, usuario_registro_id: usuarioId })
    return await PlantillaCarta.create({ ...plantilla, tipo: "amonestacion", empresa_id: empresaId, usuario_registro_id: usuarioId })
}

async function eliminarPlantilla(id, empresasPermitidas, usuarioId) {
    const plantilla = await plantillaPermitida(id, empresasPermitidas)
    await exigirRol(usuarioId, plantilla.empresa_id, PERMISOS.GESTIONAR_FICHAS)
    await plantilla.destroy()
    return { id: Number(id) }
}

// ---------- Cartas ----------

async function trabajadorPermitido(id, empresasPermitidas) {
    const trabajador = await Trabajador.findByPk(id, { include: [Persona] })
    if (trabajador === null || !empresasPermitidas.includes(trabajador.empresa_id)) throw new NotFoundError("Trabajador no encontrado")
    return trabajador
}

// Datos para los campos: el contrato vigente a la fecha de la carta (o el último).
async function valoresDe(trabajador, { fecha, fecha_hechos, hechos }) {
    const contratos = await ContratoTrabajo.findAll({ where: { trabajador_id: trabajador.id, estado: { [Op.ne]: "anulado" } }, include: [Cargo], order: [["fecha_inicio", "DESC"]] })
    const contrato = contratos.find((c) => c.fecha_inicio <= fecha) ?? contratos[0] ?? null
    const empresa = await Empresa.findByPk(trabajador.empresa_id)
    return {
        empresa, contrato,
        valores: ca.valoresCarta({ contrato: contrato?.toJSON() ?? {}, persona: trabajador.Persona.toJSON(), empresa: empresa.toJSON(), cargo: contrato?.Cargo?.nombre ?? "", trabajador: trabajador.toJSON(), fechaCarta: fecha, fechaHechos: fecha_hechos, hechos })
    }
}

function leerDatos(entrada, trabajador) {
    const fecha = entrada?.fecha || hoyChile()
    if (!esFechaValida(fecha)) throw new ValidationError("La fecha de la carta no es válida")
    const fechaHechos = entrada?.fecha_hechos || null
    if (fechaHechos !== null && !esFechaValida(fechaHechos)) throw new ValidationError("La fecha de los hechos no es válida")
    if (fechaHechos && fechaHechos > fecha) throw new ValidationError("Los hechos no pueden ser posteriores a la fecha de la carta")
    if (fecha < trabajador.fecha_ingreso) throw new ValidationError("La carta no puede ser anterior al ingreso del trabajador")
    const hechos = String(entrada?.hechos ?? "").trim().slice(0, 4000) || null
    return { fecha, fecha_hechos: fechaHechos, hechos, copia_inspeccion: entrada?.copia_inspeccion === true }
}

async function baseDePlantilla(plantillaId, empresaId, empresasPermitidas) {
    if (!plantillaId) return { plantilla: null, base: ca.CARTA_TIPO }
    const plantilla = await plantillaPermitida(plantillaId, empresasPermitidas)
    if (plantilla.empresa_id !== empresaId) throw new NotFoundError("Carta tipo no encontrada")
    return { plantilla, base: plantilla }
}

// Vista previa: la carta tipo con los datos, para editarla antes de guardar.
async function vistaPrevia(entrada, empresasPermitidas) {
    const trabajador = await trabajadorPermitido(entrada?.trabajador_id, empresasPermitidas)
    const datos = leerDatos(entrada, trabajador)
    const { base } = await baseDePlantilla(entrada?.plantilla_id, trabajador.empresa_id, empresasPermitidas)
    const { valores } = await valoresDe(trabajador, datos)
    return { ...ca.armarTexto(base, valores), copia_inspeccion: base.copia_inspeccion === true }
}

async function cartaPermitida(id, empresasPermitidas) {
    const carta = await CartaAmonestacion.findByPk(id)
    if (carta === null) throw new NotFoundError("Carta no encontrada")
    const trabajador = await trabajadorPermitido(carta.trabajador_id, empresasPermitidas).catch(() => { throw new NotFoundError("Carta no encontrada") })
    return { carta, trabajador }
}

function validarTexto({ asunto, cuerpo }) {
    if (!asunto || asunto.length > 200) throw new ValidationError("El asunto es obligatorio y no puede superar los 200 caracteres")
    if (!cuerpo) throw new ValidationError("La carta no tiene cuerpo")
    if (cuerpo.length > 12000) throw new ValidationError("El cuerpo supera los 12.000 caracteres")
}

async function crearCarta(entrada, empresasPermitidas, usuarioId) {
    const trabajador = await trabajadorPermitido(entrada?.trabajador_id, empresasPermitidas)
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.GESTIONAR_FICHAS)
    const datos = leerDatos(entrada, trabajador)
    const { plantilla, base } = await baseDePlantilla(entrada?.plantilla_id, trabajador.empresa_id, empresasPermitidas)
    const { valores } = await valoresDe(trabajador, datos)
    const texto = ca.armarTexto({ asunto: entrada?.asunto ?? base.asunto, cuerpo: entrada?.cuerpo ?? base.cuerpo }, valores)
    validarTexto(texto)
    const carta = await CartaAmonestacion.create({ ...datos, trabajador_id: trabajador.id, plantilla_id: plantilla?.id ?? null, asunto: texto.asunto, cuerpo: texto.cuerpo, estado: "borrador", usuario_creo_id: usuarioId })
    return { ...carta.toJSON(), faltan: texto.faltan }
}

async function corregirCarta(id, entrada, empresasPermitidas, usuarioId) {
    const { carta, trabajador } = await cartaPermitida(id, empresasPermitidas)
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.GESTIONAR_FICHAS)
    if (carta.estado !== "borrador") throw new ConflictError("Solo se edita una carta en borrador; una emitida se anula y se hace otra")
    const datos = leerDatos({ fecha: carta.fecha, fecha_hechos: carta.fecha_hechos, hechos: carta.hechos, copia_inspeccion: carta.copia_inspeccion, ...entrada }, trabajador)
    const { valores } = await valoresDe(trabajador, datos)
    const texto = ca.armarTexto({ asunto: entrada?.asunto ?? carta.asunto, cuerpo: entrada?.cuerpo ?? carta.cuerpo }, valores)
    validarTexto(texto)
    await carta.update({ ...datos, asunto: texto.asunto, cuerpo: texto.cuerpo })
    return { ...carta.toJSON(), faltan: texto.faltan }
}

async function emitirCarta(id, empresasPermitidas, usuarioId) {
    const { carta, trabajador } = await cartaPermitida(id, empresasPermitidas)
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.EMITIR_CARTAS)
    if (carta.estado !== "borrador") throw new ConflictError("La carta ya fue emitida o anulada")
    if (`${carta.asunto} ${carta.cuerpo}`.includes(ca.FALTA)) throw new ConflictError("La carta tiene datos sin completar (________): edítala antes de emitirla")
    await carta.update({ estado: "emitida", fecha_emision: hoyChile(), usuario_emitio_id: usuarioId })
    return carta
}

async function registrarEntrega(id, entrada, empresasPermitidas, usuarioId) {
    const { carta, trabajador } = await cartaPermitida(id, empresasPermitidas)
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.GESTIONAR_FICHAS)
    if (carta.estado !== "emitida") throw new ConflictError("Solo se registra la entrega de una carta emitida")
    const entrega = entrada?.entrega
    if (!Object.keys(ca.ENTREGAS).includes(entrega)) throw new ValidationError("Indica cómo se entregó: firmada, se negó a firmar o por correo")
    const fecha = entrada?.fecha_entrega || hoyChile()
    if (!esFechaValida(fecha) || fecha < carta.fecha || fecha > hoyChile()) throw new ValidationError("La fecha de entrega no es válida (desde la fecha de la carta y no futura)")
    const testigo = String(entrada?.testigo ?? "").trim().slice(0, 150) || null
    if (entrega === "se_nego" && !testigo) throw new ValidationError("Si el trabajador se negó a firmar, indica el nombre y RUT del testigo")
    await carta.update({ entrega, fecha_entrega: fecha, testigo: entrega === "se_nego" ? testigo : null })
    return carta
}

async function anularCarta(id, motivo, empresasPermitidas, usuarioId) {
    const { carta, trabajador } = await cartaPermitida(id, empresasPermitidas)
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.GESTIONAR_FICHAS)
    if (carta.estado === "borrador") {
        await carta.destroy()
        return { id: Number(id), eliminada: true }
    }
    // Paquete CF: anular una carta ya emitida (con efecto disciplinario) es de ADMIN o JEFE_RRHH.
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.EMITIR_CARTAS)
    if (carta.estado !== "emitida") throw new ConflictError("La carta ya está anulada")
    const texto = String(motivo ?? "").trim()
    if (texto.length < 5) throw new ValidationError("Indica el motivo de la anulación")
    await carta.update({ estado: "anulada", motivo_anulacion: texto.slice(0, 500) })
    return carta
}

async function listarCartas({ empresa_id, trabajador_id, desde, hasta }, empresasPermitidas) {
    const where = {}
    let trabajadores
    if (trabajador_id) {
        const t = await trabajadorPermitido(trabajador_id, empresasPermitidas)
        trabajadores = [t]
    } else {
        const id = exigirEmpresa(empresa_id, empresasPermitidas)
        trabajadores = await Trabajador.findAll({ where: { empresa_id: id }, include: [Persona] })
    }
    where.trabajador_id = trabajadores.map((t) => t.id)
    if (desde) where.fecha = { ...(where.fecha ?? {}), [Op.gte]: desde }
    if (hasta) where.fecha = { ...(where.fecha ?? {}), [Op.lte]: hasta }
    const cartas = await CartaAmonestacion.findAll({ where, order: [["fecha", "DESC"], ["id", "DESC"]] })
    const porId = new Map(trabajadores.map((t) => [t.id, t]))
    return cartas.map((c) => {
        const p = porId.get(c.trabajador_id).Persona
        return { ...c.toJSON(), trabajador: [p.nombres, p.apellido_paterno, p.apellido_materno].filter(Boolean).join(" "), rut: `${p.rut}-${String(p.dv).toUpperCase()}` }
    })
}

async function documentoCarta(id, empresasPermitidas) {
    const { carta, trabajador } = await cartaPermitida(id, empresasPermitidas)
    const { empresa, contrato } = await valoresDe(trabajador, carta)
    return {
        ...ca.documentoCarta({ carta: carta.toJSON(), persona: trabajador.Persona.toJSON(), empresa: empresa.toJSON(), cargo: contrato?.Cargo?.nombre ?? "" }),
        empresaId: empresa.id,
        archivo: `amonestacion-${carta.id}-${trabajador.Persona.rut}`
    }
}

module.exports = { listarPlantillas, guardarPlantilla, eliminarPlantilla, vistaPrevia, crearCarta, corregirCarta, emitirCarta, registrarEntrega, anularCarta, listarCartas, documentoCarta }
