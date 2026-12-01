// Compensación de horas extra con días adicionales de feriado (art. 32 inc. 4°, paquete AM). Ver compensacion_he.js.
const { Op } = require("sequelize")
const { CompensacionHorasExtra, Vacacion, Trabajador, ContratoTrabajo, Jornada } = require("../shared/associations.js")
const { NotFoundError, ConflictError, ValidationError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { sequelize } = require("../shared/database.js")
const { contratoDeLaRelacion } = require("../contratos/contrato_relacion.js")
const c = require("./compensacion_he.js")

const mesDe = (periodo) => `${periodo.anio}-${String(periodo.mes).padStart(2, "0")}`

// Horas de un día de feriado: las semanales del contrato divididas por los días de trabajo a la semana de su jornada.
async function horasDiaDe(contrato) {
    const jornada = contrato.jornada_id ? await Jornada.findByPk(contrato.jornada_id) : null
    const dias = Number(jornada?.dias_trabajados ?? 0) > 0 ? Number(jornada.dias_trabajados) : 5
    return Math.round(Number(contrato.horas_semanales) / dias * 100) / 100
}

// Movimientos: lo ganado (compensaciones registradas) y los usos (solicitudes de tipo compensacion_he; aprobadas
// solas o también las pendientes, para no comprometer dos veces el mismo saldo).
async function movimientos(trabajadorId, { conPendientes = false, excluir = null, transaction } = {}) {
    // Una fila por recargo (paquete AN: 50 % y 100 %), para pagar cada parte con su recargo si vence.
    const ganados = (await CompensacionHorasExtra.findAll({ where: { trabajador_id: trabajadorId }, transaction })).flatMap((g) => {
        const base = { id: g.id, mes: String(g.mes).slice(0, 7), periodo_id: g.periodo_id }
        const filas = []
        if (Number(g.horas) > 0) {
            filas.push({ ...base, recargo: 50, horas: Number(g.horas), minutos: c.minutosFeriado(g.horas, 50) })
        }
        if (Number(g.horas_100 ?? 0) > 0) {
            filas.push({ ...base, recargo: 100, horas: Number(g.horas_100), minutos: c.minutosFeriado(g.horas_100, 100) })
        }
        return filas
    })
    const estados = conPendientes ? ["aprobada", "pendiente"] : ["aprobada"]
    const usos = (await Vacacion.findAll({ where: { trabajador_id: trabajadorId, tipo: "compensacion_he", estado: estados }, transaction }))
        .filter((v) => v.id !== excluir)
        .map((v) => ({ id: v.id, fecha: String(v.desde).slice(0, 10), minutos: Number(v.minutos ?? 0) }))
    return { ganados, usos }
}

// Saldo para la ficha y para Vacaciones. null si nunca tuvo pacto ni compensaciones.
async function saldoCompensacionDe(trabajador, referencia) {
    const contrato = await contratoDeLaRelacion(ContratoTrabajo, trabajador.id)
    const { ganados, usos } = await movimientos(trabajador.id, { conPendientes: true })
    if (!contrato?.pacto_compensacion_he && ganados.length === 0) {
        return null
    }
    const saldo = c.saldoCompensacion({ ganados, usos, referencia })
    const horasDia = contrato ? await horasDiaDe(contrato) : null
    return { pacto: contrato?.pacto_compensacion_he ?? null, horasDia, referencia, ...saldo }
}

// Minutos de feriado de una solicitud: las horas de un día de la jornada por cada día hábil.
async function minutosDeSolicitud(trabajador, diasHabiles) {
    const contrato = await contratoDeLaRelacion(ContratoTrabajo, trabajador.id)
    if (!contrato?.pacto_compensacion_he) {
        throw new ConflictError("El contrato no tiene pacto de compensación de horas extra con feriado (art. 32 inc. 4°)")
    }
    return Math.round(diasHabiles * (await horasDiaDe(contrato)) * 60)
}

// Revisa que el saldo alcance para una solicitud (con las demás aprobadas y pendientes). Devuelve avisos.
async function validarUso(trabajador, { id = null, fecha, minutos, hoy }) {
    const { ganados, usos } = await movimientos(trabajador.id, { conPendientes: true, excluir: id })
    const { sinCubrir } = c.repartir(ganados, [...usos, { id: id ?? Number.MAX_SAFE_INTEGER, fecha, minutos }])
    const propia = sinCubrir.find((u) => u.id === (id ?? Number.MAX_SAFE_INTEGER))
    if (propia) {
        throw new ConflictError(`No alcanza el feriado por horas extra compensadas: faltan ${c.horasTexto(propia.faltan)} (solo se usan horas de meses terminados y no vencidas a esa fecha)`)
    }
    const avisos = []
    const limite = new Date(`${hoy}T00:00:00Z`)
    limite.setUTCDate(limite.getUTCDate() + 2)
    if (fecha < limite.toISOString().slice(0, 10)) {
        avisos.push("La ley pide solicitar estos días con 48 horas de anticipación (art. 32 inc. 4°)")
    }
    return avisos
}

// Registra (o cambia, o borra con 0) cuántas horas extra al 50 % del mes se compensan y regenera las horas extra del
// trabajador en el periodo.
async function registrarCompensacion(datos, empresasPermitidas, usuarioId) {
    const { obtenerPeriodoPorId } = require("../remuneraciones/periodo_remuneracion.service.js")
    const periodo = await obtenerPeriodoPorId(datos?.periodo_id, empresasPermitidas)
    await exigirRol(usuarioId, periodo.empresa_id, PERMISOS.REGISTRAR_VARIABLES)
    if (periodo.estado !== "abierto") {
        throw new ConflictError("El periodo de remuneraciones está cerrado")
    }
    const trabajador = await Trabajador.findByPk(datos?.trabajador_id)
    if (trabajador === null || trabajador.empresa_id !== periodo.empresa_id) {
        throw new NotFoundError("Trabajador no encontrado")
    }
    const leer = (valor) => Math.round(Number(String(valor ?? "0").trim() === "" ? 0 : String(valor ?? "0").replace(",", ".")) * 100) / 100
    const horas = leer(datos?.horas)
    const horas100 = leer(datos?.horas_100)
    if (!Number.isFinite(horas) || horas < 0 || !Number.isFinite(horas100) || horas100 < 0) {
        throw new ValidationError("Las horas a compensar deben ser un número igual o mayor a 0")
    }
    const minutos = c.minutosFeriado(horas, 50) + c.minutosFeriado(horas100, 100)
    const contrato = await contratoDeLaRelacion(ContratoTrabajo, trabajador.id)
    if (minutos > 0 && !contrato?.pacto_compensacion_he) {
        throw new ConflictError("El contrato no tiene pacto de compensación de horas extra con feriado (art. 32 inc. 4°)")
    }
    const mes = mesDe(periodo)

    if (minutos > 0) {
        const { libroDelTrabajador } = require("./libro_asistencia.service.js")
        const { horasPorRecargo } = require("../remuneraciones/horas_extra.js")
        const libro = await libroDelTrabajador(trabajador, periodo.anio, periodo.mes)
        const delLibro = horasPorRecargo(libro.totales)
        if (horas > delLibro[50]) {
            throw new ValidationError(`Solo se pueden compensar horas extra al 50 % del mes: el libro tiene ${String(delLibro[50]).replace(".", ",")} h`)
        }
        if (horas100 > delLibro[100]) {
            throw new ValidationError(`Solo se pueden compensar horas extra al 100 % del mes: el libro tiene ${String(delLibro[100]).replace(".", ",")} h`)
        }
        const { ganados } = await movimientos(trabajador.id)
        const tope = c.topeAnualidad({ ganados, mes, inicioRelacion: trabajador.fecha_ingreso, horasDia: await horasDiaDe(contrato), excluirMes: mes })
        if (minutos > tope.disponible) {
            throw new ConflictError(`Supera el tope de ${c.DIAS_TOPE} días hábiles de feriado por anualidad (${tope.desde.split("-").reverse().join("-")} al ${tope.hasta.split("-").reverse().join("-")}): quedan ${c.horasTexto(tope.disponible)} de feriado, o sea ${c.horasExtraDe(tope.disponible).toLocaleString("es-CL")} horas extra`)
        }
    }

    return await sequelize.transaction(async (transaction) => {
        const existente = await CompensacionHorasExtra.findOne({ where: { trabajador_id: trabajador.id, periodo_id: periodo.id }, transaction })
        if (existente !== null && minutos === 0) {
            const { ganados, usos } = await movimientos(trabajador.id, { conPendientes: true, transaction })
            if (c.repartir(ganados.filter((g) => g.id !== existente.id), usos).sinCubrir.length > 0) {
                throw new ConflictError("Hay solicitudes que usan este feriado: anúlalas antes de quitar la compensación")
            }
            await existente.destroy({ transaction })
        } else if (existente !== null) {
            await existente.update({ horas, horas_100: horas100, minutos_feriado: minutos, usuario_registro_id: usuarioId }, { transaction })
            const { ganados, usos } = await movimientos(trabajador.id, { conPendientes: true, transaction })
            if (c.repartir(ganados, usos).sinCubrir.length > 0) {
                throw new ConflictError("Hay solicitudes que usan este feriado: con menos horas no alcanzan; anúlalas antes de bajar la compensación")
            }
        } else if (minutos > 0) {
            await CompensacionHorasExtra.create({ trabajador_id: trabajador.id, periodo_id: periodo.id, mes: `${mes}-01`, horas, horas_100: horas100, minutos_feriado: minutos, usuario_registro_id: usuarioId }, { transaction })
        }
        const { regenerarHorasDelTrabajador } = require("./resumen_asistencia.service.js")
        const resultado = await regenerarHorasDelTrabajador(trabajador, periodo, usuarioId, transaction)
        return { horas, horas_100: horas100, minutos_feriado: minutos, resultado }
    })
}

// Para generar las horas extra del mes: horas a descontar del 50 % del libro (las compensadas este mes) y las que se
// pagan (vencidas sin usar, o pendientes al término de la relación), con su mes de origen.
async function ajustesDelMes(trabajador, periodo, transaction) {
    const mes = mesDe(periodo)
    const { ganados, usos } = await movimientos(trabajador.id, { transaction })
    if (ganados.length === 0) {
        return { compensadas: 0, compensadas100: 0, pagos: [] }
    }
    const delMes = (recargo) => Math.round(ganados.filter((g) => g.mes === mes && g.recargo === recargo).reduce((suma, g) => suma + g.horas, 0) * 100) / 100
    const termino = trabajador.fecha_termino ? String(trabajador.fecha_termino).slice(0, 10) : null
    const terminaEsteMes = termino !== null && termino.slice(0, 7) === mes
    const { ganados: filas } = c.repartir(ganados, usos)
    const pagos = []
    for (const g of filas) {
        if (g.restante <= 0) {
            continue
        }
        if (g.mesPago === mes) {
            pagos.push({ mes: g.mes, recargo: g.recargo, horas: c.horasExtraDe(g.restante, g.recargo), glosa: `Horas extra de ${g.mes.split("-").reverse().join("-")} compensables con feriado y no usadas en 6 meses (art. 32 inc. 4°): se pagan al valor del mes de origen` })
        } else if (terminaEsteMes && g.mesPago > mes) {
            pagos.push({ mes: g.mes, recargo: g.recargo, horas: c.horasExtraDe(g.restante, g.recargo), glosa: `Horas extra de ${g.mes.split("-").reverse().join("-")} compensables con feriado, pendientes al término (art. 32 inc. 4°): se pagan al valor del mes de origen` })
        }
    }
    return { compensadas: delMes(50), compensadas100: delMes(100), pagos }
}

// Trabajadores del periodo con pacto: horas extra al 50 % del libro, compensadas este mes, tope y saldo.
async function listarCompensaciones(periodoId, empresasPermitidas) {
    const { obtenerPeriodoPorId, trabajadoresDelPeriodo } = require("../remuneraciones/periodo_remuneracion.service.js")
    const { libroDelTrabajador } = require("./libro_asistencia.service.js")
    const { horasPorRecargo } = require("../remuneraciones/horas_extra.js")
    const periodo = await obtenerPeriodoPorId(periodoId, empresasPermitidas)
    const mes = mesDe(periodo)
    const filas = []
    for (const trabajador of await trabajadoresDelPeriodo(periodo)) {
        const contrato = await contratoDeLaRelacion(ContratoTrabajo, trabajador.id)
        const { ganados, usos } = await movimientos(trabajador.id, { conPendientes: true })
        if (!contrato?.pacto_compensacion_he && ganados.length === 0) {
            continue
        }
        const libro = await libroDelTrabajador(trabajador, periodo.anio, periodo.mes)
        const horasDia = contrato ? await horasDiaDe(contrato) : 0
        const delMes = (recargo) => ganados.filter((g) => g.mes === mes && g.recargo === recargo).reduce((suma, g) => suma + g.horas, 0)
        const horasLibro = horasPorRecargo(libro.totales)
        const tope = c.topeAnualidad({ ganados, mes, inicioRelacion: trabajador.fecha_ingreso, horasDia, excluirMes: mes })
        const saldo = c.saldoCompensacion({ ganados, usos, referencia: `${mes}-01` })
        filas.push({
            trabajador_id: trabajador.id,
            pacto: contrato?.pacto_compensacion_he ?? null,
            horas_extra_50: horasLibro[50],
            horas_extra_100: horasLibro[100],
            horas_compensadas: delMes(50),
            horas_compensadas_100: delMes(100),
            tope: { desde: tope.desde, hasta: tope.hasta, horas_extra_disponibles: c.horasExtraDe(tope.disponible), dias: c.DIAS_TOPE, horas_dia: horasDia },
            saldo_minutos: saldo.disponible,
            avisos: saldo.avisos
        })
    }
    return filas
}

module.exports = {
    listarCompensaciones, saldoCompensacionDe, minutosDeSolicitud, validarUso, registrarCompensacion, ajustesDelMes, horasDiaDe }
