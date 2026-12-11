// Paquete BO: programación de turnos. En una jornada por ciclo, el día 1 del ciclo de cada trabajador (su «grupo» o
// fase), con fecha desde la que rige; la empresa la cambia cuando necesita. El libro de asistencia, la liquidación,
// las vacaciones y el promedio del ciclo la usan a través de tramosDeJornada (libro_asistencia.service.js).
const { Op } = require("sequelize")
const { sequelize } = require("../shared/database.js")
const { ProgramacionTurno, Trabajador, Persona, ContratoTrabajo, PeriodoRemuneracion, Jornada, Empresa } = require("../shared/associations.js")
const { jornadasPactadas } = require("../contratos/jornadas_alternativas.js")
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

// Revisa una programación para un trabajador; devuelve { error } o { datos } (los datos ajustados a su jornada).
// Paquete BQ: con jornada_id, cambia a esa jornada (una de las pactadas en su contrato a esa fecha); sin ella, solo
// fija el día 1 del ciclo de la jornada que ya rige.
async function revisar(trabajador, datos, transaction) {
    const { vigente_desde, inicio_ciclo, jornada_id } = datos
    const nombre = nombreDe(trabajador.Persona)
    if (trabajador.fecha_termino && trabajador.fecha_termino < vigente_desde) return { error: `${nombre}: su relación termina antes del ${fechaCorta(vigente_desde)}` }
    let jornada
    if (jornada_id) {
        const contrato = await contratoDeLaRelacion(ContratoTrabajo, trabajador.id, { transaction })
        if (!contrato || vigente_desde < contrato.fecha_inicio) return { error: `${nombre}: no tiene un contrato vigente al ${fechaCorta(vigente_desde)}` }
        const { ids } = await jornadasPactadas(contrato, vigente_desde, { transaction })
        if (!ids.includes(Number(jornada_id))) return { error: `${nombre}: esa jornada no está pactada en su contrato (agrégala como alternativa en el contrato o por anexo)` }
        jornada = await Jornada.findByPk(jornada_id, { transaction })
    } else {
        jornada = await jornadaDelTrabajador(trabajador, vigente_desde, transaction)
        if (!jornada || !TIPOS_CON_CICLO.includes(jornada.tipo)) return { error: `${nombre}: su jornada al ${fechaCorta(vigente_desde)} no es por turnos (ciclo); para cambiarlo de jornada, elige la jornada` }
    }
    const conCiclo = TIPOS_CON_CICLO.includes(jornada.tipo)
    if (!conCiclo) return { datos: { ...datos, inicio_ciclo: null } }
    if (!inicio_ciclo && !(jornada_id && jornada.inicio_ciclo)) return { error: `${nombre}: la jornada «${jornada.nombre}» es por turnos: indica su día 1 del ciclo` }
    if (inicio_ciclo && ["promedio", "rotativa"].includes(jornada.tipo) && !esLunes(inicio_ciclo)) return { error: `${nombre}: su jornada «${jornada.nombre}» se cuenta por semanas: el día 1 del ciclo debe ser un lunes` }
    return { datos }
}

function validarEntrada(entrada) {
    const vigenteDesde = entrada?.vigente_desde
    const inicioCiclo = entrada?.inicio_ciclo || null
    const jornadaId = entrada?.jornada_id ? Number(entrada.jornada_id) : null
    if (typeof vigenteDesde !== "string" || !esFechaValida(vigenteDesde)) throw new ValidationError("Indica desde qué fecha rige la programación")
    if (inicioCiclo !== null && (typeof inicioCiclo !== "string" || !esFechaValida(inicioCiclo))) throw new ValidationError("La fecha del día 1 del ciclo no es válida")
    if (jornadaId !== null && (!Number.isInteger(jornadaId) || jornadaId < 1)) throw new ValidationError("Jornada no válida")
    if (jornadaId === null && inicioCiclo === null) throw new ValidationError("Indica el día 1 del ciclo o la jornada que pasa a regir")
    const observacion = String(entrada?.observacion ?? "").trim().slice(0, 200) || null
    return { vigente_desde: vigenteDesde, inicio_ciclo: inicioCiclo, jornada_id: jornadaId, observacion }
}

// Paquete BQ: advertencia si el cambio rige antes de los días de aviso de la empresa (no bloquea).
async function advertenciaAviso(empresaId, vigenteDesde) {
    const empresa = await Empresa.findByPk(empresaId, { attributes: ["dias_aviso_turnos"] })
    const dias = Number(empresa?.dias_aviso_turnos ?? 7)
    if (dias <= 0) return null
    const limite = new Date(`${hoyChile()}T00:00:00Z`)
    limite.setUTCDate(limite.getUTCDate() + dias)
    const minimo = limite.toISOString().slice(0, 10)
    return vigenteDesde < minimo
        ? `El cambio rige el ${fechaCorta(vigenteDesde)}, con menos de ${dias} día${dias === 1 ? "" : "s"} de anticipación: asegúrate de haberlo informado al trabajador por escrito`
        : null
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

// Jornadas pactadas en el contrato vigente del trabajador a una fecha: [{ id, nombre, tipo, ciclo_dias, principal }].
async function jornadasDisponibles(trabajador, fecha) {
    const contrato = await contratoDeLaRelacion(ContratoTrabajo, trabajador.id)
    if (!contrato) return []
    const { principal, ids } = await jornadasPactadas(contrato, fecha > contrato.fecha_inicio ? fecha : contrato.fecha_inicio)
    const jornadas = ids.length ? await Jornada.findAll({ where: { id: ids } }) : []
    return jornadas.map((j) => ({ id: j.id, nombre: j.nombre, tipo: j.tipo, ciclo_dias: j.ciclo_dias, principal: j.id === principal }))
        .sort((a, b) => Number(b.principal) - Number(a.principal) || a.nombre.localeCompare(b.nombre))
}

async function historialTrabajador(trabajadorId, empresasPermitidas, usuarioId) {
    const trabajador = await trabajadorPermitido(trabajadorId, empresasPermitidas)
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.GESTIONAR_FICHAS)
    const hoy = hoyChile()
    // Hoy, o el ingreso si aún no entra, o el término si ya salió.
    const fecha = trabajador.fecha_termino && trabajador.fecha_termino < hoy ? trabajador.fecha_termino : trabajador.fecha_ingreso > hoy ? trabajador.fecha_ingreso : hoy
    const jornada = await jornadaDelTrabajador(trabajador, fecha)
    const historial = await ProgramacionTurno.findAll({ where: { trabajador_id: trabajador.id }, order: [["vigente_desde", "DESC"]] })
    // Paquete BQ: jornadas pactadas en su contrato (principal y alternativas), para elegir a cuál pasa.
    const disponibles = await jornadasDisponibles(trabajador, fecha)
    const nombres = new Map((await Jornada.findAll({ where: { id: [...new Set([...disponibles.map((j) => j.id), ...historial.map((p) => p.jornada_id).filter(Boolean)])] }, attributes: ["id", "nombre"] })).map((j) => [j.id, j.nombre]))
    return {
        por_turnos: Boolean(jornada && TIPOS_CON_CICLO.includes(jornada.tipo)) || disponibles.length > 1,
        jornada: jornada ? { id: jornada.jornada_id, nombre: jornada.nombre, tipo: jornada.tipo, ciclo_dias: jornada.ciclo_dias, inicio_ciclo: jornada.inicio_ciclo } : null,
        jornadas_disponibles: disponibles,
        hoy: { fecha, ...(estadoEn(jornada, fecha) ?? {}) },
        historial: historial.map((p) => ({ id: p.id, vigente_desde: p.vigente_desde, inicio_ciclo: p.inicio_ciclo, jornada_id: p.jornada_id, jornada: p.jornada_id ? nombres.get(p.jornada_id) ?? null : null, observacion: p.observacion }))
    }
}

async function registrarTrabajador(trabajadorId, entrada, empresasPermitidas, usuarioId) {
    const trabajador = await trabajadorPermitido(trabajadorId, empresasPermitidas)
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.GESTIONAR_FICHAS)
    const datos = validarEntrada(entrada)
    await exigirMesAbierto(trabajador.empresa_id, datos.vigente_desde)
    const { error, datos: finales } = await revisar(trabajador, datos)
    if (error) throw new ConflictError(error)
    const fila = await guardar(trabajador.id, finales, usuarioId)
    return { id: fila.id, ...finales, advertencia: await advertenciaAviso(trabajador.empresa_id, finales.vigente_desde) }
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
        if (!jornada) continue
        // Paquete BQ: también quienes tienen jornadas alternativas pactadas (aunque hoy estén en una semanal).
        const disponibles = await jornadasDisponibles(t, dia)
        if (!TIPOS_CON_CICLO.includes(jornada.tipo) && disponibles.length < 2) continue
        const vigente = programaciones.find((p) => p.trabajador_id === t.id) ?? null
        const estado = estadoEn(jornada, dia)
        filas.push({
            trabajador_id: t.id, nombre: nombreDe(t.Persona), rut: `${t.Persona.rut}-${String(t.Persona.dv).toUpperCase()}`,
            jornada: jornada.nombre, jornada_id: jornada.jornada_id, tipo: jornada.tipo, ciclo_dias: jornada.ciclo_dias,
            jornadas_disponibles: disponibles.map((j) => j.id),
            inicio_ciclo: vigente?.inicio_ciclo ?? null, vigente_desde: vigente?.vigente_desde ?? null,
            de_la_jornada: !vigente && Boolean(jornada.inicio_ciclo), por_ciclo: TIPOS_CON_CICLO.includes(jornada.tipo),
            dia: estado?.dia ?? null, trabaja: estado?.trabaja ?? null
        })
    }
    filas.sort((a, b) => a.jornada.localeCompare(b.jornada) || a.nombre.localeCompare(b.nombre))
    // Jornadas que aparecen como pactadas en la lista, para el selector de la programación masiva.
    const ids = [...new Set(filas.flatMap((f) => f.jornadas_disponibles))]
    const jornadas = ids.length ? (await Jornada.findAll({ where: { id: ids }, attributes: ["id", "nombre", "tipo", "ciclo_dias"] })).map((j) => j.toJSON()) : []
    return { fecha: dia, filas, jornadas }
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
    const porTrabajador = []
    for (const t of trabajadores) {
        const { error, datos: finales } = await revisar(t, datos)
        if (error) errores.push(error)
        else porTrabajador.push([t, finales])
    }
    if (errores.length) throw new ConflictError(`No se registró nada. ${errores.slice(0, 5).join("; ")}${errores.length > 5 ? `; y ${errores.length - 5} más` : ""}`)
    await sequelize.transaction(async (transaction) => {
        for (const [t, finales] of porTrabajador) await guardar(t.id, finales, usuarioId, transaction)
    })
    return { registrados: trabajadores.length, ...datos, advertencia: await advertenciaAviso(empresaId, datos.vigente_desde) }
}

module.exports = { historialTrabajador, registrarTrabajador, eliminarProgramacion, listarEmpresa, registrarVarios }
