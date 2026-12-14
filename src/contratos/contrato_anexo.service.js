const { ContratoAnexo, ContratoTrabajo, Trabajador, Jornada, Persona, Empresa, Cargo, Sucursal } = require("../shared/associations.js")
const { CAMPO_SUCURSAL, valorLugar, leerValorLugar, mismoLugar } = require("./anexo_sucursal.js")
const { lugarDeSucursal, lugarDeCasaMatriz } = require("../empresas/sucursales.js")
const { errorVigenciaAnexo, errorTerminoAnexo, hoyEnChile, limiteHaciaAdelante, LARGO_OBRA } = require("./fechas_contrato.js")
const { esFechaValida } = require("../shared/fechas.js")
const { armarAnexo } = require("./armar_anexo.js")
const { contratoOriginal } = require("./contrato_original.js")
const { COMUNAS } = require("../shared/comunas_lre.js")
const { sequelize } = require("../shared/database.js")
const { NotFoundError, ConflictError, ValidationError } = require("../shared/errors.js")
const { PERMISOS, exigirRol } = require("../shared/permisos.js")
const { Op } = require("sequelize")


// Cambio de plantilla de jornada por anexo. Si la jornada nueva tiene otras horas semanales u otros días que el
// contrato (de lunes a sábado a un 7x7, por ejemplo), el mismo anexo los cambia: el sistema crea los anexos de horas
// y días como acompañantes del anexo de jornada (ver acompanantesDeJornada) y se firman, descartan y anulan con él.
// Los límites legales ya los revisó la plantilla al crearse. Aquí solo se cuida que el tipo de jornada siga calzando
// (parcial hasta 30 horas, completa sobre 30) y que las jornadas alternativas pactadas tengan las horas nuevas.
const HORAS_JORNADA_PARCIAL = 30
async function validarJornadaDelAnexo(valorNuevo, contrato) {
    const jornada = await Jornada.findByPk(Number(valorNuevo))

    if (jornada === null || jornada.empresa_id !== contrato.Trabajador.empresa_id || !jornada.activo) {
        throw new NotFoundError("Jornada no encontrada")
    }
    if (contrato.tipo_jornada === "excluido_limitacion") {
        throw new ConflictError("Un contrato excluido de la limitación de jornada no lleva plantilla de horario")
    }
    if (Number(jornada.id) === Number(contrato.jornada_id)) {
        throw new ConflictError("El contrato ya tiene esa jornada")
    }
    const horas = Number(jornada.horas_semanales)
    if (contrato.tipo_jornada === "parcial" && horas > HORAS_JORNADA_PARCIAL) {
        throw new ConflictError(`La jornada "${jornada.nombre}" es de ${horas} horas y el contrato es de jornada parcial (hasta ${HORAS_JORNADA_PARCIAL}): primero registra y firma el anexo de tipo de jornada`)
    }
    if (contrato.tipo_jornada === "completa" && horas <= HORAS_JORNADA_PARCIAL) {
        throw new ConflictError(`La jornada "${jornada.nombre}" es de ${horas} horas, que corresponde a jornada parcial: primero registra y firma el anexo de tipo de jornada`)
    }
    if (horas !== Number(contrato.horas_semanales)) {
        const alternativas = require("./jornadas_alternativas.js")
        const { ids } = await alternativas.jornadasPactadas(contrato, "9999-12-31")
        const otras = ids.filter((id) => Number(id) !== Number(contrato.jornada_id) && Number(id) !== Number(jornada.id))
        if (otras.length > 0) {
            throw new ConflictError(`El contrato tiene jornadas alternativas pactadas de ${Number(contrato.horas_semanales)} horas: una jornada de ${horas} horas no calza con ellas`)
        }
    }
    return jornada
}

// Anexos de horas y días que el cambio a esta jornada necesita (los que no coinciden con el contrato).
function acompanantesDeJornada(jornada, contrato) {
    const cambios = []
    if (Number(jornada.horas_semanales) !== Number(contrato.horas_semanales)) {
        cambios.push({ campo_modificado: "horas_semanales", valor_nuevo: String(Number(jornada.horas_semanales)) })
    }
    if (Number(jornada.dias_trabajados) !== Number(contrato.dias_trabajados)) {
        cambios.push({ campo_modificado: "dias_trabajados", valor_nuevo: String(Number(jornada.dias_trabajados)) })
    }
    return cambios
}

// Rehace los acompañantes pendientes de un anexo de jornada pendiente (al crearlo o corregirlo).
async function rehacerAcompanantes(principal, jornada, contrato, transaction) {
    await ContratoAnexo.destroy({ where: { anexo_principal_id: principal.id, estado_firma: "pendiente" }, transaction })
    for (const cambio of acompanantesDeJornada(jornada, contrato)) {
        await ContratoAnexo.create({
            contrato_id: contrato.id,
            fecha_vigencia: principal.fecha_vigencia,
            campo_modificado: cambio.campo_modificado,
            valor_anterior: contrato[cambio.campo_modificado],
            valor_nuevo: cambio.valor_nuevo,
            motivo: principal.motivo,
            usuario_creo_id: principal.usuario_creo_id,
            anexo_principal_id: principal.id
        }, { transaction })
    }
}

function exigirNoAcompanante(anexo, accion) {
    if (anexo.anexo_principal_id) {
        throw new ConflictError(`Este anexo es parte del cambio de jornada #${anexo.anexo_principal_id}: se ${accion} junto con ese anexo`)
    }
}

// Paquete BQ: jornada alternativa por anexo: de la empresa, activa, con las horas del contrato y no pactada todavía.
async function validarAlternativaDelAnexo(datos, contrato, { alFirmar = false } = {}) {
    const alternativas = require("./jornadas_alternativas.js")
    const id = Number(datos.valor_nuevo)
    if (!Number.isInteger(id) || id < 1) throw new ValidationError("Elige la jornada alternativa")
    const { principal, ids } = await alternativas.jornadasPactadas(contrato, "9999-12-31")
    await alternativas.validarAlternativas([id], {
        empresaId: contrato.Trabajador.empresa_id, jornadaPrincipalId: principal, horasSemanales: contrato.horas_semanales, tipoJornada: contrato.tipo_jornada
    })
    if (ids.includes(id)) throw new ConflictError("Esa jornada ya está pactada en el contrato")
    if (!alFirmar) {
        const pendiente = await ContratoAnexo.count({ where: { contrato_id: contrato.id, campo_modificado: "jornada_alternativa", valor_nuevo: String(id), estado_firma: "pendiente", ...(datos.id ? { id: { [Op.ne]: datos.id } } : {}) } })
        if (pendiente > 0) throw new ConflictError("Ya hay un anexo pendiente que agrega esa jornada")
    }
    datos.valor_nuevo = String(id)
}

// Código 8 (Previred): paso de plazo fijo u obra o faena a indefinido. Ver «Código 8» en el SPEC.
async function validarConversion(datos, contrato) {
    if (datos.valor_nuevo !== "indefinido") {
        throw new ValidationError("Por anexo, el tipo de contrato solo puede pasar a indefinido")
    }
    if (contrato.tipo_contrato === "indefinido") {
        throw new ConflictError("El contrato ya es indefinido")
    }
    if (!datos.fecha_vigencia || datos.fecha_vigencia < contrato.fecha_inicio) {
        throw new ValidationError("La conversión a indefinido debe regir desde el inicio del contrato o después")
    }
    const pendiente = await ContratoAnexo.count({ where: { contrato_id: contrato.id, campo_modificado: "tipo_contrato", estado_firma: "pendiente" } })
    if (pendiente > 0) {
        throw new ConflictError("El contrato ya tiene un anexo de conversión a indefinido pendiente de firma")
    }
}

// Anexo de sucursal: valor_nuevo llega como "casa_matriz" o el id de una sucursal activa de la empresa, y se guarda
// como el JSON con sucursal, lugar y comuna (ver anexo_sucursal.js).
async function lugarNuevoDelAnexo(valorNuevo, contrato) {
    const empresaId = contrato.Trabajador.empresa_id
    let lugar
    if (valorNuevo === "casa_matriz") {
        lugar = lugarDeCasaMatriz(await Empresa.findByPk(empresaId))
        if (lugar.error) {
            throw new ValidationError(lugar.error)
        }
    } else {
        const sucursal = /^\d+$/.test(String(valorNuevo)) ? await Sucursal.findByPk(valorNuevo) : null
        if (sucursal === null || sucursal.empresa_id !== empresaId || !sucursal.activo) {
            throw new NotFoundError("Sucursal no encontrada")
        }
        lugar = lugarDeSucursal(sucursal)
    }
    if (mismoLugar(contrato, lugar)) {
        throw new ConflictError("El contrato ya tiene ese lugar de trabajo")
    }
    return valorLugar(lugar)
}

const CAMPOS_MODIFICABLES = [
    "sueldo_base",
    "horas_semanales",
    "tipo_jornada",
    "dias_trabajados",
    "funciones",
    "lugar_prestacion_servicios",
    "sistema_remuneracion",
    "periodicidad_pago",
    "fecha_termino",
    "obra_faena_descripcion",
    "comuna_prestacion",
    "jornada_id",
    "tipo_contrato",
    CAMPO_SUCURSAL,
    // Paquete BQ: agrega una jornada alternativa pactada (no cambia la jornada del contrato).
    "jornada_alternativa"
]

// Contrato del anexo, con la relación, si es de una empresa permitida y el usuario puede crear anexos en ella.
async function contratoParaAnexo(contratoId, empresasPermitidas, usuarioId) {
    const contrato = await ContratoTrabajo.findByPk(contratoId, {
        include: [Trabajador]
    })

    if (contrato === null || !empresasPermitidas.includes(contrato.Trabajador.empresa_id)) {
        throw new NotFoundError("Contrato no encontrado")
    }

    await exigirRol(usuarioId, contrato.Trabajador.empresa_id, PERMISOS.CREAR_ANEXO)
    return contrato
}

// Valida un anexo (nuevo o corregido) contra su contrato. Deja en datos el valor nuevo ya normalizado.
async function validarAnexo(datos, contrato) {
    if (contrato.estado !== "vigente") {
        throw new ConflictError("No se puede modificar un contrato que no está vigente")
    }

    if (!CAMPOS_MODIFICABLES.includes(datos.campo_modificado)) {
        throw new ValidationError("Existen parámetros que no pueden ser modificados")
    }

    const errorVigencia = errorVigenciaAnexo(datos.fecha_vigencia, contrato, hoyEnChile())
    if (errorVigencia) {
        throw new ValidationError(errorVigencia)
    }
    if (datos.campo_modificado === "fecha_termino") {
        const errorTermino = errorTerminoAnexo(datos.valor_nuevo, datos.fecha_vigencia, contrato)
        if (errorTermino) {
            throw new ValidationError(errorTermino)
        }
    }

    if (datos.campo_modificado === "comuna_prestacion" && COMUNAS[datos.valor_nuevo] === undefined) {
        throw new ValidationError("La comuna de prestación no está en la tabla de la Dirección del Trabajo")
    }

    if (datos.campo_modificado === "sistema_remuneracion" && datos.valor_nuevo === "hora") {
        throw new ValidationError("El sistema de remuneración por hora corresponde a honorarios, que el sistema todavía no contempla")
    }

    if (datos.campo_modificado === "jornada_id") {
        await validarJornadaDelAnexo(datos.valor_nuevo, contrato)
    }

    if (datos.campo_modificado === "tipo_contrato") {
        await validarConversion(datos, contrato)
    }

    if (datos.campo_modificado === "jornada_alternativa") {
        await validarAlternativaDelAnexo(datos, contrato)
    }

    if (datos.campo_modificado === "fecha_termino" && contrato.tipo_contrato === "indefinido") {
        throw new ConflictError("Un contrato indefinido no tiene fecha de término; el fin de la relación se registra como término en la ficha del trabajador")
    }
    if (datos.campo_modificado === "fecha_termino" && contrato.tipo_contrato === "obra_faena") {
        throw new ConflictError("Un contrato por obra o faena no tiene fecha de término: el anexo cambia la obra, faena o hito que le pone término")
    }
    // Obra, faena o hito: solo en un contrato por obra o faena (por ejemplo, se amplía a la faena siguiente).
    if (datos.campo_modificado === "obra_faena_descripcion") {
        if (contrato.tipo_contrato !== "obra_faena") {
            throw new ConflictError("Solo un contrato por obra o faena tiene una obra, faena o hito de término")
        }
        datos.valor_nuevo = typeof datos.valor_nuevo === "string" ? datos.valor_nuevo.trim() : ""
        if (datos.valor_nuevo === "" || datos.valor_nuevo.length > LARGO_OBRA) {
            throw new ValidationError(`Indica la nueva obra, faena o hito (hasta ${LARGO_OBRA} caracteres)`)
        }
    }

    if (datos.campo_modificado === CAMPO_SUCURSAL) {
        datos.valor_nuevo = await lugarNuevoDelAnexo(datos.valor_nuevo, contrato)
    }
}

const valorAnteriorDe = (campo, contrato) => campo === CAMPO_SUCURSAL ? valorLugar(contrato) : campo === "jornada_alternativa" ? null : contrato[campo]

async function crearAnexo(datos, empresasPermitidas, usuarioId) {
    const contrato = await contratoParaAnexo(datos.contrato_id, empresasPermitidas, usuarioId)
    await validarAnexo(datos, contrato)

    return await sequelize.transaction(async (transaction) => {
        const anexo = await ContratoAnexo.create({
            ...datos, valor_anterior: valorAnteriorDe(datos.campo_modificado, contrato)
        }, {
            fields: [
                "contrato_id",
                "fecha_vigencia",
                "campo_modificado",
                "valor_anterior",
                "valor_nuevo",
                "motivo",
                "usuario_creo_id"
            ],
            transaction
        })
        if (datos.campo_modificado === "jornada_id") {
            await rehacerAcompanantes(anexo, await Jornada.findByPk(Number(datos.valor_nuevo)), contrato, transaction)
        }
        return anexo
    })
}

// Un anexo con la firma pendiente es un borrador: se puede corregir (vigencia, valor nuevo y motivo; el campo no
// cambia: para otro campo se descarta y se crea otro) o descartar. Uno firmado no se toca: su cambio ya rige y se
// modifica con otro anexo.
async function anexoPendiente(contratoId, anexoId, empresasPermitidas, usuarioId) {
    const contrato = await contratoParaAnexo(contratoId, empresasPermitidas, usuarioId)
    const anexo = await ContratoAnexo.findOne({ where: { id: anexoId, contrato_id: contrato.id } })
    if (anexo === null) {
        throw new NotFoundError("Anexo no encontrado")
    }
    if (anexo.estado_firma !== "pendiente") {
        throw new ConflictError(anexo.estado_firma === "firmado"
            ? "El anexo ya está firmado y su cambio rige: para modificarlo, crea otro anexo"
            : "El anexo fue descartado")
    }
    return { contrato, anexo }
}

async function corregirAnexo(contratoId, anexoId, datos, empresasPermitidas, usuarioId) {
    const { contrato, anexo } = await anexoPendiente(contratoId, anexoId, empresasPermitidas, usuarioId)
    exigirNoAcompanante(anexo, "corrige")
    const finales = {
        id: anexo.id,
        campo_modificado: anexo.campo_modificado,
        fecha_vigencia: datos.fecha_vigencia ?? anexo.fecha_vigencia,
        valor_nuevo: datos.valor_nuevo ?? anexo.valor_nuevo,
        motivo: typeof datos.motivo === "string" && datos.motivo.trim() !== "" ? datos.motivo.trim() : anexo.motivo
    }
    await validarAnexo(finales, contrato)
    return await sequelize.transaction(async (transaction) => {
        await anexo.update({
            fecha_vigencia: finales.fecha_vigencia,
            valor_nuevo: finales.valor_nuevo,
            motivo: finales.motivo,
            valor_anterior: valorAnteriorDe(anexo.campo_modificado, contrato)
        }, { transaction })
        if (anexo.campo_modificado === "jornada_id") {
            await rehacerAcompanantes(anexo, await Jornada.findByPk(Number(finales.valor_nuevo)), contrato, transaction)
        }
        return anexo
    })
}

// Descartar: queda «rechazado» (como las renovaciones pendientes al pasar a indefinido), para que conste.
async function descartarAnexo(contratoId, anexoId, empresasPermitidas, usuarioId) {
    const { anexo } = await anexoPendiente(contratoId, anexoId, empresasPermitidas, usuarioId)
    exigirNoAcompanante(anexo, "descarta")
    return await sequelize.transaction(async (transaction) => {
        await ContratoAnexo.update({ estado_firma: "rechazado" }, { where: { anexo_principal_id: anexo.id, estado_firma: "pendiente" }, transaction })
        return await anexo.update({ estado_firma: "rechazado" }, { transaction })
    })
}

// Fecha en que las partes firmaron el anexo (la del documento). Sin fecha, hoy. No antes del inicio del contrato ni
// más de un año después de hoy (mismo tope de digitación que las vigencias).
function fechaFirmaAnexo(fechaFirma, contrato) {
    if (fechaFirma === undefined || fechaFirma === null || fechaFirma === "") {
        return hoyEnChile()
    }
    if (!esFechaValida(fechaFirma) || fechaFirma < contrato.fecha_inicio) {
        throw new ValidationError("La fecha de firma del anexo debe ser válida (AAAA-MM-DD) y no anterior al inicio del contrato")
    }
    if (fechaFirma > limiteHaciaAdelante(hoyEnChile())) {
        throw new ValidationError("La fecha de firma del anexo es más de un año posterior a hoy: revisa el año")
    }
    return fechaFirma
}

// Corrige la fecha de firma de un anexo ya firmado (un error de digitación): solo cambia la fecha del documento,
// no lo que el anexo modificó ni desde cuándo rige.
async function corregirFechaFirmaAnexo(contratoId, anexoId, fechaFirma, empresasPermitidas, usuarioId) {
    const contrato = await ContratoTrabajo.findByPk(contratoId, { include: [Trabajador] })
    if (contrato === null || !empresasPermitidas.includes(contrato.Trabajador.empresa_id)) {
        throw new NotFoundError("Contrato no encontrado")
    }
    await exigirRol(usuarioId, contrato.Trabajador.empresa_id, PERMISOS.FIRMAR_ANEXO)
    const anexo = await ContratoAnexo.findOne({ where: { id: anexoId, contrato_id: contrato.id } })
    if (anexo === null) {
        throw new NotFoundError("Anexo no encontrado")
    }
    if (anexo.estado_firma !== "firmado") {
        throw new ConflictError("Solo un anexo firmado tiene fecha de firma; uno pendiente la recibe al firmarse")
    }
    if (fechaFirma === undefined || fechaFirma === null || fechaFirma === "") {
        throw new ValidationError("Indica la fecha de firma (AAAA-MM-DD)")
    }
    return await anexo.update({ fecha_firma: fechaFirmaAnexo(fechaFirma, contrato) })
}

async function firmarAnexo(id, empresasPermitidas, usuarioId, fechaFirma) {
    const anexo = await ContratoAnexo.findByPk(id)
    if (anexo === null) {
        throw new NotFoundError("Anexo no encontrado")
    }
    const contrato = await ContratoTrabajo.findByPk(anexo.contrato_id, {
        include: [Trabajador]
    })
    if (!empresasPermitidas.includes(contrato.Trabajador.empresa_id)) {
        throw new NotFoundError("Anexo no encontrado")
    }
    await exigirRol(usuarioId, contrato.Trabajador.empresa_id, PERMISOS.FIRMAR_ANEXO)
    fechaFirma = fechaFirmaAnexo(fechaFirma, contrato)

    if (anexo.estado_firma !== "pendiente") {
        throw new ConflictError("El anexo ya fue procesado")
    }
    exigirNoAcompanante(anexo, "firma")
    if (contrato.estado !== "vigente") {
        throw new ConflictError("El contrato ya no está vigente (terminado o anulado): el anexo no se puede firmar")
    }

    let jornadaDelAnexo = null
    if (anexo.campo_modificado === "jornada_id") {
        jornadaDelAnexo = await validarJornadaDelAnexo(anexo.valor_nuevo, contrato)
    }
    if (anexo.campo_modificado === "jornada_alternativa") {
        await validarAlternativaDelAnexo({ valor_nuevo: anexo.valor_nuevo }, contrato, { alFirmar: true })
    }
    if (anexo.campo_modificado === "tipo_contrato" && contrato.tipo_contrato === "indefinido") {
        throw new ConflictError("El contrato ya es indefinido")
    }
    if (["fecha_termino", "obra_faena_descripcion"].includes(anexo.campo_modificado) && contrato.tipo_contrato === "indefinido") {
        throw new ConflictError("El contrato ya es indefinido: este anexo de duración no se puede firmar")
    }

    await sequelize.transaction(async (t) => {
        // Cambio de jornada: primero las horas y los días (acompañantes), con los valores de la jornada al firmar.
        if (jornadaDelAnexo) {
            await rehacerAcompanantes(anexo, jornadaDelAnexo, contrato, t)
            for (const acompanante of await ContratoAnexo.findAll({ where: { anexo_principal_id: anexo.id, estado_firma: "pendiente" }, order: [["id", "ASC"]], transaction: t })) {
                await acompanante.update({ valor_anterior: contrato[acompanante.campo_modificado], estado_firma: "firmado", fecha_firma: fechaFirma, usuario_firmo_id: usuarioId }, { transaction: t })
                await contrato.update({ [acompanante.campo_modificado]: acompanante.valor_nuevo }, { transaction: t })
            }
        }
        const esSucursal = anexo.campo_modificado === CAMPO_SUCURSAL
        const alternativa = anexo.campo_modificado === "jornada_alternativa"
        await anexo.update({
            valor_anterior: esSucursal ? valorLugar(contrato) : alternativa ? null : contrato[anexo.campo_modificado],
            estado_firma: "firmado",
            fecha_firma: fechaFirma,
            usuario_firmo_id: usuarioId
        },
            {
                transaction: t
            }
        )
        // El contrato firmado no se reescribe: queda el original (ver contrato_original.js) y su estado vigente
        // se lleva en esta fila. Al pasar a indefinido, la fecha de término del plazo fijo deja de regir
        // (fechaTerminoVigente), pero se conserva para el documento original.
        // El anexo de sucursal cambia tres campos a la vez: sucursal, lugar y comuna de prestación.
        const lugar = esSucursal ? leerValorLugar(anexo.valor_nuevo) : null
        // Paquete BQ: la jornada alternativa no cambia ningún campo del contrato (se lee de los anexos firmados).
        if (!alternativa) await contrato.update(esSucursal ? {
            sucursal_id: lugar.sucursal_id,
            lugar_prestacion_servicios: lugar.lugar_prestacion_servicios,
            comuna_prestacion: lugar.comuna_prestacion
        } : {
            [anexo.campo_modificado]: anexo.valor_nuevo
        },
            {
                transaction: t
            },
        )
        // Una renovación (fecha de término) o un cambio de obra que quedó pendiente ya no corresponde en un contrato indefinido.
        if (anexo.campo_modificado === "tipo_contrato") {
            await ContratoAnexo.update({ estado_firma: "rechazado" }, {
                where: { contrato_id: contrato.id, campo_modificado: ["fecha_termino", "obra_faena_descripcion"], estado_firma: "pendiente" },
                transaction: t
            })
        }

    })
    return anexo
}

// Documento del anexo (PDF): la modificación con la comparecencia de las partes; el contrato no se reescribe.
async function documentoAnexo(contratoId, anexoId, empresasPermitidas) {
    // Paquete AS: el PDF de un anexo anulado se sigue pudiendo descargar (consta lo que se firmó).
    let anexo = await ContratoAnexo.unscoped().findOne({ where: { id: anexoId, contrato_id: contratoId } })
    // Un anexo de horas o días que acompaña a un cambio de jornada no tiene documento propio: es el del cambio de jornada.
    if (anexo?.anexo_principal_id) {
        anexo = await ContratoAnexo.unscoped().findOne({ where: { id: anexo.anexo_principal_id, contrato_id: contratoId } })
    }
    const contrato = anexo && await ContratoTrabajo.findByPk(contratoId, { include: [Cargo, { model: Trabajador, include: [Persona] }] })
    if (!contrato || !empresasPermitidas.includes(contrato.Trabajador.empresa_id)) {
        throw new NotFoundError("Anexo no encontrado")
    }
    const empresa = await Empresa.findByPk(contrato.Trabajador.empresa_id)
    const anexos = await ContratoAnexo.findAll({ where: { contrato_id: contrato.id } })
    const original = contratoOriginal(contrato.toJSON(), anexos.map((a) => a.toJSON()))
    const jornadaNueva = ["jornada_id", "jornada_alternativa"].includes(anexo.campo_modificado) ? await Jornada.findByPk(Number(anexo.valor_nuevo)) : null

    return { ...armarAnexo({
        anexo: anexo.toJSON(),
        contrato: contrato.toJSON(),
        tipoOriginal: original.tipo_contrato,
        persona: contrato.Trabajador.Persona.toJSON(),
        empresa: empresa.toJSON(),
        cargo: contrato.Cargo?.nombre ?? "",
        jornadaNueva: jornadaNueva ? jornadaNueva.toJSON() : null,
        conduce: contrato.Cargo?.conduce ?? null
    }), empresaId: empresa.id }
}

async function listarAnexos(contratoId, empresasPermitidas) {
    const contrato = await ContratoTrabajo.findByPk(contratoId, {
        include: [Trabajador]
    })

    if (contrato === null || !empresasPermitidas.includes(contrato.Trabajador.empresa_id)) {
        throw new NotFoundError("Contrato no encontrado")
    }

    // Paquete AS: la lista muestra también los anulados (con su motivo).
    return await ContratoAnexo.unscoped().findAll({
        where: { contrato_id: contrato.id },
        order: [["fecha_vigencia", "ASC"], ["id", "ASC"]]
    })
}

// ¿El contrato tiene hoy el valor que dejó este anexo? (números comparados como números: 600000 = "600000.00").
function rigeEnElContrato(anexo, contrato) {
    if (anexo.campo_modificado === CAMPO_SUCURSAL) {
        const nuevo = leerValorLugar(anexo.valor_nuevo)
        return nuevo !== null && mismoLugar(contrato, nuevo)
    }
    const actual = contrato[anexo.campo_modificado]
    const nuevo = anexo.valor_nuevo
    const numero = (v) => (v !== null && v !== undefined && String(v).trim() !== "" && !Number.isNaN(Number(v)) ? Number(v) : null)
    if (numero(actual) !== null && numero(nuevo) !== null) {
        return numero(actual) === numero(nuevo)
    }
    return String(actual ?? "") === String(nuevo ?? "")
}

// Paquete AS: anular un anexo firmado por error (como «Anular (error)» de un contrato). El anexo queda guardado con
// su firma, el motivo y la fecha, y el contrato vuelve al valor anterior. Condiciones:
// - ADMIN o JEFE_RRHH (FIRMAR_ANEXO), contrato vigente, motivo de al menos 5 caracteres;
// - es el último anexo firmado de ese campo (si hay otro posterior, se anula primero ese);
// - no se usó en un periodo cerrado ni en un finiquito: ahí corresponde otro anexo que corrija.
// Las liquidaciones de periodos abiertos desde la vigencia se avisan para recalcularlas.
async function anularAnexo(contratoId, anexoId, motivo, empresasPermitidas, usuarioId) {
    const contrato = await ContratoTrabajo.findByPk(contratoId, { include: [Trabajador] })
    if (contrato === null || !empresasPermitidas.includes(contrato.Trabajador.empresa_id)) {
        throw new NotFoundError("Contrato no encontrado")
    }
    await exigirRol(usuarioId, contrato.Trabajador.empresa_id, PERMISOS.FIRMAR_ANEXO)
    const anexo = await ContratoAnexo.unscoped().findOne({ where: { id: anexoId, contrato_id: contrato.id } })
    if (anexo === null) {
        throw new NotFoundError("Anexo no encontrado")
    }
    if (anexo.fecha_anulacion) {
        throw new ConflictError("El anexo ya está anulado")
    }
    if (anexo.estado_firma !== "firmado") {
        throw new ConflictError("Solo se anula un anexo firmado; uno pendiente se corrige o se descarta")
    }
    if (contrato.estado !== "vigente") {
        throw new ConflictError("El contrato ya no está vigente (terminado o anulado): sus anexos no se anulan")
    }
    if (typeof motivo !== "string" || motivo.trim().length < 5) {
        throw new ValidationError("Indica el motivo de la anulación (al menos 5 caracteres)")
    }
    exigirNoAcompanante(anexo, "anula")

    const campo = anexo.campo_modificado
    // Cambio de jornada: sus horas y días se anulan con él (cada uno debe seguir siendo el último de su campo).
    const acompanantes = campo === "jornada_id" ? await ContratoAnexo.findAll({ where: { anexo_principal_id: anexo.id, estado_firma: "firmado" } }) : []
    // Paquete BQ: una jornada alternativa no se anula si la programación de turnos la usa.
    if (campo === "jornada_alternativa") {
        const { ProgramacionTurno } = require("../shared/associations.js")
        const usada = await ProgramacionTurno.findOne({ where: { trabajador_id: contrato.trabajador_id, jornada_id: Number(anexo.valor_nuevo), vigente_desde: { [Op.gte]: contrato.fecha_inicio } } })
        if (usada) throw new ConflictError(`La programación de turnos usa esa jornada desde el ${String(usada.vigente_desde).split("-").reverse().join("-")}: elimina o cambia esa programación primero`)
    }
    const posterior = campo === "jornada_alternativa" ? null : await ContratoAnexo.findOne({
        where: {
            contrato_id: contrato.id,
            campo_modificado: campo,
            estado_firma: "firmado",
            id: { [Op.ne]: anexo.id },
            [Op.or]: [{ fecha_vigencia: { [Op.gt]: anexo.fecha_vigencia } }, { fecha_vigencia: anexo.fecha_vigencia, id: { [Op.gt]: anexo.id } }]
        }
    })
    if (posterior || (campo !== "jornada_alternativa" && !rigeEnElContrato(anexo, contrato))) {
        throw new ConflictError(`Hay un anexo posterior que cambia el mismo dato${posterior ? ` (#${posterior.id}, rige desde ${String(posterior.fecha_vigencia).split("-").reverse().join("-")})` : ""}: anúlalo primero, o corrige con un anexo nuevo`)
    }
    for (const acompanante of acompanantes) {
        const posteriorDelCampo = await ContratoAnexo.findOne({
            where: {
                contrato_id: contrato.id,
                campo_modificado: acompanante.campo_modificado,
                estado_firma: "firmado",
                id: { [Op.ne]: acompanante.id },
                [Op.or]: [{ fecha_vigencia: { [Op.gt]: acompanante.fecha_vigencia } }, { fecha_vigencia: acompanante.fecha_vigencia, id: { [Op.gt]: acompanante.id } }]
            }
        })
        if (posteriorDelCampo || !rigeEnElContrato(acompanante, contrato)) {
            throw new ConflictError(`Hay un anexo posterior que cambia ${acompanante.campo_modificado === "horas_semanales" ? "las horas semanales" : "los días trabajados"}${posteriorDelCampo ? ` (#${posteriorDelCampo.id})` : ""}: anúlalo primero, o corrige con un anexo nuevo`)
        }
    }

    const { Liquidacion, PeriodoRemuneracion, Finiquito } = require("../shared/associations.js")
    const anio = Number(String(anexo.fecha_vigencia).slice(0, 4))
    const mes = Number(String(anexo.fecha_vigencia).slice(5, 7))
    const desdeVigencia = { [Op.or]: [{ anio: { [Op.gt]: anio } }, { anio, mes: { [Op.gte]: mes } }] }
    const usadas = await Liquidacion.findAll({
        where: { trabajador_id: contrato.trabajador_id, vigente: true },
        include: [{ model: PeriodoRemuneracion, where: desdeVigencia, required: true }]
    })
    const cerradas = usadas.filter((l) => l.PeriodoRemuneracion.estado === "cerrado")
    if (cerradas.length > 0) {
        const p = cerradas[0].PeriodoRemuneracion
        throw new ConflictError(`El anexo ya se usó en el periodo cerrado ${String(p.mes).padStart(2, "0")}-${p.anio}: no se anula; corrige con un anexo nuevo`)
    }
    if (await Finiquito.count({ where: { trabajador_id: contrato.trabajador_id } }) > 0) {
        throw new ConflictError("El trabajador tiene un finiquito registrado: el anexo no se anula; si hay que corregir el finiquito, elimínalo primero")
    }

    const hoy = hoyEnChile()
    await sequelize.transaction(async (transaction) => {
        await anexo.update({ fecha_anulacion: hoy, motivo_anulacion: motivo.trim(), usuario_anulo_id: usuarioId }, { transaction })
        if (campo === CAMPO_SUCURSAL) {
            const lugar = leerValorLugar(anexo.valor_anterior) ?? {}
            await contrato.update({
                sucursal_id: lugar.sucursal_id ?? null,
                lugar_prestacion_servicios: lugar.lugar_prestacion_servicios ?? contrato.lugar_prestacion_servicios,
                comuna_prestacion: lugar.comuna_prestacion ?? null
            }, { transaction })
        } else if (campo !== "jornada_alternativa") {
            await contrato.update({ [campo]: anexo.valor_anterior }, { transaction })
        }
        for (const acompanante of acompanantes) {
            await acompanante.update({ fecha_anulacion: hoy, motivo_anulacion: motivo.trim(), usuario_anulo_id: usuarioId }, { transaction })
            await contrato.update({ [acompanante.campo_modificado]: acompanante.valor_anterior }, { transaction })
        }
    })

    const avisos = usadas.map((l) => `Recalcula la liquidación de ${String(l.PeriodoRemuneracion.mes).padStart(2, "0")}-${l.PeriodoRemuneracion.anio}: se calculó con el anexo anulado`)
    if (campo === "tipo_contrato") {
        avisos.push("El contrato vuelve a su tipo anterior. Las renovaciones que se descartaron al pasar a indefinido siguen descartadas: si corresponde, crea un anexo nuevo")
    }
    return { anexo, avisos }
}

module.exports = {
    acompanantesDeJornada,
    anularAnexo,
    rigeEnElContrato,
    documentoAnexo,
    crearAnexo,
    corregirAnexo,
    descartarAnexo,
    corregirFechaFirmaAnexo,
    firmarAnexo,
    listarAnexos
}