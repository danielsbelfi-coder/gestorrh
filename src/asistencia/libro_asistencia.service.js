const { Op } = require("sequelize")
const { Trabajador, ContratoTrabajo, ContratoAnexo, Jornada, Asistencia, LicenciaMedica } = require("../shared/associations.js")
const { Feriado } = require("../calendario/feriado.model.js")
const { feriadosAplicables } = require("../calendario/feriado_calculo.js")
const { calcularLibro, aplicarProgramacion } = require("./libro_asistencia.js")
const { NotFoundError, ValidationError } = require("../shared/errors.js")
const { terminoEfectivo } = require("../contratos/contrato_original.js")

function rangoDelMes(anio, mes) {
    const mm = String(mes).padStart(2, "0")
    const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate()
    return { primerDia: `${anio}-${mm}-01`, ultimoDia: `${anio}-${mm}-${String(ultimo).padStart(2, "0")}` }
}

// El contrato que rige el mes: el más reciente (no anulado) que se cruza con el mes. Un plazo fijo que pasó a
// indefinido por anexo conserva su fecha de término original, pero ya no rige (terminoEfectivo).
async function contratoDelMes(trabajadorId, primerDia, ultimoDia, transaction) {
    return await ContratoTrabajo.findOne({
        where: {
            trabajador_id: trabajadorId,
            estado: { [Op.ne]: "anulado" },
            fecha_inicio: { [Op.lte]: ultimoDia },
            [Op.or]: [{ fecha_termino: null }, { fecha_termino: { [Op.gte]: primerDia } }, { tipo_contrato: "indefinido" }]
        },
        order: [["fecha_inicio", "DESC"]],
        transaction
    })
}

// Tramos de jornada del contrato: la inicial y cada cambio por anexo firmado (campo jornada_id).
async function tramosDeJornada(contrato, transaction) {
    const anexos = await ContratoAnexo.findAll({
        where: { contrato_id: contrato.id, campo_modificado: "jornada_id", estado_firma: "firmado" },
        order: [["fecha_vigencia", "ASC"], ["id", "ASC"]],
        transaction
    })

    const tramos = anexos.length === 0
        ? [{ desde: "0000-01-01", jornadaId: contrato.jornada_id }]
        : [{ desde: "0000-01-01", jornadaId: anexos[0].valor_anterior },
            ...anexos.map((a) => ({ desde: a.fecha_vigencia, jornadaId: a.valor_nuevo }))]

    // Paquete BO: programación de turnos del trabajador (su día 1 del ciclo desde cada fecha). Paquete BQ: también la
    // jornada alternativa que rige desde cada fecha; un cambio de jornada solo cuenta dentro de este contrato (las
    // alternativas son de cada contrato).
    const { ProgramacionTurno } = require("./programacion_turno.model.js")
    const programaciones = (await ProgramacionTurno.findAll({
        where: { trabajador_id: contrato.trabajador_id },
        attributes: ["vigente_desde", "inicio_ciclo", "jornada_id"], transaction
    })).map((p) => ({ vigente_desde: String(p.vigente_desde).slice(0, 10), inicio_ciclo: p.inicio_ciclo, jornada_id: String(p.vigente_desde).slice(0, 10) >= String(contrato.fecha_inicio).slice(0, 10) ? p.jornada_id : null }))

    const ids = [...new Set([...tramos.map((t) => Number(t.jornadaId)), ...programaciones.map((p) => Number(p.jornada_id))].filter((id) => id > 0))]
    const jornadas = ids.length === 0 ? [] : await Jornada.findAll({ where: { id: ids }, transaction })
    const porId = new Map(jornadas.map((j) => [j.id, j]))

    return aplicarProgramacion(tramos.map((t) => tramoDeJornada(porId.get(Number(t.jornadaId)) ?? null, t.desde)), programaciones.map((p) => ({
        vigente_desde: p.vigente_desde,
        inicio_ciclo: p.inicio_ciclo,
        ...(p.jornada_id && porId.get(Number(p.jornada_id)) ? { tramo: tramoDeJornada(porId.get(Number(p.jornada_id)), p.vigente_desde) } : {})
    })))
}

// Datos de una jornada que usan el libro, la liquidación y las vacaciones.
function tramoDeJornada(jornada, desde) {
    return {
        desde,
        dias: jornada ? jornada.dias : null,
        tipo: jornada?.tipo ?? "semanal",
        ciclo_dias: jornada?.ciclo_dias ?? 7,
        inicio_ciclo: jornada?.inicio_ciclo ?? null,
        dias_trabajados: jornada ? Number(jornada.dias_trabajados) : null,
        horas_mensuales: jornada?.horas_mensuales ? Number(jornada.horas_mensuales) : null,
        jornada_id: jornada?.id ?? null,
        nombre: jornada?.nombre ?? null,
        festivos: jornada?.festivos ?? "descanso",
        festivo_compensacion: jornada?.festivo_compensacion ?? "descanso",
        dias_adicionales_feriado: jornada?.dias_adicionales_feriado ? Number(jornada.dias_adicionales_feriado) : 0
    }
}

// Libro del mes de un trabajador (sin revisar permisos: lo usan obtenerLibro y la generación del resumen).
async function libroDelTrabajador(trabajador, anio, mes, transaction, { conSemanas = true } = {}) {
    const { primerDia, ultimoDia } = rangoDelMes(anio, mes)
    const contrato = await contratoDelMes(trabajador.id, primerDia, ultimoDia, transaction)

    // En serie: dentro de una transacción las consultas comparten la misma conexión.
    const feriados = await Feriado.findAll({ where: { fecha: { [Op.between]: [primerDia, ultimoDia] } }, transaction })
    const licencias = await LicenciaMedica.findAll({
        where: { trabajador_id: trabajador.id, fecha_inicio: { [Op.lte]: ultimoDia }, fecha_termino: { [Op.gte]: primerDia } },
        transaction
    })
    const marcas = await Asistencia.findAll({ where: { trabajador_id: trabajador.id, fecha: { [Op.between]: [primerDia, ultimoDia] } }, transaction })

    if (contrato === null) {
        const vacio = calcularLibro({ anio, mes, desde: "9999-12-31", marcas: marcas.map((m) => m.toJSON()) })
        return { ...vacio, contrato: null, tramos: [], advertencias: ["El trabajador no tiene contrato en este mes"] }
    }

    const tramos = await tramosDeJornada(contrato, transaction)
    // Paquete AN: medio día de feriado por horas extra compensadas (solicitud aprobada, sin marca en el libro).
    const { Vacacion } = require("../shared/associations.js")
    const mediosDias = (await Vacacion.findAll({ where: { trabajador_id: trabajador.id, estado: "aprobada", medio_dia: true, desde: { [Op.between]: [primerDia, ultimoDia] } }, transaction }))
        .map((v) => ({ fecha: String(v.desde).slice(0, 10), minutos: Number(v.minutos ?? 0) }))
    const libro = calcularLibro({
        mediosDias,
        anio,
        mes,
        desde: contrato.fecha_inicio,
        hasta: terminoEfectivo(contrato, trabajador),
        tramosJornada: tramos,
        feriados: feriadosAplicables(feriados.map((f) => f.toJSON()), contrato.comuna_prestacion ?? null),
        licencias: licencias.map((l) => l.toJSON()),
        marcas: marcas.map((m) => m.toJSON())
    })

    // Paquete CG: choferes del art. 25: días de trabajo y descanso programados y avisos contra los turnos registrados.
    if (tramos.some((t) => t.tipo === "art25")) {
        await marcarProgramacionArt25(libro, trabajador.id, primerDia, ultimoDia, transaction, tramos)
    }

    // Paquete AE: descanso dominical de los exceptuados del art. 38 (dos domingos libres al mes).
    const { reglasDomingo, avisoDosDomingos } = require("./domingos_art38.js")
    const reglas = reglasDomingo(contrato)
    const domingosDelMes = libro.dias.filter((d) => d.diaSemana === 7).length
    const avisoDomingos = avisoDosDomingos(reglas, libro.totales, domingosDelMes)
    if (avisoDomingos !== null) {
        libro.advertencias.push(avisoDomingos)
    }
    libro.domingos = { ...reglas, libres: libro.totales.domingos_libres, trabajados: libro.totales.domingos_trabajados }

    // Jornada en promedio (22 bis): máximo de 52 h semanales entre ordinarias y extra (art. 31). Se revisan las semanas
    // que terminan en el mes, con los días del mes anterior para la primera (paquete AB).
    if (conSemanas && tramos.some((t) => t.tipo === "promedio")) {
        const { semanasSobreMaximo } = require("./promedio_ciclo.js")
        const anterior = await libroDelTrabajador(trabajador, mes === 1 ? anio - 1 : anio, mes === 1 ? 12 : mes - 1, transaction, { conSemanas: false })
        libro.advertencias.push(...semanasSobreMaximo({ dias: [...anterior.dias, ...libro.dias], tramos, desde: primerDia, hasta: ultimoDia }))
    }

    if (!contrato.comuna_prestacion) {
        libro.advertencias.push("El contrato no tiene comuna de prestación: solo se consideran los feriados nacionales")
    }

    return {
        ...libro,
        contrato: { id: contrato.id, comuna_prestacion: contrato.comuna_prestacion, tipo_jornada: contrato.tipo_jornada, cargo_id: contrato.cargo_id ?? null },
        tramos: tramos.map(({ desde, jornada_id, nombre, tipo, ciclo_dias, inicio_ciclo, dias_trabajados, horas_mensuales, festivos, festivo_compensacion }) => ({ desde, jornada_id, nombre, tipo, ciclo_dias, inicio_ciclo, dias_trabajados, horas_mensuales, festivos, festivo_compensacion }))
    }
}

// Paquete CG: en los días del art. 25 (esperado «turnos»), lo programado (trabaja / descansa) y su aviso.
// Paquete CU: también los feriados de un tramo del art. 25 (el libro los deja como «feriado», pero el chofer puede estar
// programado para trabajarlos o descansarlos); antes solo se marcaban los días «turnos» y el feriado trabajado se veía
// como descanso en la grilla.
async function marcarProgramacionArt25(libro, trabajadorId, primerDia, ultimoDia, transaction, tramos = []) {
    const { ProgramacionDia } = require("./programacion_dia.model.js")
    const { TurnoConduccion } = require("../shared/associations.js")
    const { avisoDelDia } = require("./programacion_dias.js")
    const { hoyEnChile } = require("../contratos/fechas_contrato.js")
    const programados = new Map((await ProgramacionDia.findAll({ where: { trabajador_id: trabajadorId, fecha: { [Op.between]: [primerDia, ultimoDia] } }, transaction }))
        .map((p) => [String(p.fecha).slice(0, 10), p.trabaja]))
    const turnos = new Map()
    for (const t of await TurnoConduccion.findAll({ where: { trabajador_id: trabajadorId, fecha: { [Op.between]: [primerDia, ultimoDia] } }, attributes: ["fecha"], transaction })) {
        const f = String(t.fecha).slice(0, 10)
        turnos.set(f, (turnos.get(f) ?? 0) + 1)
    }
    const hoy = hoyEnChile()
    const esArt25 = (fecha) => [...tramos].reverse().find((t) => String(t.desde) <= fecha)?.tipo === "art25"
    for (const dia of libro.dias) {
        const tipo = dia.esperado?.tipo
        if (tipo !== "turnos" && !(tipo === "feriado" && esArt25(dia.fecha))) continue
        const programado = programados.has(dia.fecha) ? programados.get(dia.fecha) : null
        dia.esperado = { ...dia.esperado, programado }
        const aviso = avisoDelDia({ fecha: dia.fecha, programado, turnos: turnos.get(dia.fecha) ?? 0, hoy, justificado: Boolean(dia.marca) })
        if (aviso) dia.advertencias.push(aviso)
    }
}

async function obtenerLibro({ trabajador_id, anio, mes }, empresasPermitidas) {
    const año = Number(anio)
    const numeroMes = Number(mes)
    if (!Number.isInteger(año) || año < 2000 || año > 2100 || !Number.isInteger(numeroMes) || numeroMes < 1 || numeroMes > 12) {
        throw new ValidationError("Indica el año y el mes")
    }

    const trabajador = await Trabajador.findByPk(trabajador_id)
    if (trabajador === null || !empresasPermitidas.includes(trabajador.empresa_id)) {
        throw new NotFoundError("Trabajador no encontrado")
    }

    const libro = await libroDelTrabajador(trabajador, año, numeroMes)
    // Paquete AD: saldo de días de descanso compensatorio por festivos trabajados (si corresponde).
    const { festivosDelMes } = require("./festivos_compensatorios.service.js")
    const festivos = await festivosDelMes(trabajador, año, numeroMes, libro.tramos)
    // Paquete AF: avance de los 7 domingos del art. 38 bis (N° 7 sin excepciones).
    let domingos38bis = null
    if (libro.contrato) {
        const contrato = await ContratoTrabajo.findByPk(libro.contrato.id)
        const d38 = require("./domingos_38bis.service.js")
        if (d38.aplica(contrato)) {
            const { ultimoDia } = rangoDelMes(año, numeroMes)
            const termino = trabajador.fecha_termino ? String(trabajador.fecha_termino).slice(0, 10) : null
            domingos38bis = await d38.progreso38bis(trabajador, contrato, termino && termino < ultimoDia ? termino : ultimoDia)
            libro.advertencias.push(...d38.avisos38bis(domingos38bis, ultimoDia))
        }
    }
    return { trabajador_id: trabajador.id, anio: año, mes: numeroMes, ...libro, festivos, domingos38bis }
}

module.exports = {
    rangoDelMes,
    contratoDelMes, tramosDeJornada, tramoDeJornada, obtenerLibro, libroDelTrabajador }
