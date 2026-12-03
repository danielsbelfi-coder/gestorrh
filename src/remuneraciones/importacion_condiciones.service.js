// Paquete BC: carga masiva de sueldos pactados y de variables permanentes. Ver importacion_condiciones.js.
const { Op } = require("sequelize")
const { sequelize } = require("../shared/database.js")
const { Trabajador, Persona, ConceptoRemuneracion, PeriodoRemuneracion, SueldoPactado, VariableRecurrente } = require("../shared/associations.js")
const { NotFoundError, ValidationError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { validarPactado } = require("./sueldo_pactado.js")
const condiciones = require("./importacion_condiciones.js")

function exigirEmpresa(empresaId, empresasPermitidas) {
    const id = Number(empresaId)
    if (!Number.isInteger(id) || !empresasPermitidas.includes(id)) {
        throw new NotFoundError("Empresa no encontrada")
    }
    return id
}

function exigirFilas(filas) {
    if (!Array.isArray(filas) || filas.some((f) => f === null || typeof f !== "object")) {
        throw new ValidationError("La planilla no se pudo leer: se esperaba una lista de filas")
    }
    return filas
}

// Trabajadores vigentes (no postulantes ni terminados) por «rut-dv»: la relación más reciente.
async function relacionesVigentes(empresaId) {
    const trabajadores = await Trabajador.findAll({ where: { empresa_id: empresaId, estado: { [Op.ne]: "postulante" } }, include: [Persona], order: [["fecha_ingreso", "DESC"]] })
    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
    const mapa = new Map()
    for (const t of trabajadores) {
        if (t.fecha_termino && t.fecha_termino < hoy) continue
        const clave = `${t.Persona.rut}-${String(t.Persona.dv).toUpperCase()}`
        if (!mapa.has(clave)) {
            mapa.set(clave, { id: t.id, nombre: [t.Persona.nombres, t.Persona.apellido_paterno, t.Persona.apellido_materno].filter(Boolean).join(" "), fecha_termino: t.fecha_termino })
        }
    }
    return mapa
}

async function periodosCerrados(empresaId) {
    return (await PeriodoRemuneracion.findAll({ where: { empresa_id: empresaId, estado: "cerrado" } })).map((p) => ({ anio: p.anio, mes: p.mes }))
}

const textoPeriodo = (p) => `${String(p.mes).padStart(2, "0")}-${p.anio}`

// ---------- Sueldos pactados ----------

async function conceptosParaPactado(empresaId) {
    const todos = await ConceptoRemuneracion.findAll({ where: { [Op.or]: [{ empresa_id: null }, { empresa_id: empresaId }], tipo: "haber", activo: true, calculado_por_sistema: false }, order: [["nombre", "ASC"]] })
    return todos.filter((c) => validarPactado({ tipo: "liquido", monto: 1, concepto: c }).length === 0)
}

async function importarPactados({ empresa_id, filas, confirmar }, empresasPermitidas, usuarioId) {
    const empresaId = exigirEmpresa(empresa_id, empresasPermitidas)
    await exigirRol(usuarioId, empresaId, PERMISOS.CALCULAR_LIQUIDACION)
    const [relacionesPorRut, conceptos, cerrados] = await Promise.all([relacionesVigentes(empresaId), conceptosParaPactado(empresaId), periodosCerrados(empresaId)])
    // Un cambio desde un mes cerrado o anterior a uno cerrado no se acepta (igual que en la ficha).
    const cerradoDesde = (fecha) => {
        const [anio, mes] = fecha.split("-").map(Number)
        const choca = cerrados.filter((p) => p.anio > anio || (p.anio === anio && p.mes >= mes)).sort((a, b) => b.anio - a.anio || b.mes - a.mes)[0]
        return choca ? textoPeriodo(choca) : null
    }
    const revision = condiciones.revisarPactados({ filas: exigirFilas(filas), relacionesPorRut, conceptos, cerradoDesde })
    const respuesta = { confirmado: false, total: filas.length, errores: revision.errores, cambios: revision.cambios }
    if (revision.errores.length > 0 || revision.cambios.length === 0 || confirmar !== true) {
        return respuesta
    }
    await sequelize.transaction(async (transaction) => {
        for (const c of revision.cambios) {
            const datos = { tipo: c.tipo, monto: c.tipo === "sin_pactado" ? null : c.monto, concepto_id: c.concepto_id, usuario_registro_id: usuarioId }
            const existente = await SueldoPactado.findOne({ where: { trabajador_id: c.trabajador_id, vigente_desde: c.vigente_desde }, transaction })
            if (existente) await existente.update(datos, { transaction })
            else await SueldoPactado.create({ ...datos, trabajador_id: c.trabajador_id, vigente_desde: c.vigente_desde }, { transaction })
        }
    })
    return { ...respuesta, confirmado: true, registrados: revision.cambios.length }
}

// ---------- Variables permanentes ----------

async function conceptosParaPermanente(empresaId) {
    return await ConceptoRemuneracion.findAll({
        where: { [Op.or]: [{ empresa_id: null }, { empresa_id: empresaId }], tipo: { [Op.in]: ["haber", "descuento"] }, activo: true, calculado_por_sistema: false, recargo_hora_extra: null },
        order: [["tipo", "ASC"], ["nombre", "ASC"]]
    })
}

async function importarPermanentes({ empresa_id, filas, confirmar }, empresasPermitidas, usuarioId) {
    const empresaId = exigirEmpresa(empresa_id, empresasPermitidas)
    await exigirRol(usuarioId, empresaId, PERMISOS.APROBAR_VARIABLES)
    const [relacionesPorRut, conceptos, cerrados] = await Promise.all([relacionesVigentes(empresaId), conceptosParaPermanente(empresaId), periodosCerrados(empresaId)])
    const mesCerrado = (desdeMes) => {
        const [anio, mes] = desdeMes.split("-").map(Number)
        const p = cerrados.find((x) => x.anio === anio && x.mes === mes)
        return p ? textoPeriodo(p) : null
    }
    const revision = condiciones.revisarPermanentes({ filas: exigirFilas(filas), relacionesPorRut, conceptos, mesCerrado })
    const respuesta = { confirmado: false, total: filas.length, errores: revision.errores, cambios: revision.cambios }
    if (revision.errores.length > 0 || revision.cambios.length === 0 || confirmar !== true) {
        return respuesta
    }
    await sequelize.transaction(async (transaction) => {
        for (const c of revision.cambios) {
            await VariableRecurrente.create({
                trabajador_id: c.trabajador_id, concepto_id: c.concepto_id, tipo: c.tipo, monto: c.monto, cuotas: c.cuotas,
                proporcional: c.proporcional, desde_mes: c.desde_mes, hasta_mes: c.hasta_mes, glosa: c.glosa, usuario_creo_id: usuarioId
            }, { transaction })
        }
        // Agrega las nuevas a los meses abiertos que les tocan (como al crear una en pantalla).
        const { materializarAbiertos } = require("./variable_recurrente.service.js")
        for (const trabajadorId of new Set(revision.cambios.map((c) => c.trabajador_id))) {
            await materializarAbiertos(empresaId, trabajadorId, transaction)
        }
    })
    return { ...respuesta, confirmado: true, registrados: revision.cambios.length }
}

// ---------- Guía y plantilla ----------

async function guia(tipo, empresaId, empresasPermitidas) {
    const id = exigirEmpresa(empresaId, empresasPermitidas)
    const pactados = tipo === "pactados"
    const conceptos = pactados ? await conceptosParaPactado(id) : await conceptosParaPermanente(id)
    const valores = pactados
        ? [{ columna: "tipo", valores: ["liquido", "imponible", "sin pactado"] }, { columna: "concepto", valores: conceptos.map((c) => c.nombre) }]
        : [{ columna: "concepto", valores: conceptos.map((c) => c.nombre) }, { columna: "tipo", valores: ["permanente", "cuotas"] }, { columna: "proporcional", valores: ["sí", "no"] }]
    const ayuda = pactados ? condiciones.AYUDA_PACTADOS : condiciones.AYUDA_PERMANENTES
    return {
        columnas: ayuda.map(([columna, obligatoria, texto]) => ({ columna, obligatoria, ayuda: texto })),
        valores,
        conceptos: conceptos.map((c) => ({ nombre: c.nombre, codigo: c.codigo, tipo: c.tipo, imponible: c.imponible }))
    }
}

async function plantilla(tipo, empresaId, empresasPermitidas) {
    const { generarPlantilla } = require("../trabajadores/plantilla_personas.js")
    const g = await guia(tipo, empresaId, empresasPermitidas)
    const pactados = tipo === "pactados"
    return {
        nombre: pactados ? "plantilla-sueldos-pactados.xlsx" : "plantilla-variables-permanentes.xlsx",
        archivo: await generarPlantilla({
            hoja: pactados ? "Pactados" : "Permanentes",
            columnas: pactados ? condiciones.COLUMNAS_PACTADOS : condiciones.COLUMNAS_PERMANENTES,
            guia: g.valores,
            ayuda: pactados ? condiciones.AYUDA_PACTADOS : condiciones.AYUDA_PERMANENTES
        })
    }
}

module.exports = { importarPactados, importarPermanentes, guia, plantilla, relacionesVigentes, exigirFilas }
