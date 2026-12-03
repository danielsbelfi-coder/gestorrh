// Paquete BI: asignación masiva de centros de costo (por planilla y por selección en pantalla). Todo o nada.
const { Op } = require("sequelize")
const { sequelize } = require("../shared/database.js")
const { CentroCosto, CentroCostoTrabajador, Trabajador, Persona, PeriodoRemuneracion } = require("../shared/associations.js")
const { NotFoundError, ValidationError, ConflictError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { esFechaValida } = require("../shared/fechas.js")
const { centrosPermitidos } = require("../shared/acceso_centros.js")
const { relacionesVigentes, exigirFilas } = require("../remuneraciones/importacion_condiciones.service.js")
const { validarCentroAsignable, exigirSinCierreDesde, exigirCentroDelUsuario } = require("./centro_costo.service.js")
const importacion = require("./importacion_centros.js")

function exigirEmpresa(empresaId, empresasPermitidas) {
    const id = Number(empresaId)
    if (!Number.isInteger(id) || !empresasPermitidas.includes(id)) {
        throw new NotFoundError("Empresa no encontrada")
    }
    return id
}

const textoPeriodo = (p) => `${String(p.mes).padStart(2, "0")}-${p.anio}`
const nombreDe = (p) => [p.nombres, p.apellido_paterno, p.apellido_materno].filter(Boolean).join(" ")

// Crea la asignación, o reemplaza la de la misma fecha (como asignarCentro).
async function guardarAsignacion({ trabajador_id, centro_costo_id, vigente_desde }, usuarioId, transaction) {
    const existente = await CentroCostoTrabajador.findOne({ where: { trabajador_id, vigente_desde }, transaction })
    if (existente) {
        await existente.update({ centro_costo_id, usuario_registro_id: usuarioId }, { transaction })
    } else {
        await CentroCostoTrabajador.create({ trabajador_id, centro_costo_id, vigente_desde, usuario_registro_id: usuarioId }, { transaction })
    }
}

async function centrosActivos(empresaId) {
    return await CentroCosto.findAll({ where: { empresa_id: empresaId, activo: true }, order: [["codigo", "ASC"], ["nombre", "ASC"]] })
}

// ---------- Planilla ----------

async function importarCentros({ empresa_id, filas, confirmar }, empresasPermitidas, usuarioId) {
    const empresaId = exigirEmpresa(empresa_id, empresasPermitidas)
    await exigirRol(usuarioId, empresaId, PERMISOS.GESTIONAR_FICHAS)
    const [relacionesPorRut, centros, permitidos, cerrados] = await Promise.all([
        relacionesVigentes(empresaId), centrosActivos(empresaId), centrosPermitidos(usuarioId, empresaId),
        PeriodoRemuneracion.findAll({ where: { empresa_id: empresaId, estado: "cerrado" } })
    ])
    const cerradoDesde = (fecha) => {
        const [anio, mes] = fecha.split("-").map(Number)
        const choca = cerrados.filter((p) => p.anio > anio || (p.anio === anio && p.mes >= mes)).sort((a, b) => b.anio - a.anio || b.mes - a.mes)[0]
        return choca ? textoPeriodo(choca) : null
    }
    const revision = importacion.revisarAsignaciones({ filas: exigirFilas(filas), relacionesPorRut, centros, permitidos, cerradoDesde })
    const respuesta = { confirmado: false, total: filas.length, errores: revision.errores, cambios: revision.cambios }
    if (revision.errores.length > 0 || revision.cambios.length === 0 || confirmar !== true) {
        return respuesta
    }
    await sequelize.transaction(async (transaction) => {
        for (const c of revision.cambios) await guardarAsignacion(c, usuarioId, transaction)
    })
    return { ...respuesta, confirmado: true, registrados: revision.cambios.length }
}

async function guiaCentros(empresaId, empresasPermitidas) {
    const id = exigirEmpresa(empresaId, empresasPermitidas)
    const centros = await centrosActivos(id)
    return {
        columnas: importacion.AYUDA_CENTROS.map(([columna, obligatoria, ayuda]) => ({ columna, obligatoria, ayuda })),
        valores: [{ columna: "centro", valores: [...centros.map((c) => c.codigo || c.nombre), "sin centro"] }],
        centros: centros.map((c) => ({ id: c.id, codigo: c.codigo, nombre: c.nombre }))
    }
}

async function plantillaCentros(empresaId, empresasPermitidas) {
    const { generarPlantilla } = require("../trabajadores/plantilla_personas.js")
    const g = await guiaCentros(empresaId, empresasPermitidas)
    return {
        nombre: "plantilla-centros-de-costo.xlsx",
        archivo: await generarPlantilla({ hoja: "Centros", columnas: importacion.COLUMNAS_CENTROS, guia: g.valores, ayuda: importacion.AYUDA_CENTROS })
    }
}

// ---------- Selección en pantalla ----------

// { empresa_id, trabajador_ids: [..], centro_costo_id (null = sin centro), vigente_desde }
async function asignarSeleccion(entrada, empresasPermitidas, usuarioId) {
    const empresaId = exigirEmpresa(entrada?.empresa_id, empresasPermitidas)
    await exigirRol(usuarioId, empresaId, PERMISOS.GESTIONAR_FICHAS)
    const ids = [...new Set(Array.isArray(entrada?.trabajador_ids) ? entrada.trabajador_ids.map(Number) : [])]
    if (ids.length === 0 || ids.some((id) => !Number.isInteger(id) || id < 1)) {
        throw new ValidationError("Marca al menos un trabajador")
    }
    const desde = entrada?.vigente_desde
    if (typeof desde !== "string" || !esFechaValida(desde)) {
        throw new ValidationError("Indica desde qué fecha rige el centro de costo")
    }
    const centroId = entrada?.centro_costo_id === undefined || entrada?.centro_costo_id === "" || entrada?.centro_costo_id === null ? null : Number(entrada.centro_costo_id)
    await exigirCentroDelUsuario(usuarioId, empresaId, centroId)
    await validarCentroAsignable(centroId, empresaId)
    await exigirSinCierreDesde(empresaId, desde)

    const trabajadores = await Trabajador.findAll({ where: { id: { [Op.in]: ids }, empresa_id: empresaId }, include: [Persona] })
    if (trabajadores.length !== ids.length) {
        throw new NotFoundError("Uno o más trabajadores no se encontraron en la empresa")
    }
    const terminados = trabajadores.filter((t) => t.fecha_termino && t.fecha_termino < desde)
    if (terminados.length > 0) {
        throw new ConflictError(`No se asignó nada: ${terminados.map((t) => nombreDe(t.Persona)).join(", ")} termina(n) antes del ${desde.split("-").reverse().join("-")}`)
    }
    await sequelize.transaction(async (transaction) => {
        for (const t of trabajadores) await guardarAsignacion({ trabajador_id: t.id, centro_costo_id: centroId, vigente_desde: desde }, usuarioId, transaction)
    })
    return { asignados: trabajadores.length, centro_costo_id: centroId, vigente_desde: desde }
}

module.exports = { importarCentros, guiaCentros, plantillaCentros, asignarSeleccion }
