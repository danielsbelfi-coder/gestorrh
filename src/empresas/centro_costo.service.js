// Paquete AR: centros de costo de la empresa y el centro de cada trabajador. Ver «Paquete AR» en el SPEC.
const { Op } = require("sequelize")
const { CentroCosto, CentroCostoTrabajador, Trabajador, PeriodoRemuneracion } = require("../shared/associations.js")
const { NotFoundError, ConflictError, ValidationError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { esFechaValida } = require("../shared/fechas.js")
const { validarCentro, centroDelMes } = require("./centros_costo.js")
const { centrosPermitidos } = require("../shared/acceso_centros.js")

function exigirEmpresa(empresaId, empresasPermitidas) {
    const id = Number(empresaId)
    if (!Number.isInteger(id) || !empresasPermitidas.includes(id)) {
        throw new NotFoundError("Empresa no encontrada")
    }
    return id
}

async function guardar(accion) {
    try {
        return await accion()
    } catch (error) {
        if (error.name === "SequelizeUniqueConstraintError") {
            throw new ConflictError("Ya existe un centro de costo con ese código o nombre en la empresa")
        }
        throw error
    }
}

// Activos primero y por código.
async function listarCentros(empresaId, empresasPermitidas, usuarioId) {
    const empresa = exigirEmpresa(empresaId, empresasPermitidas)
    const centros = await CentroCosto.findAll({ where: { empresa_id: empresa }, order: [["activo", "DESC"], ["codigo", "ASC"]] })
    // Paquete AW: un usuario limitado solo ve (y elige) sus centros.
    const permitidos = usuarioId ? await centrosPermitidos(usuarioId, empresa) : null
    return permitidos ? centros.filter((c) => permitidos.has(c.id)) : centros
}

// Paquete AW: un usuario limitado a ciertos centros solo asigna uno de los suyos (nunca «sin centro»).
async function exigirCentroDelUsuario(usuarioId, empresaId, centroId) {
    const permitidos = await centrosPermitidos(usuarioId, empresaId)
    if (permitidos && (centroId === null || !permitidos.has(Number(centroId)))) {
        throw new ValidationError("Elige uno de tus centros de costo: tu usuario está limitado a ellos")
    }
}

async function crearCentro(entrada, empresasPermitidas, usuarioId) {
    const empresa = exigirEmpresa(entrada?.empresa_id, empresasPermitidas)
    await exigirRol(usuarioId, empresa, PERMISOS.GESTIONAR_CENTROS_COSTO)
    const { datos, errores } = validarCentro(entrada ?? {}, { crear: true })
    if (errores.length > 0) {
        throw new ValidationError(errores.join(". "))
    }
    return await guardar(() => CentroCosto.create({ ...datos, empresa_id: empresa }, { fields: ["empresa_id", "codigo", "nombre"] }))
}

async function obtenerCentro(id, empresasPermitidas) {
    const centro = /^[1-9]\d*$/.test(String(id)) ? await CentroCosto.findByPk(id) : null
    if (centro === null || !empresasPermitidas.includes(centro.empresa_id)) {
        throw new NotFoundError("Centro de costo no encontrado")
    }
    return centro
}

// Editar o desactivar. Un centro inactivo no se asigna a nadie más; los que ya lo tienen lo conservan.
async function actualizarCentro(id, entrada, empresasPermitidas, usuarioId) {
    const centro = await obtenerCentro(id, empresasPermitidas)
    await exigirRol(usuarioId, centro.empresa_id, PERMISOS.GESTIONAR_CENTROS_COSTO)
    const { datos, errores } = validarCentro(entrada ?? {})
    if (errores.length > 0) {
        throw new ValidationError(errores.join(". "))
    }
    return await guardar(() => centro.update(datos, { fields: ["codigo", "nombre", "activo"] }))
}

async function obtenerTrabajador(trabajadorId, empresasPermitidas) {
    const trabajador = /^[1-9]\d*$/.test(String(trabajadorId)) ? await Trabajador.findByPk(trabajadorId) : null
    if (trabajador === null || !empresasPermitidas.includes(trabajador.empresa_id)) {
        throw new NotFoundError("Trabajador no encontrado")
    }
    return trabajador
}

// Historial del trabajador, del más reciente al más antiguo, con código y nombre del centro.
async function historialTrabajador(trabajadorId, empresasPermitidas) {
    const trabajador = await obtenerTrabajador(trabajadorId, empresasPermitidas)
    return await CentroCostoTrabajador.findAll({
        where: { trabajador_id: trabajador.id },
        include: [{ model: CentroCosto, attributes: ["id", "codigo", "nombre", "activo"] }],
        order: [["vigente_desde", "DESC"]]
    })
}

// Un cambio que rige desde un mes ya cerrado (o anterior a uno cerrado) movería los totales de ese mes: no se permite.
async function exigirSinCierreDesde(empresaId, fecha, transaction) {
    const anio = Number(fecha.slice(0, 4))
    const mes = Number(fecha.slice(5, 7))
    const cerrado = await PeriodoRemuneracion.findOne({
        where: {
            empresa_id: empresaId,
            estado: "cerrado",
            [Op.or]: [{ anio: { [Op.gt]: anio } }, { anio, mes: { [Op.gte]: mes } }]
        },
        order: [["anio", "DESC"], ["mes", "DESC"]],
        transaction
    })
    if (cerrado) {
        throw new ConflictError(`El periodo ${String(cerrado.mes).padStart(2, "0")}-${cerrado.anio} está cerrado: el cambio de centro de costo debe regir desde un mes posterior`)
    }
}

async function validarCentroAsignable(centroCostoId, empresaId, transaction) {
    if (centroCostoId === null) {
        return null
    }
    const centro = /^[1-9]\d*$/.test(String(centroCostoId)) ? await CentroCosto.findByPk(centroCostoId, { transaction }) : null
    if (centro === null || centro.empresa_id !== empresaId) {
        throw new ValidationError("El centro de costo no existe en la empresa del trabajador")
    }
    if (!centro.activo) {
        throw new ConflictError("El centro de costo está inactivo")
    }
    return centro
}

// Asigna (o quita, con centro_costo_id null) el centro desde una fecha. Si ya hay una asignación en esa misma
// fecha, se reemplaza.
async function asignarCentro(trabajadorId, entrada, empresasPermitidas, usuarioId, { transaction, sinPermiso = false } = {}) {
    const trabajador = await obtenerTrabajador(trabajadorId, empresasPermitidas)
    if (!sinPermiso) {
        await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.GESTIONAR_FICHAS)
    }
    const desde = entrada?.vigente_desde
    if (typeof desde !== "string" || !esFechaValida(desde)) {
        throw new ValidationError("Indique desde qué fecha rige el centro de costo (AAAA-MM-DD)")
    }
    const centroId = entrada?.centro_costo_id === undefined || entrada?.centro_costo_id === "" ? null : entrada.centro_costo_id
    await exigirCentroDelUsuario(usuarioId, trabajador.empresa_id, centroId)
    await validarCentroAsignable(centroId, trabajador.empresa_id, transaction)
    await exigirSinCierreDesde(trabajador.empresa_id, desde, transaction)

    const existente = await CentroCostoTrabajador.findOne({ where: { trabajador_id: trabajador.id, vigente_desde: desde }, transaction })
    if (existente) {
        return await existente.update({ centro_costo_id: centroId === null ? null : Number(centroId), usuario_registro_id: usuarioId }, { transaction })
    }
    return await CentroCostoTrabajador.create({
        trabajador_id: trabajador.id,
        centro_costo_id: centroId === null ? null : Number(centroId),
        vigente_desde: desde,
        usuario_registro_id: usuarioId
    }, { transaction })
}

async function eliminarAsignacion(id, empresasPermitidas, usuarioId) {
    const asignacion = /^[1-9]\d*$/.test(String(id)) ? await CentroCostoTrabajador.findByPk(id, { include: [Trabajador] }) : null
    if (asignacion === null || !empresasPermitidas.includes(asignacion.Trabajador.empresa_id)) {
        throw new NotFoundError("Asignación no encontrada")
    }
    await exigirRol(usuarioId, asignacion.Trabajador.empresa_id, PERMISOS.GESTIONAR_FICHAS)
    await exigirSinCierreDesde(asignacion.Trabajador.empresa_id, String(asignacion.vigente_desde).slice(0, 10))
    await asignacion.destroy()
    return { eliminada: true }
}

// Centro de cada trabajador en el mes del periodo: Map trabajador_id → { id, codigo, nombre } | null.
async function centrosDelPeriodo(periodo, trabajadorIds) {
    const ids = [...new Set(trabajadorIds)]
    const resultado = new Map(ids.map((id) => [id, null]))
    if (ids.length === 0) {
        return resultado
    }
    const [historial, trabajadores, centros] = await Promise.all([
        CentroCostoTrabajador.findAll({ where: { trabajador_id: { [Op.in]: ids } }, attributes: ["trabajador_id", "centro_costo_id", "vigente_desde"] }),
        Trabajador.findAll({ where: { id: { [Op.in]: ids } }, attributes: ["id", "fecha_termino"] }),
        CentroCosto.findAll({ where: { empresa_id: periodo.empresa_id }, attributes: ["id", "codigo", "nombre"] })
    ])
    const centroPorId = new Map(centros.map((c) => [c.id, { id: c.id, codigo: c.codigo, nombre: c.nombre }]))
    const terminoPorId = new Map(trabajadores.map((t) => [t.id, t.fecha_termino]))
    for (const id of ids) {
        const propio = historial.filter((h) => h.trabajador_id === id)
        const centroId = centroDelMes(propio, periodo.anio, periodo.mes, terminoPorId.get(id))
        resultado.set(id, centroId === null ? null : centroPorId.get(centroId) ?? null)
    }
    return resultado
}

// Centro vigente hoy de cada trabajador de la empresa: [{ trabajador_id, centro_costo_id, codigo, nombre }].
async function centrosActuales(empresaId, empresasPermitidas, hoy) {
    const empresa = exigirEmpresa(empresaId, empresasPermitidas)
    const historial = await CentroCostoTrabajador.findAll({
        attributes: ["trabajador_id", "centro_costo_id", "vigente_desde"],
        include: [{ model: Trabajador, attributes: [], where: { empresa_id: empresa }, required: true }]
    })
    const centros = new Map((await CentroCosto.findAll({ where: { empresa_id: empresa } })).map((c) => [c.id, c]))
    const porTrabajador = new Map()
    for (const fila of historial) {
        porTrabajador.set(fila.trabajador_id, [...(porTrabajador.get(fila.trabajador_id) ?? []), fila])
    }
    const { centroEnFecha } = require("./centros_costo.js")
    return [...porTrabajador.entries()].map(([trabajadorId, filas]) => {
        const centro = centros.get(centroEnFecha(filas, hoy)) ?? null
        return { trabajador_id: trabajadorId, centro_costo_id: centro?.id ?? null, codigo: centro?.codigo ?? null, nombre: centro?.nombre ?? null }
    })
}

// Para el contrato nuevo: revisa el centro y la fecha antes de crear el contrato (para no dejarlo a medias).
async function validarAsignacionInicial(empresaId, centroCostoId, desde, usuarioId) {
    if (usuarioId) {
        await exigirCentroDelUsuario(usuarioId, empresaId, centroCostoId)
    }
    await validarCentroAsignable(centroCostoId, empresaId)
    if (typeof desde === "string" && esFechaValida(desde)) {
        await exigirSinCierreDesde(empresaId, desde)
    }
}

// ¿La fila (con trabajador_id) pasa el filtro de centro? filtro: undefined (todos), null (sin centro) o un id.
function pasaFiltro(centro, filtro) {
    if (filtro === undefined) {
        return true
    }
    return filtro === null ? centro === null : centro?.id === filtro
}

module.exports = {
    listarCentros,
    crearCentro,
    actualizarCentro,
    obtenerCentro,
    historialTrabajador,
    asignarCentro,
    eliminarAsignacion,
    centrosDelPeriodo,
    pasaFiltro,
    validarCentroAsignable,
    exigirSinCierreDesde,
    exigirCentroDelUsuario,
    validarAsignacionInicial,
    centrosActuales
}
