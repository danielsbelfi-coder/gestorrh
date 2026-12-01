// Vacaciones: solicitudes con aprobación, marcas del libro y saldo por período. Ver «Módulo de vacaciones, parte 1».
const { Op } = require("sequelize")
const { Vacacion, VacacionSaldoInicial, Trabajador, Persona, Asistencia, LicenciaMedica, PeriodoRemuneracion,
    ResumenAsistencia, ContratoTrabajo, PagoDiasAdicionales } = require("../shared/associations.js")
const { Feriado } = require("../calendario/feriado.model.js")
const { feriadosAplicables } = require("../calendario/feriado_calculo.js")
const { sequelize } = require("../shared/database.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { NotFoundError, ConflictError, ValidationError } = require("../shared/errors.js")
const { esFechaValida, fechaChilena } = require("../shared/fechas.js")
const { fechasHabiles, saldoVacaciones, feriadoFiniquito, saldoAdicionales, adicionalesFiniquito } = require("./vacaciones.js")
const { libroDelTrabajador, tramosDeJornada } = require("./libro_asistencia.service.js")
const { fechaTerminoVigente } = require("../contratos/contrato_original.js")
const { sumarDias } = require("../shared/fechas.js")

const hoyChile = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
const ACTIVAS = ["pendiente", "aprobada"]

async function obtenerTrabajador(trabajadorId, empresasPermitidas) {
    const trabajador = await Trabajador.findByPk(Number(trabajadorId), { include: [Persona] })
    if (trabajador === null || !empresasPermitidas.includes(trabajador.empresa_id)) {
        throw new NotFoundError("Trabajador no encontrado")
    }
    return trabajador
}

async function obtenerVacacion(id, empresasPermitidas) {
    const vacacion = await Vacacion.findByPk(Number(id), { include: [Trabajador] })
    if (vacacion === null || !empresasPermitidas.includes(vacacion.Trabajador.empresa_id)) {
        throw new NotFoundError("Vacaciones no encontradas")
    }
    return vacacion
}

// Meses "AAAA-MM" entre dos fechas.
function mesesEntre(desde, hasta) {
    const meses = []
    let anio = Number(desde.slice(0, 4))
    let mes = Number(desde.slice(5, 7))
    while (`${anio}-${String(mes).padStart(2, "0")}` <= hasta.slice(0, 7)) {
        meses.push({ anio, mes })
        mes++
        if (mes > 12) {
            mes = 1
            anio++
        }
    }
    return meses
}

async function exigirMesesAbiertos(empresaId, desde, hasta, transaction) {
    for (const { anio, mes } of mesesEntre(desde, hasta)) {
        const periodo = await PeriodoRemuneracion.findOne({ where: { empresa_id: empresaId, anio, mes }, transaction })
        if (periodo !== null && periodo.estado !== "abierto") {
            throw new ConflictError(`El periodo de ${String(mes).padStart(2, "0")}-${anio} está cerrado`)
        }
    }
}

// Comuna de prestación del contrato vigente al inicio de las vacaciones (para los feriados regionales).
async function comunaDelContrato(trabajadorId, fecha) {
    const contrato = await ContratoTrabajo.findOne({
        where: { trabajador_id: trabajadorId, estado: { [Op.ne]: "anulado" }, fecha_inicio: { [Op.lte]: fecha } },
        order: [["fecha_inicio", "DESC"]]
    })
    return contrato?.comuna_prestacion ?? null
}

async function feriadosEntre(desde, hasta, comuna) {
    const feriados = await Feriado.findAll({ where: { fecha: { [Op.between]: [desde, hasta] } } })
    return feriadosAplicables(feriados.map((f) => f.toJSON()), comuna).map((f) => String(f.fecha).slice(0, 10))
}

// aFecha: fecha a la que se calcula (el finiquito usa la del término aunque sea futura); por defecto, hoy.
async function saldoDe(trabajador, { excluir = null, agregar = null, aFecha = null } = {}) {
    const aprobadas = await Vacacion.findAll({ where: { trabajador_id: trabajador.id, estado: "aprobada", tipo: "legal" } })
    const inicial = await VacacionSaldoInicial.findOne({ where: { trabajador_id: trabajador.id } })
    const tomadas = aprobadas
        .filter((v) => v.id !== excluir)
        .map((v) => ({ id: v.id, desde: v.desde, dias: v.dias_habiles }))
    if (agregar) {
        tomadas.push(agregar)
    }
    const persona = await Persona.findByPk(trabajador.persona_id, { attributes: ["anios_previos_progresivo"] })
    return saldoVacaciones({
        aniosPrevios: persona?.anios_previos_progresivo ?? 0,
        fechaIngreso: trabajador.fecha_ingreso,
        fechaTermino: trabajador.fecha_termino,
        hoy: aFecha ?? hoyChile(),
        saldoInicial: inicial ? { fecha_corte: inicial.fecha_corte, dias: Number(inicial.dias) } : null,
        tomadas
    })
}

// Paquete AL: tramos de la relación con días adicionales del D.S. 48 (jornada excepcional de cada contrato y sus
// anexos de jornada), recortados a la vigencia de cada contrato.
async function segmentosAdicionales(trabajador, referencia) {
    const contratos = await ContratoTrabajo.findAll({ where: { trabajador_id: trabajador.id, estado: { [Op.ne]: "anulado" } }, order: [["fecha_inicio", "ASC"]] })
    const segmentos = []
    for (const contrato of contratos) {
        const inicio = String(contrato.fecha_inicio).slice(0, 10)
        const fin = [fechaTerminoVigente(contrato), trabajador.fecha_termino, referencia].filter(Boolean).map((f) => String(f).slice(0, 10)).sort()[0]
        const tramos = (await tramosDeJornada(contrato)).sort((a, b) => a.desde.localeCompare(b.desde))
        tramos.forEach((t, i) => {
            const desde = t.desde > inicio ? t.desde : inicio
            const siguiente = tramos[i + 1]?.desde
            const hasta = siguiente && sumarDias(siguiente, -1) < fin ? sumarDias(siguiente, -1) : fin
            if (t.dias_adicionales_feriado > 0 && desde <= hasta) {
                segmentos.push({ desde, hasta, dias: t.dias_adicionales_feriado, jornada: t.nombre })
            }
        })
    }
    return segmentos
}

async function saldoAdicionalesDe(trabajador, { excluir = null, agregar = null, aFecha = null } = {}) {
    const referencia = aFecha ?? hoyChile()
    const aprobadas = await Vacacion.findAll({ where: { trabajador_id: trabajador.id, estado: "aprobada", tipo: "adicional" } })
    const tomadas = aprobadas.filter((v) => v.id !== excluir).map((v) => ({ id: v.id, desde: v.desde, dias: v.dias_habiles }))
    // Paquete AN: los pagados en dinero (por acuerdo) también rebajan el saldo, desde el primer día de su periodo.
    const pagos = await PagoDiasAdicionales.findAll({ where: { trabajador_id: trabajador.id }, include: [PeriodoRemuneracion] })
    for (const pago of pagos) {
        const p = pago.PeriodoRemuneracion
        tomadas.push({ id: `pago-${pago.id}`, desde: `${p.anio}-${String(p.mes).padStart(2, "0")}-01`, dias: Number(pago.dias) })
    }
    if (agregar) {
        tomadas.push(agregar)
    }
    return saldoAdicionales({
        fechaIngreso: trabajador.fecha_ingreso,
        fechaTermino: trabajador.fecha_termino,
        hoy: referencia,
        segmentos: await segmentosAdicionales(trabajador, referencia),
        tomadas
    })
}

// Paquete AN: días adicionales del D.S. 48 pagados en dinero durante la relación (por acuerdo, Dict. DT 601/26). Se
// pagan en la liquidación del periodo indicado (abierto), a un día de sueldo cada uno; solo de lo ya disponible.
async function registrarPagoAdicionales(datos, empresasPermitidas, usuarioId) {
    const trabajador = await obtenerTrabajador(datos?.trabajador_id, empresasPermitidas)
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.REGISTRAR_VARIABLES)
    const mes = String(datos?.mes ?? "")
    if (!/^\d{4}-\d{2}$/.test(mes)) {
        throw new ValidationError("Indica el mes de pago (AAAA-MM)")
    }
    const periodo = await PeriodoRemuneracion.findOne({ where: { empresa_id: trabajador.empresa_id, anio: Number(mes.slice(0, 4)), mes: Number(mes.slice(5, 7)) } })
    if (periodo === null || periodo.estado !== "abierto") {
        throw new ConflictError("El periodo de ese mes no existe o no está abierto")
    }
    const dias = Math.round(Number(String(datos?.dias ?? "").replace(",", ".")) * 100) / 100
    if (!Number.isFinite(dias) || dias <= 0) {
        throw new ValidationError("Los días a pagar deben ser un número mayor a 0")
    }
    const saldo = await saldoAdicionalesDe(trabajador, { aFecha: `${mes}-01` })
    if (saldo === null || dias > saldo.disponible) {
        throw new ConflictError(`Solo se pueden pagar días adicionales ya ganados: hay ${String(saldo?.disponible ?? 0).replace(".", ",")} disponible(s)`)
    }
    if (await PagoDiasAdicionales.findOne({ where: { trabajador_id: trabajador.id, periodo_id: periodo.id } })) {
        throw new ConflictError("Ya hay un pago de días adicionales en ese periodo: elimínalo para registrar otro")
    }
    return PagoDiasAdicionales.create({
        trabajador_id: trabajador.id, periodo_id: periodo.id, dias,
        observaciones: typeof datos.observaciones === "string" && datos.observaciones.trim() ? datos.observaciones.trim().slice(0, 300) : null,
        usuario_registro_id: usuarioId
    })
}

async function eliminarPagoAdicionales(id, empresasPermitidas, usuarioId) {
    const pago = await PagoDiasAdicionales.findByPk(id, { include: [PeriodoRemuneracion] })
    if (pago === null) {
        throw new NotFoundError("Pago no encontrado")
    }
    const trabajador = await obtenerTrabajador(pago.trabajador_id, empresasPermitidas)
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.REGISTRAR_VARIABLES)
    if (pago.PeriodoRemuneracion.estado !== "abierto") {
        throw new ConflictError("El periodo del pago está cerrado")
    }
    await pago.destroy()
}

// Valida fechas y cruces; devuelve los días hábiles.
async function validarSolicitud(trabajador, datos, excluirId = null) {
    const { desde, hasta } = datos
    if (!esFechaValida(desde) || !esFechaValida(hasta)) {
        throw new ValidationError("Las fechas deben tener el formato AAAA-MM-DD")
    }
    if (hasta < desde) {
        throw new ValidationError("La fecha de término no puede ser anterior a la de inicio")
    }
    if (!trabajador.fecha_ingreso || desde < trabajador.fecha_ingreso) {
        throw new ValidationError(`Las vacaciones no pueden empezar antes del ingreso (${fechaChilena(trabajador.fecha_ingreso)})`)
    }
    if (trabajador.fecha_termino && hasta > trabajador.fecha_termino) {
        throw new ValidationError(`Las vacaciones no pueden terminar después del término de la relación (${fechaChilena(trabajador.fecha_termino)})`)
    }
    const cruce = await Vacacion.findOne({
        where: { trabajador_id: trabajador.id, estado: ACTIVAS, desde: { [Op.lte]: hasta }, hasta: { [Op.gte]: desde }, ...(excluirId ? { id: { [Op.ne]: excluirId } } : {}) }
    })
    if (cruce) {
        throw new ConflictError(`Se cruza con otras vacaciones (${fechaChilena(cruce.desde)} al ${fechaChilena(cruce.hasta)})`)
    }
    const licencia = await LicenciaMedica.findOne({ where: { trabajador_id: trabajador.id, fecha_inicio: { [Op.lte]: hasta }, fecha_termino: { [Op.gte]: desde } } })
    if (licencia) {
        throw new ConflictError(`Se cruza con una licencia médica (${fechaChilena(licencia.fecha_inicio)} al ${fechaChilena(licencia.fecha_termino)})`)
    }
    const dias = fechasHabiles(desde, hasta, await feriadosEntre(desde, hasta, await comunaDelContrato(trabajador.id, desde))).length
    if (dias === 0) {
        throw new ValidationError("El período no tiene días hábiles (lunes a viernes que no sean feriado)")
    }
    return dias
}

async function crearVacacion(datos, empresasPermitidas, usuarioId) {
    const trabajador = await obtenerTrabajador(datos?.trabajador_id, empresasPermitidas)
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.SOLICITAR_VACACIONES)
    await exigirMesesAbiertos(trabajador.empresa_id, datos.desde ?? "", datos.hasta ?? "")
    const dias = await validarSolicitud(trabajador, datos)
    const tipo = datos.tipo ?? "legal"
    if (!["legal", "adicional", "compensacion_he"].includes(tipo)) {
        throw new ValidationError("El tipo de vacaciones debe ser legal, adicional o compensación de horas extra")
    }
    // Paquete AM: feriado por horas extra compensadas (art. 32 inc. 4°): se descuenta por horas de su saldo.
    if (tipo === "compensacion_he") {
        const che = require("./compensacion_he.service.js")
        // Paquete AN: medio día (un solo día hábil): la mitad de las horas del día; el resto del día se trabaja.
        const medioDia = datos.medio_dia === true || datos.medio_dia === "true"
        if (medioDia && (datos.desde !== datos.hasta || dias !== 1)) {
            throw new ValidationError("El medio día es de un solo día hábil: desde y hasta deben ser la misma fecha")
        }
        const minutos = Math.round((await che.minutosDeSolicitud(trabajador, dias)) / (medioDia ? 2 : 1))
        const avisos = await che.validarUso(trabajador, { fecha: datos.desde, minutos, hoy: hoyChile() })
        const vacacion = await Vacacion.create({
            trabajador_id: trabajador.id, desde: datos.desde, hasta: datos.hasta, dias_habiles: dias, tipo, minutos, medio_dia: medioDia, anticipadas: false,
            observaciones: typeof datos.observaciones === "string" && datos.observaciones.trim() ? datos.observaciones.trim() : null,
            usuario_registro_id: usuarioId
        })
        const saldo = await che.saldoCompensacionDe(trabajador, datos.desde)
        return { vacacion, saldoDespues: Math.round(saldo.disponible / 60 * 100) / 100, avisos }
    }
    const despues = tipo === "adicional"
        ? await saldoAdicionalesDe(trabajador, { agregar: { id: 0, desde: datos.desde, dias } })
        : await saldoDe(trabajador, { agregar: { id: 0, desde: datos.desde, dias } })
    if (despues === null || (tipo === "adicional" && despues.ganados === 0 && despues.proporcional === 0)) {
        throw new ConflictError("El trabajador no tiene días adicionales de descanso: se ganan con una jornada de sistema excepcional que los tenga (D.S. 48)")
    }

    const vacacion = await Vacacion.create({
        trabajador_id: trabajador.id,
        desde: datos.desde,
        hasta: datos.hasta,
        dias_habiles: dias,
        tipo,
        anticipadas: despues.disponible < 0,
        observaciones: typeof datos.observaciones === "string" && datos.observaciones.trim() ? datos.observaciones.trim() : null,
        usuario_registro_id: usuarioId
    })
    const avisos = despues.disponible < 0
        ? [`Quedan ${Math.abs(despues.disponible)} día(s) como ${tipo === "adicional" ? "días adicionales" : "vacaciones"} anticipados: se descuentan de lo que gane después`]
        : []
    return { vacacion, saldoDespues: despues.disponible, avisos }
}

// El resumen del mes (si existe) toma los días de vacaciones del libro y, si estaba aprobado, vuelve a pendiente.
async function sincronizarResumenes(trabajador, desde, hasta, transaction) {
    for (const { anio, mes } of mesesEntre(desde, hasta)) {
        const periodo = await PeriodoRemuneracion.findOne({ where: { empresa_id: trabajador.empresa_id, anio, mes }, transaction })
        if (periodo === null) {
            continue
        }
        const resumen = await ResumenAsistencia.findOne({ where: { periodo_id: periodo.id, trabajador_id: trabajador.id }, transaction })
        if (resumen === null) {
            continue
        }
        const libro = await libroDelTrabajador(trabajador, anio, mes, transaction)
        const cambios = { dias_vacaciones: libro.totales.dias_vacaciones }
        if (resumen.estado === "aprobado") {
            Object.assign(cambios, { estado: "pendiente", aprobado_por_id: null, fecha_aprobacion: null })
        }
        await resumen.update(cambios, { transaction })
    }
}

// Días del libro en que se marcan las vacaciones: los laborales según la jornada; sin plantilla, lunes a viernes sin feriados.
async function diasParaMarcar(trabajador, desde, hasta, transaction) {
    const dias = []
    const ocupados = []
    for (const { anio, mes } of mesesEntre(desde, hasta)) {
        const libro = await libroDelTrabajador(trabajador, anio, mes, transaction)
        for (const fila of libro.dias) {
            if (fila.fecha < desde || fila.fecha > hasta) {
                continue
            }
            // Sin plantilla o con jornada del art. 25 (sin calendario fijo): lunes a viernes sin feriados.
            const sinHorarioHabil = ["sin_horario", "turnos"].includes(fila.esperado.tipo) && fila.diaSemana >= 1 && fila.diaSemana <= 5
            if (fila.esperado.tipo !== "laboral" && !sinHorarioHabil) {
                continue
            }
            if (fila.marca && fila.marca.estado_aprobacion !== "rechazada") {
                ocupados.push(fila.fecha)
                continue
            }
            dias.push({ fecha: fila.fecha, rechazada: fila.marca?.id ?? null })
        }
    }
    return { dias, ocupados }
}

async function aprobarVacacion(id, empresasPermitidas, usuarioId) {
    const vacacion = await obtenerVacacion(id, empresasPermitidas)
    const trabajador = await Trabajador.findByPk(vacacion.trabajador_id)
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.APROBAR_VACACIONES)
    if (vacacion.estado !== "pendiente") {
        throw new ConflictError(`Las vacaciones están ${vacacion.estado}`)
    }
    await exigirMesesAbiertos(trabajador.empresa_id, vacacion.desde, vacacion.hasta)
    const dias = await validarSolicitud(trabajador, vacacion, vacacion.id)
    if (vacacion.tipo === "compensacion_he") {
        const che = require("./compensacion_he.service.js")
        await che.validarUso(trabajador, { id: vacacion.id, fecha: String(vacacion.desde).slice(0, 10), minutos: Number(vacacion.minutos), hoy: "0000-01-01" })
    }

    // Paquete AN: el medio día no marca el día en el libro (se trabaja la otra mitad): el libro lo lee de la solicitud
    // aprobada y no descuenta esos minutos.
    if (vacacion.medio_dia) {
        return await sequelize.transaction(async (transaction) => {
            await vacacion.update({ estado: "aprobada", aprobado_por_id: usuarioId, fecha_aprobacion: new Date() }, { transaction })
            await sincronizarResumenes(trabajador, vacacion.desde, vacacion.hasta, transaction)
            return vacacion
        })
    }

    return await sequelize.transaction(async (transaction) => {
        const { dias: marcar, ocupados } = await diasParaMarcar(trabajador, vacacion.desde, vacacion.hasta, transaction)
        if (ocupados.length > 0) {
            throw new ConflictError(`Ya hay marcas de asistencia en: ${ocupados.map(fechaChilena).join(", ")}. Elimínalas o recházalas antes de aprobar las vacaciones`)
        }
        const rechazadas = marcar.map((d) => d.rechazada).filter(Boolean)
        if (rechazadas.length > 0) {
            await Asistencia.destroy({ where: { id: rechazadas }, transaction })
        }
        const ahora = new Date()
        for (const { fecha } of marcar) {
            await Asistencia.create({
                trabajador_id: trabajador.id, fecha, tipo: "vacaciones", fuente: "otro", vacacion_id: vacacion.id,
                observaciones: `${{ adicional: "Días adicionales de descanso (D.S. 48)", compensacion_he: "Feriado por horas extra compensadas (art. 32)" }[vacacion.tipo] ?? "Vacaciones"} del ${fechaChilena(vacacion.desde)} al ${fechaChilena(vacacion.hasta)}`,
                usuario_registro_id: usuarioId, estado_aprobacion: "aprobada", aprobado_por_id: usuarioId, fecha_aprobacion: ahora
            }, { transaction })
        }
        const despues = vacacion.tipo === "compensacion_he"
            ? { disponible: 0 }
            : vacacion.tipo === "adicional"
                ? await saldoAdicionalesDe(trabajador, { agregar: { id: vacacion.id, desde: vacacion.desde, dias } })
                : await saldoDe(trabajador, { agregar: { id: vacacion.id, desde: vacacion.desde, dias } })
        await vacacion.update({ estado: "aprobada", dias_habiles: dias, anticipadas: despues.disponible < 0, aprobado_por_id: usuarioId, fecha_aprobacion: ahora }, { transaction })
        await sincronizarResumenes(trabajador, vacacion.desde, vacacion.hasta, transaction)
        return vacacion
    })
}

function exigirMotivo(motivo) {
    if (typeof motivo !== "string" || motivo.trim().length < 3) {
        throw new ValidationError("Indica el motivo")
    }
    return motivo.trim()
}

async function rechazarVacacion(id, motivo, empresasPermitidas, usuarioId) {
    const vacacion = await obtenerVacacion(id, empresasPermitidas)
    await exigirRol(usuarioId, vacacion.Trabajador.empresa_id, PERMISOS.APROBAR_VACACIONES)
    if (vacacion.estado !== "pendiente") {
        throw new ConflictError(`Las vacaciones están ${vacacion.estado}`)
    }
    return await vacacion.update({ estado: "rechazada", motivo: exigirMotivo(motivo), aprobado_por_id: usuarioId, fecha_aprobacion: new Date() })
}

// Anular unas vacaciones aprobadas: se borran sus marcas (meses abiertos) y el resumen vuelve a pendiente.
async function anularVacacion(id, motivo, empresasPermitidas, usuarioId) {
    const vacacion = await obtenerVacacion(id, empresasPermitidas)
    const trabajador = await Trabajador.findByPk(vacacion.trabajador_id)
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.APROBAR_VACACIONES)
    if (vacacion.estado !== "aprobada") {
        throw new ConflictError("Solo se anulan vacaciones aprobadas; una pendiente se elimina o se rechaza")
    }
    const texto = exigirMotivo(motivo)
    await exigirMesesAbiertos(trabajador.empresa_id, vacacion.desde, vacacion.hasta)
    return await sequelize.transaction(async (transaction) => {
        await Asistencia.destroy({ where: { vacacion_id: vacacion.id }, transaction })
        await vacacion.update({ estado: "anulada", motivo: texto }, { transaction })
        await sincronizarResumenes(trabajador, vacacion.desde, vacacion.hasta, transaction)
        return vacacion
    })
}

async function eliminarVacacion(id, empresasPermitidas, usuarioId) {
    const vacacion = await obtenerVacacion(id, empresasPermitidas)
    await exigirRol(usuarioId, vacacion.Trabajador.empresa_id, PERMISOS.SOLICITAR_VACACIONES)
    if (vacacion.estado !== "pendiente") {
        throw new ConflictError("Solo se eliminan solicitudes pendientes")
    }
    await vacacion.destroy()
}

async function listarVacaciones(empresasPermitidas) {
    return await Vacacion.findAll({
        include: [{ model: Trabajador, attributes: ["id", "empresa_id", "persona_id", "fecha_ingreso", "fecha_termino"], where: { empresa_id: empresasPermitidas }, required: true, include: [{ model: Persona, attributes: ["nombres", "apellido_paterno", "apellido_materno", "rut", "dv"] }] }],
        order: [["desde", "DESC"], ["id", "DESC"]]
    })
}

async function saldoTrabajador(trabajadorId, empresasPermitidas) {
    const trabajador = await obtenerTrabajador(trabajadorId, empresasPermitidas)
    if (!trabajador.fecha_ingreso) {
        throw new ConflictError("El trabajador no tiene fecha de ingreso")
    }
    const inicial = await VacacionSaldoInicial.findOne({ where: { trabajador_id: trabajador.id } })
    const { saldoCompensacionDe } = require("./compensacion_he.service.js")
    const adicionales = await saldoAdicionalesDe(trabajador)
    if (adicionales) {
        adicionales.pagos = (await PagoDiasAdicionales.findAll({ where: { trabajador_id: trabajador.id }, include: [PeriodoRemuneracion], order: [["id", "ASC"]] }))
            .map((p) => ({ id: p.id, mes: `${p.PeriodoRemuneracion.anio}-${String(p.PeriodoRemuneracion.mes).padStart(2, "0")}`, dias: Number(p.dias), abierto: p.PeriodoRemuneracion.estado === "abierto", observaciones: p.observaciones }))
    }
    return { ...(await saldoDe(trabajador)), saldoInicial: inicial, adicionales, compensacionHe: await saldoCompensacionDe(trabajador, hoyChile()) }
}

// Saldo inicial (días pendientes de períodos cumplidos a una fecha de corte). dias = null lo borra.
async function guardarSaldoInicial(trabajadorId, datos, empresasPermitidas, usuarioId) {
    const trabajador = await obtenerTrabajador(trabajadorId, empresasPermitidas)
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.APROBAR_VACACIONES)
    if (datos?.dias === null) {
        await VacacionSaldoInicial.destroy({ where: { trabajador_id: trabajador.id } })
        return null
    }
    const dias = Number(String(datos?.dias ?? "").replace(",", "."))
    if (!Number.isFinite(dias) || dias < 0 || dias > 200) {
        throw new ValidationError("Los días pendientes deben ser un número entre 0 y 200")
    }
    if (!esFechaValida(datos.fecha_corte) || datos.fecha_corte < trabajador.fecha_ingreso || datos.fecha_corte > hoyChile()) {
        throw new ValidationError("La fecha de corte debe ser una fecha válida, desde el ingreso y hasta hoy")
    }
    const valores = {
        trabajador_id: trabajador.id, fecha_corte: datos.fecha_corte, dias: Math.round(dias * 100) / 100,
        documento: typeof datos.documento === "string" && datos.documento.trim() ? datos.documento.trim().slice(0, 200) : null,
        usuario_registro_id: usuarioId
    }
    const existente = await VacacionSaldoInicial.findOne({ where: { trabajador_id: trabajador.id } })
    return existente ? await existente.update(valores) : await VacacionSaldoInicial.create(valores)
}

// Feriado progresivo (art. 68): años con empleadores anteriores de la persona, con el respaldo obligatorio
// (certificado de cotizaciones de la AFP). anios = null lo borra. Se reconocen hasta 10 al calcular.
async function guardarProgresivo(personaId, datos, empresasPermitidas, usuarioId) {
    const { obtenerPersonaPorId } = require("../trabajadores/persona.service.js")
    const persona = await obtenerPersonaPorId(personaId, empresasPermitidas)
    await exigirRol(usuarioId, persona.empresa_id, PERMISOS.APROBAR_VACACIONES)
    if (datos?.anios === null) {
        return await persona.update({ anios_previos_progresivo: null, respaldo_progresivo: null })
    }
    const anios = Number(datos?.anios)
    if (!Number.isInteger(anios) || anios < 0 || anios > 60) {
        throw new ValidationError("Los años con empleadores anteriores deben ser un número entero entre 0 y 60")
    }
    const respaldo = typeof datos.respaldo === "string" ? datos.respaldo.trim() : ""
    if (anios > 0 && respaldo.length < 3) {
        throw new ValidationError("Indica el respaldo: certificado de cotizaciones de la AFP (número, fecha o descripción)")
    }
    return await persona.update({ anios_previos_progresivo: anios, respaldo_progresivo: respaldo.slice(0, 200) || null })
}

// Art. 44: relación de hasta 30 días, o hasta 60 si su primer contrato era a plazo fijo pactado por hasta 30 días.
async function aplicaArt44(trabajador) {
    const { ContratoAnexo } = require("../shared/associations.js")
    const { contratoOriginal } = require("../contratos/contrato_original.js")
    const duracion = (desde, hasta) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86400000) + 1
    const total = duracion(trabajador.fecha_ingreso, trabajador.fecha_termino)
    if (total <= 30) {
        return true
    }
    if (total > 60) {
        return false
    }
    const primero = await ContratoTrabajo.findOne({ where: { trabajador_id: trabajador.id, estado: { [Op.ne]: "anulado" } }, order: [["fecha_inicio", "ASC"]] })
    if (!primero) {
        return false
    }
    const anexos = await ContratoAnexo.findAll({ where: { contrato_id: primero.id } })
    const original = contratoOriginal(primero.toJSON(), anexos.map((a) => a.toJSON()))
    return original.tipo_contrato === "plazo_fijo" && Boolean(original.fecha_termino) && duracion(original.fecha_inicio, original.fecha_termino) <= 30
}

// Feriado a pagar en el finiquito (días del módulo de vacaciones a la fecha del término).
async function feriadoParaFiniquito(trabajador) {
    const saldo = await saldoDe(trabajador, { aFecha: trabajador.fecha_termino })
    const comuna = await comunaDelContrato(trabajador.id, trabajador.fecha_termino)
    const hasta = new Date(Date.parse(`${trabajador.fecha_termino}T00:00:00Z`) + 400 * 86400000).toISOString().slice(0, 10)
    const feriados = await feriadosEntre(trabajador.fecha_termino, hasta, comuna)
    const art44 = await aplicaArt44(trabajador)
    const legal = feriadoFiniquito({ saldo, fechaTermino: trabajador.fecha_termino, feriados, art44 })
    // Paquete AL: días adicionales del D.S. 48, a continuación del feriado legal.
    const adicionales = adicionalesFiniquito({
        saldo: await saldoAdicionalesDe(trabajador, { aFecha: trabajador.fecha_termino }),
        fechaTermino: trabajador.fecha_termino, feriados, art44, habilesLegal: legal.habiles
    })
    return {
        ...legal,
        adicionales,
        ganados: saldo.ganados,
        tomados: saldo.tomados,
        periodos: saldo.periodos.filter((p) => p.cumplido).map(({ tipo, numero, desde, hasta: fin, ganados, tomados, pendientes }) => ({ tipo, numero, desde, hasta: fin, ganados, tomados, pendientes }))
    }
}

module.exports = {
    feriadoParaFiniquito,
    aplicaArt44,
    guardarProgresivo,
    crearVacacion, aprobarVacacion, rechazarVacacion, anularVacacion, eliminarVacacion,
    listarVacaciones, saldoTrabajador, guardarSaldoInicial, mesesEntre,
    registrarPagoAdicionales, eliminarPagoAdicionales,
    // Paquete AY: para el informe de saldos de vacaciones.
    saldoDe, saldoAdicionalesDe
}
