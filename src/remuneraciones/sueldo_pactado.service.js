// Paquete BB: sueldo pactado por trabajador (historial y cálculo del mes). Ver sueldo_pactado.js.
const { Op } = require("sequelize")
const { SueldoPactado, Trabajador, ConceptoRemuneracion, PeriodoRemuneracion } = require("../shared/associations.js")
const { NotFoundError, ConflictError, ValidationError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { esFechaValida } = require("../shared/fechas.js")
const { validarPactado, pactadoDelMes } = require("./sueldo_pactado.js")

async function obtenerTrabajador(id, empresasPermitidas) {
    const trabajador = /^[1-9]\d*$/.test(String(id)) ? await Trabajador.findByPk(id) : null
    if (trabajador === null || !empresasPermitidas.includes(trabajador.empresa_id)) {
        throw new NotFoundError("Trabajador no encontrado")
    }
    return trabajador
}

async function historialPactado(trabajadorId, empresasPermitidas) {
    const trabajador = await obtenerTrabajador(trabajadorId, empresasPermitidas)
    return await SueldoPactado.findAll({
        where: { trabajador_id: trabajador.id },
        include: [{ model: ConceptoRemuneracion, attributes: ["id", "codigo", "nombre", "imponible", "tributable"] }],
        order: [["vigente_desde", "DESC"]]
    })
}

// Un cambio desde un mes cerrado (o anterior a uno cerrado) cambiaría liquidaciones ya cerradas: no se permite.
async function exigirSinCierreDesde(empresaId, fecha) {
    const anio = Number(fecha.slice(0, 4))
    const mes = Number(fecha.slice(5, 7))
    const cerrado = await PeriodoRemuneracion.findOne({
        where: { empresa_id: empresaId, estado: "cerrado", [Op.or]: [{ anio: { [Op.gt]: anio } }, { anio, mes: { [Op.gte]: mes } }] },
        order: [["anio", "DESC"], ["mes", "DESC"]]
    })
    if (cerrado) {
        throw new ConflictError(`El periodo ${String(cerrado.mes).padStart(2, "0")}-${cerrado.anio} está cerrado: el pactado debe regir desde un mes posterior`)
    }
}

// entrada: { tipo: liquido | imponible | sin_pactado, monto, concepto_id, vigente_desde }. Reemplaza la de la misma fecha.
async function guardarPactado(trabajadorId, entrada, empresasPermitidas, usuarioId) {
    const trabajador = await obtenerTrabajador(trabajadorId, empresasPermitidas)
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.CALCULAR_LIQUIDACION)
    const desde = entrada?.vigente_desde
    if (typeof desde !== "string" || !esFechaValida(desde)) {
        throw new ValidationError("Indica desde qué fecha rige (AAAA-MM-DD)")
    }
    let datos
    if (entrada?.tipo === "sin_pactado") {
        datos = { tipo: "sin_pactado", monto: null, concepto_id: null }
    } else {
        const concepto = /^[1-9]\d*$/.test(String(entrada?.concepto_id ?? "")) ? await ConceptoRemuneracion.findByPk(entrada.concepto_id) : null
        if (concepto && concepto.empresa_id !== null && concepto.empresa_id !== trabajador.empresa_id) {
            throw new ValidationError("El concepto no es de la empresa del trabajador")
        }
        const errores = validarPactado({ tipo: entrada?.tipo, monto: entrada?.monto, concepto })
        if (errores.length > 0) {
            throw new ValidationError(errores.join(". "))
        }
        datos = { tipo: entrada.tipo, monto: Number(entrada.monto), concepto_id: concepto.id }
    }
    await exigirSinCierreDesde(trabajador.empresa_id, desde)
    const existente = await SueldoPactado.findOne({ where: { trabajador_id: trabajador.id, vigente_desde: desde } })
    if (existente) {
        return await existente.update({ ...datos, usuario_registro_id: usuarioId })
    }
    return await SueldoPactado.create({ trabajador_id: trabajador.id, vigente_desde: desde, usuario_registro_id: usuarioId, ...datos })
}

async function eliminarPactado(id, empresasPermitidas, usuarioId) {
    const fila = /^[1-9]\d*$/.test(String(id)) ? await SueldoPactado.findByPk(id, { include: [Trabajador] }) : null
    if (fila === null || !empresasPermitidas.includes(fila.Trabajador.empresa_id)) {
        throw new NotFoundError("Pactado no encontrado")
    }
    await exigirRol(usuarioId, fila.Trabajador.empresa_id, PERMISOS.CALCULAR_LIQUIDACION)
    await exigirSinCierreDesde(fila.Trabajador.empresa_id, String(fila.vigente_desde).slice(0, 10))
    await fila.destroy()
    return { eliminado: true }
}

// Para la liquidación: el pactado del mes con su concepto, o null.
async function pactadoDelPeriodo(trabajador, periodo) {
    const historial = await SueldoPactado.findAll({ where: { trabajador_id: trabajador.id }, include: [ConceptoRemuneracion] })
    const vigente = pactadoDelMes(historial, periodo.anio, periodo.mes, trabajador.fecha_termino)
    return vigente ? { tipo: vigente.tipo, monto: Number(vigente.monto), concepto: vigente.ConceptoRemuneracion, desde: vigente.vigente_desde } : null
}

module.exports = { historialPactado, guardarPactado, eliminarPactado, pactadoDelPeriodo }
