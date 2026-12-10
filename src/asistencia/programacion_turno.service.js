// Paquete BO: programación de turnos. En una jornada por ciclo, el día 1 del ciclo de cada trabajador (su «grupo» o
// fase), con fecha desde la que rige; la empresa la cambia cuando necesita. El libro de asistencia, la liquidación,
// las vacaciones y el promedio del ciclo la usan a través de tramosDeJornada (libro_asistencia.service.js).
const { Op } = require("sequelize")
const { sequelize } = require("../shared/database.js")
const { ProgramacionTurno, Trabajador, Persona, ContratoTrabajo, PeriodoRemuneracion } = require("../shared/associations.js")
const { NotFoundError, ValidationError, ConflictError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { esFechaValida } = require("../shared/fechas.js")
const { contratoDeLaRelacion } = require("../contratos/contrato_relacion.js")
const { numeroDelCiclo, diaDelCiclo } = require("../contratos/jornada_legal.js")
const { jornadaEn, TIPOS_CON_CICLO } = require("./libro_asistencia.js")

const hoyChile = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
const nombreDe = (p) => [p.nombres, p.apellido_paterno, p.apellido_materno].filter(Boolean).join(" ")
const fechaCorta = (f) => String(f).slice(0, 10).split("-").reverse().join("-")
const esLunes = (fecha) => new Date(`${fecha}T00:00:00Z`).getUTCDay() === 1

async function trabajadorPermitido(id, empresasPermitidas) {
    const trabajador = await Trabajador.findByPk(id, { include: [Persona] })
    if (trabajador === null || !empresasPermitidas.includes(trabajador.empresa_id)) {
        throw new NotFoundError("Trabajador no encontrado")
    }
    return trabajador
}

async function exigirMesAbierto(empresaId, fecha, transaction) {
    const [anio, mes] = fecha.split("-").map(Number)
    const cerrado = await PeriodoRemuneracion.findOne({
        where: { empresa_id: empresaId, estado: "cerrado", [Op.or]: [{ anio: { [Op.gt]: anio } }, { anio, mes: { [Op.gte]: mes } }] },
        order: [["anio", "DESC"], ["mes", "DESC"]], transaction
    })
    if (cerrado) {
        throw new ConflictError(`El periodo ${String(cerrado.mes).padStart(2, "0")}-${cerrado.anio} está cerrado: la programación debe regir desde un mes posterior`)
    }
}

// Jornada (tramo con la programación aplicada) del trabajador en una fecha, o null.
async function jornadaDelTrabajador(trabajador, fecha, transaction) {
    const { tramosDeJornada } = require("./libro_asistencia.service.js")
    const contrato = await contratoDeLaRelacion(ContratoTrabajo, trabajador.id, { transaction })
    if (!contrato) return null
    return jornadaEn(await tramosDeJornada(contrato, transaction), fecha)
}

// Revisa una programación para un trabajador; devuelve el texto del error o null.
async function revisar(trabajador, { vigente_desde, inicio_ciclo }, transaction) {
    if (trabajador.fecha_termino && trabajador.fecha_termino < vigente_desde) return `${nombreDe(trabajador.Persona)}: su relación termina antes del ${fechaCorta(vigente_desde)}`
    const jornada = await jornadaDelTrabajador(trabajador, vigente_desde, transaction)
    if (!jornada || !TIPOS_CON_CICLO.includes(jornada.tipo)) return `${nombreDe(trabajador.Persona)}: su jornada al ${fechaCorta(vigente_desde)} no es por turnos (ciclo)`
    if (["promedio", "rotativa"].includes(jornada.tipo) && !esLunes(inicio_ciclo)) return `${nombreDe(trabajador.Persona)}: su jornada «${jornada.nombre}» se cuenta por semanas: el día 1 del ciclo debe ser un lunes`
    return null
}

function validarEntrada(entrada) {
    const vigenteDesde = entrada?.vigente_desde
    const inicioCiclo = entrada?.inicio_ciclo
    if (typeof vigenteDesde !== "string" || !esFechaValida(vigenteDesde)) throw new ValidationError("Indica desde qué fecha rige la programación")
    if (typeof inicioCiclo !== "string" || !esFechaValida(inicioCiclo)) throw new ValidationError("Indica la fecha en que el trabajador está en el día 1 de su ciclo")
    const observacion = String(entrada?.observacion ?? "").trim().slice(0, 200) || null
    return { vigente_desde: vigenteDesde, inicio_ciclo: inicioCiclo, observacion }
}

async function guardar(trabajadorId, datos, usuarioId, transaction) {
    const existente = await ProgramacionTurno.findOne({ where: { trabajador_id: trabajadorId, vigente_desde: datos.vigente_desde }, transaction })
    if (existente) return await existente.update({ ...datos, usuario_registro_id: usuarioId }, { transaction })
    return await ProgramacionTurno.create({ ...datos, trabajador_id: trabajadorId, usuario_registro_id: usuarioId }, { transaction })
}

// Estado del ciclo en una fecha: { dia, trabaja } o null sin día 1.
function estadoEn(jornada, fecha) {
    if (!jornada || !TIPOS_CON_CICLO.includes(jornada.tipo) || !jornada.inicio_ciclo) return null
    return { dia: numeroDelCiclo(jornada, fecha), trabaja: Boolean(diaDelCiclo(jornada, fecha)?.trabaja) }
}

async function historialTrabajador(trabajadorId, empresasPermitidas, usuarioId) {
    const trabajador = await trabajadorPermitido(trabajadorId, empresasPermitidas)
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.GESTIONAR_FICHAS)
    const hoy = hoyChile()
    // Hoy, o el ingreso si aún no entra, o el término si ya salió.
    const fecha = trabajador.fecha_termino && trabajador.fecha_termino < hoy ? trabajador.fecha_termino : trabajador.fecha_ingreso > hoy ? trabajador.fecha_ingreso : hoy
    const jornada = await jornadaDelTrabajador(trabajador, fecha)
    const historial = await ProgramacionTurno.findAll({ where: { trabajador_id: trabajador.id }, order: [["vigente_desde", "DESC"]] })
    return {
        por_turnos: Boolean(jornada && TIPOS_CON_CICLO.includes(jornada.tipo)),
        jornada: jornada ? { nombre: jornada.nombre, tipo: jornada.tipo, ciclo_dias: jornada.ciclo_dias, inicio_ciclo: jornada.inicio_ciclo } : null,
        hoy: { fecha, ...(estadoEn(jornada, fecha) ?? {}) },
        historial: historial.map((p) => ({ id: p.id, vigente_desde: p.vigente_desde, inicio_ciclo: p.inicio_ciclo, observacion: p.observacion }))
    }
}

async function registrarTrabajador(trabajadorId, entrada, empresasPermitidas, usuarioId) {
    const trabajador = await trabajadorPermitido(trabajadorId, empresasPermitidas)
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.GESTIONAR_FICHAS)
    const datos = validarEntrada(entrada)
    await exigirMesAbierto(trabajador.empresa_id, datos.vigente_desde)
    const error = await revisar(trabajador, datos)
    if (error) throw new ConflictError(error)
    const fila = await guardar(trabajador.id, datos, usuarioId)
    return { id: fila.id, ...datos }
}

async function eliminarProgramacion(id, empresasPermitidas, usuarioId) {
    const fila = await ProgramacionTurno.findByPk(id)
    if (fila === null) throw new NotFoundError("Programación no encontrada")
    const trabajador = await trabajadorPermitido(fila.trabajador_id, empresasPermitidas)
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.GESTIONAR_FICHAS)
    await exigirMesAbierto(trabajador.empresa_id, fila.vigente_desde)
    await fila.destroy()
    return { id: Number(id) }
}

// Trabajadores vigentes con jornada por turnos en una fecha, con su día del ciclo.
async function listarEmpresa({ empresa_id, fecha }, empresasPermitidas, usuarioId) {
    const empresaId = Number(empresa_id)
    if (!Number.isInteger(empresaId) || !empresasPermitidas.includes(empresaId)) throw new NotFoundError("Empresa no encontrada")
    await exigirRol(usuarioId, empresaId, PERMISOS.GESTIONAR_FICHAS)
    const dia = fecha || hoyChile()
    if (!esFechaValida(dia)) throw new ValidationError("La fecha no es válida")
    const trabajadores = await Trabajador.findAll({
        where: { empresa_id: empresaId, estado: { [Op.ne]: "postulante" }, fecha_ingreso: { [Op.lte]: dia }, [Op.or]: [{ fecha_termino: null }, { fecha_termino: { [Op.gte]: dia } }] },
        include: [Persona]
    })
    const programaciones = await ProgramacionTurno.findAll({ where: { trabajador_id: trabajadores.map((t) => t.id), vigente_desde: { [Op.lte]: dia } }, order: [["vigente_desde", "DESC"]] })
    const filas = []
    for (const t of trabajadores) {
        const jornada = await jornadaDelTrabajador(t, dia)
        if (!jornada || !TIPOS_CON_CICLO.includes(jornada.tipo)) continue
        const vigente = programaciones.find((p) => p.trabajador_id === t.id) ?? null
        const estado = estadoEn(jornada, dia)
        filas.push({
            trabajador_id: t.id, nombre: nombreDe(t.Persona), rut: `${t.Persona.rut}-${String(t.Persona.dv).toUpperCase()}`,
            jornada: jornada.nombre, tipo: jornada.tipo, ciclo_dias: jornada.ciclo_dias,
            inicio_ciclo: vigente?.inicio_ciclo ?? null, vigente_desde: vigente?.vigente_desde ?? null,
            de_la_jornada: !vigente && Boolean(jornada.inicio_ciclo), dia: estado?.dia ?? null, trabaja: estado?.trabaja ?? null
        })
    }
    filas.sort((a, b) => a.jornada.localeCompare(b.jornada) || a.nombre.localeCompare(b.nombre))
    return { fecha: dia, filas }
}

// La misma programación para varios trabajadores (todo o nada).
async function registrarVarios(entrada, empresasPermitidas, usuarioId) {
    const empresaId = Number(entrada?.empresa_id)
    if (!Number.isInteger(empresaId) || !empresasPermitidas.includes(empresaId)) throw new NotFoundError("Empresa no encontrada")
    await exigirRol(usuarioId, empresaId, PERMISOS.GESTIONAR_FICHAS)
    const ids = [...new Set(Array.isArray(entrada?.trabajador_ids) ? entrada.trabajador_ids.map(Number) : [])]
    if (ids.length === 0 || ids.some((id) => !Number.isInteger(id) || id < 1)) throw new ValidationError("Marca al menos un trabajador")
    const datos = validarEntrada(entrada)
    await exigirMesAbierto(empresaId, datos.vigente_desde)
    const trabajadores = await Trabajador.findAll({ where: { id: ids, empresa_id: empresaId }, include: [Persona] })
    if (trabajadores.length !== ids.length) throw new NotFoundError("Uno o más trabajadores no se encontraron en la empresa")
    const errores = []
    for (const t of trabajadores) {
        const error = await revisar(t, datos)
        if (error) errores.push(error)
    }
    if (errores.length) throw new ConflictError(`No se registró nada. ${errores.slice(0, 5).join("; ")}${errores.length > 5 ? `; y ${errores.length - 5} más` : ""}`)
    await sequelize.transaction(async (transaction) => {
        for (const t of trabajadores) await guardar(t.id, datos, usuarioId, transaction)
    })
    return { registrados: trabajadores.length, ...datos }
}

module.exports = { historialTrabajador, registrarTrabajador, eliminarProgramacion, listarEmpresa, registrarVarios }
