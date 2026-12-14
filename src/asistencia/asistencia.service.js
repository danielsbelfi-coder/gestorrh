const { Asistencia, AsistenciaCorreccion, Trabajador, PeriodoRemuneracion, ResumenAsistencia } = require("../shared/associations.js")
const { esFechaValida } = require("../shared/fechas.js")
const { libroDelTrabajador } = require("./libro_asistencia.service.js")
const { calcularDiaLaboral } = require("./libro_asistencia.js")

// Tipos que se registran en el libro. licencia_medica no: las licencias se cargan en su propio módulo.
const TIPOS_LIBRO = ["normal", "atraso", "inasistencia", "permiso_con_goce", "permiso_sin_goce", "vacaciones", "festivo_libre", "descanso_compensatorio", "domingo_libre", "sabado_38bis"]
const TIPOS_CON_HORA = ["normal", "atraso"]
const CAMPOS_MARCA = ["fecha", "hora_entrada", "hora_salida", "tipo", "recargo_hora_extra", "observaciones", "fecha_reemplazo"]
const CAMPOS_APROBACION = ["estado_aprobacion", "aprobado_por_id", "fecha_aprobacion"]

// Paquete CJ (registro por excepción): lo que registra quien puede aprobar (ADMIN, JEFE_RRHH) queda aprobado de
// inmediato; lo de RRHH y del digitador queda pendiente hasta que la jefatura lo apruebe.
async function aprobacionAlRegistrar(usuarioId, empresaId) {
    const { tieneRol } = require("../shared/permisos.js")
    if (await tieneRol(usuarioId, empresaId, PERMISOS.APROBAR_ASISTENCIA)) {
        return { estado_aprobacion: "aprobada", aprobado_por_id: usuarioId, fecha_aprobacion: new Date() }
    }
    return { estado_aprobacion: "pendiente", aprobado_por_id: null, fecha_aprobacion: null }
}

// Recargo de las horas extra de la marca: 50 (por defecto) o 100 %. Solo tiene sentido en marcas con hora.
function leerRecargo(valor) {
    if (valor === undefined || valor === null || valor === "") {
        return 50
    }
    const recargo = Number(valor)
    if (recargo !== 50 && recargo !== 100) {
        throw new ValidationError("Las horas extra van al 50 % o al 100 %")
    }
    return recargo
}

function normalizarHora(hora, nombre) {
    if (hora === undefined || hora === null || hora === "") {
        return null
    }
    const coincidencia = /^([01]\d|2[0-3]):([0-5]\d)(:00)?$/.exec(String(hora))
    if (!coincidencia) {
        throw new ValidationError(`La hora de ${nombre} debe tener el formato HH:MM`)
    }
    return `${coincidencia[1]}:${coincidencia[2]}`
}

async function exigirPeriodoAbierto(empresaId, fecha) {
    const periodo = await PeriodoRemuneracion.findOne({
        where: { empresa_id: empresaId, anio: Number(fecha.slice(0, 4)), mes: Number(fecha.slice(5, 7)) }
    })
    if (periodo !== null && periodo.estado !== "abierto") {
        throw new ConflictError("El periodo de esa fecha está cerrado")
    }
}

const NOMBRES_MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]

// Paquete CK: con la asistencia del mes cerrada (resumen aprobado), las marcas de ese mes del trabajador no se tocan
// hasta que la jefatura la reabra en «Asistencia del mes».
async function exigirAsistenciaAbierta(trabajadorId, empresaId, fecha, transaction) {
    const anio = Number(String(fecha).slice(0, 4))
    const mes = Number(String(fecha).slice(5, 7))
    const periodo = await PeriodoRemuneracion.findOne({ where: { empresa_id: empresaId, anio, mes }, transaction })
    if (periodo === null) {
        return
    }
    const cerrado = await ResumenAsistencia.count({ where: { periodo_id: periodo.id, trabajador_id: trabajadorId, estado: "aprobado" }, transaction })
    if (cerrado > 0) {
        throw new ConflictError(`La asistencia de ${NOMBRES_MES[mes - 1]} ${anio} de este trabajador está cerrada: para cambiarla, la jefatura debe reabrirla en Asistencia del mes`)
    }
}

// Valida una marca contra lo esperado ese día según el libro (jornada, feriados, licencias, contrato).
// Devuelve los datos normalizados.
// Paquete CS: `contexto` = { libro, revisado } evita recalcular el libro del mes en cada día de un rango (y repetir la
// revisión de periodo y cierre, que el rango ya hizo por mes). Sin contexto, todo como antes.
async function validarMarca(trabajador, entrada, idActual = null, contexto = null) {
    const datos = {
        fecha: entrada.fecha,
        tipo: entrada.tipo,
        hora_entrada: normalizarHora(entrada.hora_entrada, "entrada"),
        hora_salida: normalizarHora(entrada.hora_salida, "salida"),
        recargo_hora_extra: leerRecargo(entrada.recargo_hora_extra),
        observaciones: typeof entrada.observaciones === "string" && entrada.observaciones.trim() !== "" ? entrada.observaciones.trim() : null,
        fecha_reemplazo: entrada.tipo === "domingo_libre" && entrada.fecha_reemplazo ? String(entrada.fecha_reemplazo).slice(0, 10) : null
    }

    if (!esFechaValida(datos.fecha)) {
        throw new ValidationError("La fecha debe ser válida (AAAA-MM-DD)")
    }
    if (!TIPOS_LIBRO.includes(datos.tipo)) {
        throw new ValidationError("Tipo de marca no válido (las licencias médicas se registran en su módulo)")
    }

    if (TIPOS_CON_HORA.includes(datos.tipo)) {
        if (datos.hora_entrada === null && datos.hora_salida === null) {
            throw new ValidationError("Indica la hora real de entrada, de salida o ambas (la que quede vacía se entiende según horario)")
        }
    } else {
        datos.hora_entrada = null
        datos.hora_salida = null
        datos.recargo_hora_extra = 50
    }

    if (!contexto?.revisado) {
        await exigirPeriodoAbierto(trabajador.empresa_id, datos.fecha)
        await exigirAsistenciaAbierta(trabajador.id, trabajador.empresa_id, datos.fecha)
    }

    const libro = contexto?.libro ?? await libroDelTrabajador(trabajador, Number(datos.fecha.slice(0, 4)), Number(datos.fecha.slice(5, 7)))
    // Lo esperado según la jornada, antes de aplicar la marca que ya tiene el día (paquete AD: un festivo libre o un
    // descanso compensatorio aprobados cambian lo esperado del día).
    const dia = libro.dias.find((d) => d.fecha === datos.fecha)
    const esperado = dia.esperadoOriginal ?? dia.esperado

    if (esperado.tipo === "fuera_contrato") {
        throw new ConflictError("Esa fecha está fuera del contrato del trabajador")
    }
    if (esperado.tipo === "licencia") {
        throw new ConflictError("Ese día el trabajador tiene licencia médica")
    }

    // Paquete AE: domingo de trabajo que se da libre (art. 38), con un día de reemplazo opcional: un día libre de la misma
    // semana (lunes a sábado) y del mismo mes, que se trabaja con el horario del domingo.
    if (datos.tipo === "domingo_libre") {
        if (esperado.tipo !== "laboral" || dia.diaSemana !== 7) {
            throw new ConflictError("«Domingo libre» se registra en un domingo de trabajo")
        }
        if (datos.fecha_reemplazo !== null) {
            const lunes = new Date(`${datos.fecha}T00:00:00Z`)
            lunes.setUTCDate(lunes.getUTCDate() - 6)
            const desde = lunes.toISOString().slice(0, 10)
            if (!esFechaValida(datos.fecha_reemplazo) || datos.fecha_reemplazo < desde || datos.fecha_reemplazo >= datos.fecha || datos.fecha_reemplazo.slice(0, 7) !== datos.fecha.slice(0, 7)) {
                throw new ValidationError("El día de reemplazo debe ser de la misma semana (lunes a sábado) y del mismo mes que el domingo")
            }
            const otro = libro.dias.find((d) => d.fecha === datos.fecha_reemplazo)
            const delOtro = otro.esperado.reemplazo ? { tipo: "libre" } : (otro.esperadoOriginal ?? otro.esperado)
            if (delOtro.tipo !== "libre") {
                throw new ConflictError("El día de reemplazo debe ser un día libre de la jornada")
            }
        }
    }

    // Paquete AF: sábado libre del art. 38 bis (hasta 3 en la anualidad, con acuerdo escrito, junto a un domingo de
    // descanso). El domingo siguiente debe estar en el mismo mes para poder revisarlo.
    if (datos.tipo === "sabado_38bis") {
        if (esperado.tipo !== "laboral" || dia.diaSemana !== 6) {
            throw new ConflictError("«Sábado libre (art. 38 bis)» se registra en un sábado de trabajo")
        }
        const { contratoDelMes } = require("./libro_asistencia.service.js")
        const contrato = await contratoDelMes(trabajador.id, datos.fecha, datos.fecha)
        const d38 = require("./domingos_38bis.service.js")
        if (contrato === null || !d38.aplica(contrato)) {
            throw new ConflictError("El sábado libre del art. 38 bis corresponde a trabajadores del N° 7 del art. 38 (sin las excepciones legales)")
        }
        if (!contrato.pacto_sabados_38bis) {
            throw new ConflictError("Falta el acuerdo escrito para cambiar domingos del art. 38 bis por sábados: márcalo en Contratos → Domingos")
        }
        const siguiente = new Date(`${datos.fecha}T00:00:00Z`)
        siguiente.setUTCDate(siguiente.getUTCDate() + 1)
        const domingo = libro.dias.find((d) => d.fecha === siguiente.toISOString().slice(0, 10))
        if (!domingo) {
            throw new ConflictError("El domingo siguiente es del mes siguiente: el sistema no puede revisarlo. Da el sábado del art. 38 bis en una semana que termine dentro del mes")
        }
        if (!["libre", "feriado"].includes(domingo.esperado.tipo)) {
            throw new ConflictError("El sábado del art. 38 bis debe ir junto a un domingo de descanso: el domingo siguiente es de trabajo (dalo libre primero con «Domingo libre (art. 38)»)")
        }
        const { desde, hasta } = d38.anualidadDe(trabajador.fecha_ingreso, contrato, datos.fecha)
        const otros = await Asistencia.count({
            where: { trabajador_id: trabajador.id, tipo: "sabado_38bis", estado_aprobacion: { [Op.ne]: "rechazada" }, fecha: { [Op.between]: [desde, hasta] }, ...(idActual ? { id: { [Op.ne]: idActual } } : {}) }
        })
        if (otros >= d38.SABADOS_MAXIMO) {
            throw new ConflictError(`Ya hay ${d38.SABADOS_MAXIMO} sábados del art. 38 bis en la anualidad: es el máximo`)
        }
    }

    // Paquete AD: festivos que se trabajan según el turno (art. 38).
    if (datos.tipo === "festivo_libre" && !(esperado.tipo === "laboral" && esperado.festivo === true)) {
        throw new ConflictError("«Festivo libre» se registra solo en un festivo que la jornada trabaja según el turno")
    }
    if (datos.tipo === "descanso_compensatorio") {
        if (esperado.tipo !== "laboral" || esperado.festivo === true) {
            throw new ConflictError("El descanso compensatorio se registra en un día de trabajo que no sea festivo")
        }
        const { jornadaEn } = require("./libro_asistencia.js")
        const { tramosDeJornada, contratoDelMes } = require("./libro_asistencia.service.js")
        const contrato = await contratoDelMes(trabajador.id, datos.fecha, datos.fecha)
        const jornada = contrato ? jornadaEn(await tramosDeJornada(contrato), datos.fecha) : null
        if (jornada?.festivos !== "turno" || jornada.festivo_compensacion !== "descanso") {
            throw new ConflictError("La jornada del trabajador no compensa los festivos con días de descanso")
        }
        const { exigirFestivoDisponible } = require("./festivos_compensatorios.service.js")
        await exigirFestivoDisponible(trabajador, datos.fecha, idActual)
    }

    if (esperado.tipo === "turnos" && TIPOS_CON_HORA.includes(datos.tipo)) {
        throw new ConflictError("El trabajador tiene jornada del art. 25: registra sus horas en Turnos de conducción")
    }
    const diaNoLaboral = esperado.tipo === "libre" || esperado.tipo === "feriado"
    if (diaNoLaboral && !TIPOS_CON_HORA.includes(datos.tipo)) {
        throw new ConflictError(`Ese día es ${esperado.tipo === "feriado" ? `feriado (${esperado.nombre})` : "libre según su jornada"}: no corresponde registrar ${datos.tipo.replaceAll("_", " ")}`)
    }
    if (diaNoLaboral && (datos.hora_entrada === null || datos.hora_salida === null)) {
        throw new ValidationError("Trabajo en día libre o feriado: indica la hora de entrada y de salida")
    }
    // Una salida anterior a la entrada es del día siguiente (turnos que cruzan la medianoche, paquete U).
    if (TIPOS_CON_HORA.includes(datos.tipo) && datos.hora_entrada !== null && datos.hora_salida !== null && String(datos.hora_salida).slice(0, 5) === String(datos.hora_entrada).slice(0, 5)) {
        throw new ValidationError("La entrada y la salida no pueden ser a la misma hora")
    }
    if (esperado.tipo === "laboral" && TIPOS_CON_HORA.includes(datos.tipo) && calcularDiaLaboral(esperado, datos).error) {
        throw new ValidationError(calcularDiaLaboral(esperado, datos).error)
    }

    return datos
}
const { NotFoundError, ConflictError, ValidationError } = require("../shared/errors.js")
const { Op } = require("sequelize")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")

async function crearAsistencia(datos, empresasPermitidas, usuarioId) {
    const trabajador = await Trabajador.findByPk(datos.trabajador_id)

    if (trabajador === null || !empresasPermitidas.includes(trabajador.empresa_id)) {
        throw new NotFoundError("Trabajador no encontrado")
    }

    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.REGISTRAR_ASISTENCIA)

    const asistenciaExistente = await Asistencia.findOne({
        where: {
            trabajador_id: datos.trabajador_id,
            fecha: datos.fecha,
        }

    })
    if (asistenciaExistente !== null) {
        throw new ConflictError("Ya existe un registro de asistencia para ese trabajador en esa fecha")
    }

    Object.assign(datos, await validarMarca(trabajador, datos), await aprobacionAlRegistrar(usuarioId, trabajador.empresa_id))

    return await Asistencia.create(datos, {
        fields: [
            ...CAMPOS_APROBACION,
            "trabajador_id",
            "fecha",
            "hora_entrada",
            "hora_salida",
            "tipo",
            "recargo_hora_extra",
            "fuente",
            "observaciones",
            "fecha_reemplazo",
            "usuario_registro_id"
        ]
    })
}

// Paquete BD: registra el mismo tipo en un rango de días (desde–hasta). Solo los días de trabajo del rango: los libres,
// feriados y días con licencia se omiten. Todo o nada: si un día no se puede registrar, no se registra ninguno.
const MAXIMO_DIAS_RANGO = 92
const TIPOS_SOLO_UN_DIA = ["festivo_libre", "domingo_libre", "sabado_38bis"]

function diasDelRango(desde, hasta) {
    const dias = []
    const dia = new Date(`${desde}T00:00:00Z`)
    while (dia.toISOString().slice(0, 10) <= hasta) {
        dias.push(dia.toISOString().slice(0, 10))
        dia.setUTCDate(dia.getUTCDate() + 1)
    }
    return dias
}

const fechaTexto = (fecha) => fecha.split("-").reverse().join("-")

async function crearAsistenciasRango(datos, empresasPermitidas, usuarioId) {
    const trabajador = await Trabajador.findByPk(datos.trabajador_id)
    if (trabajador === null || !empresasPermitidas.includes(trabajador.empresa_id)) {
        throw new NotFoundError("Trabajador no encontrado")
    }
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.REGISTRAR_ASISTENCIA)

    const { desde, hasta } = datos
    if (!esFechaValida(desde) || !esFechaValida(hasta)) {
        throw new ValidationError("Indica las fechas desde y hasta (AAAA-MM-DD)")
    }
    if (hasta < desde) {
        throw new ValidationError("La fecha hasta no puede ser anterior a la fecha desde")
    }
    if (TIPOS_SOLO_UN_DIA.includes(datos.tipo)) {
        throw new ValidationError("Ese tipo se registra día por día, sin rango")
    }
    const fechas = diasDelRango(desde, hasta)
    if (fechas.length > MAXIMO_DIAS_RANGO) {
        throw new ValidationError(`El rango puede tener como máximo ${MAXIMO_DIAS_RANGO} días`)
    }

    for (const primerDia of new Set(fechas.map((f) => `${f.slice(0, 7)}-01`))) {
        await exigirPeriodoAbierto(trabajador.empresa_id, primerDia)
        await exigirAsistenciaAbierta(trabajador.id, trabajador.empresa_id, primerDia)
    }

    const libros = new Map()
    const libroDe = async (fecha) => {
        const clave = fecha.slice(0, 7)
        if (!libros.has(clave)) {
            libros.set(clave, await libroDelTrabajador(trabajador, Number(fecha.slice(0, 4)), Number(fecha.slice(5, 7))))
        }
        return libros.get(clave)
    }
    const existentes = new Set((await Asistencia.findAll({
        where: { trabajador_id: trabajador.id, fecha: { [Op.between]: [desde, hasta] } }, attributes: ["fecha"]
    })).map((a) => String(a.fecha).slice(0, 10)))

    const omitidos = []
    const errores = []
    const registros = []
    for (const fecha of fechas) {
        const dia = (await libroDe(fecha)).dias.find((d) => d.fecha === fecha)
        const esperado = dia.esperado
        if (esperado.tipo === "libre" || esperado.tipo === "feriado") {
            omitidos.push({ fecha, motivo: esperado.tipo === "feriado" ? `feriado (${esperado.nombre})` : "libre según su jornada" })
            continue
        }
        if (esperado.tipo === "licencia") {
            omitidos.push({ fecha, motivo: "licencia médica" })
            continue
        }
        if (existentes.has(fecha)) {
            errores.push(`${fechaTexto(fecha)}: ya tiene una marca`)
            continue
        }
        try {
            const marca = await validarMarca(trabajador, { ...datos, fecha }, null, { libro: await libroDe(fecha), revisado: true })
            registros.push({ ...marca, trabajador_id: trabajador.id, fuente: datos.fuente || "manual", usuario_registro_id: usuarioId })
        } catch (error) {
            errores.push(`${fechaTexto(fecha)}: ${error.message}`)
        }
    }
    if (errores.length > 0) {
        const lista = errores.slice(0, 5).join("; ") + (errores.length > 5 ? `; y ${errores.length - 5} día(s) más` : "")
        throw new ConflictError(`No se registró ningún día. ${lista}`)
    }
    if (registros.length === 0) {
        throw new ConflictError("En ese rango no hay días de trabajo del trabajador: no se registró nada")
    }

    const aprobacion = await aprobacionAlRegistrar(usuarioId, trabajador.empresa_id)
    const { sequelize } = require("../shared/database.js")
    await sequelize.transaction(async (transaction) => {
        for (const registro of registros) {
            await Asistencia.create({ ...registro, ...aprobacion }, { fields: [...CAMPOS_APROBACION, "trabajador_id", "fecha", "hora_entrada", "hora_salida", "tipo", "recargo_hora_extra", "fuente", "observaciones", "fecha_reemplazo", "usuario_registro_id"], transaction })
        }
    })
    return { trabajador_id: trabajador.id, empresa_id: trabajador.empresa_id, registradas: registros.length, desde, hasta, omitidos, estado_aprobacion: aprobacion.estado_aprobacion }
}

async function listarAsistencias(empresasPermitidas) {
    return await Asistencia.findAll({
        include: [{
            model: Trabajador,
            where: {
                empresa_id: { [Op.in]: empresasPermitidas }
            },
            required: true
        }]
    })
}

async function obtenerAsistenciaPorId(id, empresasPermitidas) {
    const asistencia = await Asistencia.findByPk(id, {
        include: [Trabajador]
    })

    if (asistencia === null || !empresasPermitidas.includes(asistencia.Trabajador.empresa_id)) {
        throw new NotFoundError("Asistencia no encontrada")
    }

    return asistencia
}

const ESTADOS_APROBACION = ["pendiente", "aprobada", "rechazada"]

async function cambiarAprobacionAsistencia(id, estado, empresasPermitidas, usuarioId) {
    const asistencia = await obtenerAsistenciaPorId(id, empresasPermitidas)

    await exigirRol(usuarioId, asistencia.Trabajador.empresa_id, PERMISOS.APROBAR_ASISTENCIA)
    if (asistencia.vacacion_id !== null && asistencia.vacacion_id !== undefined) {
        throw new ConflictError("La marca viene de unas vacaciones aprobadas: para cambiarla, anule las vacaciones en Vacaciones")
    }

    if (!ESTADOS_APROBACION.includes(estado)) {
        throw new ValidationError("El estado debe ser pendiente, aprobada o rechazada")
    }
    if (asistencia.estado_aprobacion === estado) {
        throw new ConflictError(`La marca ya está ${estado}`)
    }

    // Una marca de un mes ya cerrado no se toca: ese mes ya se liquidó.
    const periodo = await PeriodoRemuneracion.findOne({
        where: {
            empresa_id: asistencia.Trabajador.empresa_id,
            anio: Number(asistencia.fecha.slice(0, 4)),
            mes: Number(asistencia.fecha.slice(5, 7))
        }
    })
    if (periodo !== null && periodo.estado !== "abierto") {
        throw new ConflictError("El periodo de esa fecha está cerrado")
    }
    await exigirAsistenciaAbierta(asistencia.trabajador_id, asistencia.Trabajador.empresa_id, asistencia.fecha)

    return await asistencia.update({
        estado_aprobacion: estado,
        aprobado_por_id: estado === "pendiente" ? null : usuarioId,
        fecha_aprobacion: estado === "pendiente" ? null : new Date()
    })
}

async function marcaEditable(id, empresasPermitidas, usuarioId) {
    const asistencia = await obtenerAsistenciaPorId(id, empresasPermitidas)

    await exigirRol(usuarioId, asistencia.Trabajador.empresa_id, PERMISOS.REGISTRAR_ASISTENCIA)
    if (asistencia.vacacion_id !== null && asistencia.vacacion_id !== undefined) {
        throw new ConflictError("La marca viene de unas vacaciones aprobadas: para cambiarla, anule las vacaciones en Vacaciones")
    }

    // Paquete CJ: la jefatura corrige o quita directamente una marca aprobada (el periodo sigue abierto).
    if (asistencia.estado_aprobacion === "aprobada") {
        const { tieneRol } = require("../shared/permisos.js")
        if (!(await tieneRol(usuarioId, asistencia.Trabajador.empresa_id, PERMISOS.APROBAR_ASISTENCIA))) {
            throw new ConflictError("La marca está aprobada: solo la jefatura (ADMIN o JEFE_RRHH) puede modificarla o quitarla")
        }
    }

    await exigirPeriodoAbierto(asistencia.Trabajador.empresa_id, asistencia.fecha)
    await exigirAsistenciaAbierta(asistencia.trabajador_id, asistencia.Trabajador.empresa_id, asistencia.fecha)
    return asistencia
}

// Editar una marca (pendiente o rechazada; también aprobada si es la jefatura).
async function editarAsistencia(id, entrada, empresasPermitidas, usuarioId) {
    const asistencia = await marcaEditable(id, empresasPermitidas, usuarioId)

    const finales = { ...asistencia.toJSON(), ...entrada }
    if (finales.fecha !== asistencia.fecha) {
        throw new ValidationError("La fecha de una marca no se cambia: elimínala y registra una nueva")
    }

    const datos = await validarMarca(asistencia.Trabajador, finales, asistencia.id)

    // Queda aprobada si la corrige la jefatura; si no, vuelve a pendiente.
    return await asistencia.update({
        ...datos,
        ...(await aprobacionAlRegistrar(usuarioId, asistencia.Trabajador.empresa_id)),
        usuario_registro_id: usuarioId
    }, { fields: [...CAMPOS_MARCA, ...CAMPOS_APROBACION, "usuario_registro_id"] })
}

// Eliminar una marca (pendiente o rechazada; también aprobada si es la jefatura). El día vuelve a "según horario".
async function eliminarAsistencia(id, empresasPermitidas, usuarioId) {
    const asistencia = await marcaEditable(id, empresasPermitidas, usuarioId)

    const correcciones = await AsistenciaCorreccion.count({ where: { asistencia_id: asistencia.id } })
    if (correcciones > 0) {
        throw new ConflictError("La marca tiene solicitudes de corrección: no se puede eliminar")
    }

    await asistencia.destroy()
}

// Aprueba todas las marcas pendientes del mes de un trabajador.
async function aprobarMes({ trabajador_id, anio, mes }, empresasPermitidas, usuarioId) {
    const trabajador = await Trabajador.findByPk(trabajador_id)
    if (trabajador === null || !empresasPermitidas.includes(trabajador.empresa_id)) {
        throw new NotFoundError("Trabajador no encontrado")
    }

    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.APROBAR_ASISTENCIA)

    const año = Number(anio)
    const numeroMes = Number(mes)
    if (!Number.isInteger(año) || !Number.isInteger(numeroMes) || numeroMes < 1 || numeroMes > 12) {
        throw new ValidationError("Indica el año y el mes")
    }
    const mm = String(numeroMes).padStart(2, "0")
    const primerDia = `${año}-${mm}-01`
    const ultimoDia = `${año}-${mm}-${new Date(Date.UTC(año, numeroMes, 0)).getUTCDate()}`

    await exigirPeriodoAbierto(trabajador.empresa_id, primerDia)
    await exigirAsistenciaAbierta(trabajador.id, trabajador.empresa_id, primerDia)

    const [aprobadas] = await Asistencia.update(
        { estado_aprobacion: "aprobada", aprobado_por_id: usuarioId, fecha_aprobacion: new Date() },
        { where: { trabajador_id: trabajador.id, estado_aprobacion: "pendiente", fecha: { [Op.between]: [primerDia, ultimoDia] } } }
    )

    return { aprobadas }
}

module.exports = {
    aprobacionAlRegistrar,
    exigirAsistenciaAbierta,
    crearAsistencia,
    crearAsistenciasRango,
    diasDelRango,
    listarAsistencias,
    obtenerAsistenciaPorId,
    cambiarAprobacionAsistencia,
    editarAsistencia,
    eliminarAsistencia,
    aprobarMes
}
