const {
    ContratoTrabajo, ContratoAnexo, Trabajador, Cargo, Empresa, Persona, Sucursal, Afp, Isapre, SituacionPrevisional, Jornada,
    Asistencia, LicenciaMedica, ResumenAsistencia, VariablePeriodo, Liquidacion, Finiquito
} = require("../shared/associations.js")
const { sequelize } = require("../shared/database.js")
const { armarContrato } = require("./armar_contrato.js")
const { contratoOriginal } = require("./contrato_original.js")
const { situacionDelMes } = require("../remuneraciones/tipo_cotizante.js")
const { mesesQueSuma, conLimiteTrabajadores } = require("../cuentas/consumo.service.js")
const { Op } = require("sequelize")
const { NotFoundError, ConflictError, ValidationError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { COMUNAS } = require("../shared/comunas_lre.js")
const { esFechaValida } = require("../shared/fechas.js")
const { exigirSinCruce } = require("../trabajadores/relaciones.js")
const { lugarDeSucursal, lugarDeCasaMatriz } = require("../empresas/sucursales.js")
const { erroresFechasContrato, erroresDuracion, limiteHaciaAdelante, hoyEnChile } = require("./fechas_contrato.js")

// Los contratos por hora son honorarios, que el sistema todavía no contempla: no se crean nuevos (los que existan se
// siguen liquidando). Ver «Sistema por hora» en el SPEC.
const MENSAJE_POR_HORA = "El sistema de remuneración por hora corresponde a honorarios, que el sistema todavía no contempla"


// Lugar de prestación: en la casa matriz (en_casa_matriz: true), en una sucursal (sucursal_id) o escrito a mano.
// Con casa matriz o sucursal, el lugar y la comuna se copian de ellas (lo escrito a mano se ignora).
// Una sucursal desactivada se puede mantener en el contrato que ya la tenía, pero no asignarse de nuevo.
async function resolverLugar(datos, empresaId, sucursalYaAsignada) {
    if (datos.en_casa_matriz === true) {
        const lugar = lugarDeCasaMatriz(await Empresa.findByPk(empresaId))
        if (lugar.error) {
            throw new ValidationError(lugar.error)
        }
        Object.assign(datos, lugar)
    } else if (datos.sucursal_id !== undefined && datos.sucursal_id !== null && datos.sucursal_id !== "") {
        const sucursal = /^\d+$/.test(String(datos.sucursal_id)) ? await Sucursal.findByPk(datos.sucursal_id) : null
        if (sucursal === null || sucursal.empresa_id !== empresaId || (!sucursal.activo && sucursal.id !== sucursalYaAsignada)) {
            throw new NotFoundError("Sucursal no encontrada")
        }
        Object.assign(datos, lugarDeSucursal(sucursal))
    } else if (datos.sucursal_id === "") {
        datos.sucursal_id = null
    }
    delete datos.en_casa_matriz
}

async function validarDatosContrato(datos, empresaId, jornadaYaAsignada = null, sucursalYaAsignada = null, alternativasYaAsignadas = []) {
    // Fechas dentro de rangos razonables (un año mal digitado deja un contrato imposible de liquidar).
    const erroresFechas = erroresFechasContrato(datos, hoyEnChile())
    if (erroresFechas.length > 0) {
        throw new ValidationError(erroresFechas.join(". "))
    }
    // Plazo fijo con fecha de término; obra o faena con la obra, faena o hito que le pone término (y sin fecha).
    const duracion = erroresDuracion(datos)
    if (duracion.errores.length > 0) {
        throw new ValidationError(duracion.errores.join(". "))
    }
    datos.obra_faena_descripcion = duracion.obra
    if (datos.tipo_contrato === "indefinido") {
        datos.fecha_termino = null
    }

    await resolverLugar(datos, empresaId, sucursalYaAsignada)

    // Las funciones son opcionales: un texto en blanco se guarda como vacío (null).
    if (typeof datos.funciones === "string") {
        datos.funciones = datos.funciones.trim() === "" ? null : datos.funciones.trim()
    }

    const cargo = await Cargo.findByPk(datos.cargo_id)

    if (cargo === null || cargo.empresa_id !== empresaId) {
        throw new NotFoundError("Cargo no encontrado")
    }

    if (datos.comuna_prestacion !== undefined && datos.comuna_prestacion !== null && COMUNAS[datos.comuna_prestacion] === undefined) {
        throw new ValidationError("La comuna de prestación no está en la tabla de la Dirección del Trabajo")
    }

    if (datos.jornada_id !== undefined && datos.jornada_id !== null) {
        const jornada = await Jornada.findByPk(datos.jornada_id)

        // Una plantilla desactivada se puede mantener en el contrato que ya la tenía, pero no asignarse de nuevo.
        if (jornada === null || jornada.empresa_id !== empresaId || (!jornada.activo && jornada.id !== jornadaYaAsignada)) {
            throw new NotFoundError("Jornada no encontrada")
        }

        if (datos.tipo_jornada === "excluido_limitacion") {
            throw new ConflictError("Un contrato excluido de la limitación de jornada no lleva plantilla de horario")
        }

        // Promedio semanal del ciclo; los días pueden ser fraccionarios (un 7x7 trabaja 3,5 días por semana).
        datos.horas_semanales = jornada.horas_semanales
        datos.dias_trabajados = String(Number(jornada.dias_trabajados))
    }

    // Paquete BQ: jornadas alternativas pactadas (misma duración semanal que el contrato).
    if (datos.jornadas_alternativas !== undefined) {
        const alternativas = require("./jornadas_alternativas.js")
        datos.jornadas_alternativas = await alternativas.validarAlternativas(alternativas.normalizarAlternativas(datos.jornadas_alternativas), {
            empresaId, jornadaPrincipalId: datos.jornada_id, horasSemanales: datos.horas_semanales, tipoJornada: datos.tipo_jornada, yaAsignadas: alternativasYaAsignadas
        })
    }
}

// reemplazo (paquete AT): { contrato, motivo } = contrato vigente que se anula y se reemplaza por este, en la misma
// transacción (ver reemplazarContrato).
async function crearContrato(datos, empresasPermitidas, usuarioId, { reemplazo = null } = {}) {
    if (datos.sistema_remuneracion === "hora") {
        throw new ValidationError(MENSAJE_POR_HORA)
    }
    const trabajador = await Trabajador.findByPk(datos.trabajador_id)

    if (trabajador === null || !empresasPermitidas.includes(trabajador.empresa_id)) {
        throw new NotFoundError("Trabajador no encontrado")
    }

    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.GESTIONAR_FICHAS)

    // Una relación terminada se cerró: no recibe contratos. Volver a contratar a la persona es una relación nueva
    // (otro Trabajador de la misma persona), con su propio ingreso, contrato, vacaciones y finiquito.
    if (trabajador.fecha_termino) {
        throw new ConflictError(`Esta relación laboral terminó el ${String(trabajador.fecha_termino).split("-").reverse().join("-")} y quedó cerrada. Para volver a contratar a la persona, crea una relación nueva desde sus datos personales («Nueva relación laboral») y haz el contrato en ella`)
    }

    const contratoVigente = await ContratoTrabajo.findOne({
        where: {
            trabajador_id: datos.trabajador_id,
            estado: "vigente"
        }
    })

    if (contratoVigente !== null && contratoVigente.id !== reemplazo?.contrato.id) {
        throw new ConflictError("El trabajador ya tiene un contrato vigente")
    }

    await validarDatosContrato(datos, trabajador.empresa_id)

    // Paquete AQ: el rol privado solo lo marcan ADMIN y JEFE_RRHH.
    if (datos.rol_privado !== undefined && typeof datos.rol_privado !== "boolean") {
        throw new ValidationError("Rol privado debe ser sí o no")
    }
    if (datos.rol_privado === true) {
        await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.MARCAR_ROL_PRIVADO)
    }

    // Paquete AR: centro de costo (opcional) desde el inicio del contrato; después cambia con su historial.
    const centroCostoId = datos.centro_costo_id === undefined || datos.centro_costo_id === "" ? null : datos.centro_costo_id
    const centros = require("../empresas/centro_costo.service.js")
    // Paquete AW: un usuario limitado a ciertos centros debe elegir uno de los suyos.
    if (centroCostoId !== null || await require("../shared/acceso_centros.js").centrosPermitidos(usuarioId, trabajador.empresa_id)) {
        await centros.validarAsignacionInicial(trabajador.empresa_id, centroCostoId, datos.fecha_inicio, usuarioId)
    }
    // Paquete BP: también adjunta los anexos personalizados de las plantillas «adjuntar a todo contrato nuevo».
    const asignarCentro = async (transaction, contrato) => {
        if (centroCostoId !== null) {
            await centros.asignarCentro(trabajador.id, { centro_costo_id: centroCostoId, vigente_desde: datos.fecha_inicio }, empresasPermitidas, usuarioId, { transaction, sinPermiso: true })
        }
        await require("./anexo_personalizado.service.js").adjuntarPlantillas(contrato, trabajador.empresa_id, usuarioId, transaction)
    }

    const campos = [
        "trabajador_id",
        "tipo_contrato",
        "fecha_inicio",
        "fecha_termino",
        "causal_plazo_fijo",
        "obra_faena_descripcion",
        "cargo_id",
        "funciones",
        "lugar_prestacion_servicios",
        "tipo_jornada",
        "horas_semanales",
        "dias_trabajados",
        "jornada_id",
        "jornadas_alternativas",
        "sistema_remuneracion",
        "sueldo_base",
        "periodicidad_pago",
        "comuna_prestacion",
        "sucursal_id",
        "rol_privado"
    ]

    if (reemplazo) {
        return await crearReemplazo({ datos, campos, trabajador, reemplazo, asignarCentro })
    }

    if (trabajador.estado !== "postulante") {
        if (typeof datos.fecha_inicio === "string" && datos.fecha_inicio < trabajador.fecha_ingreso) {
            throw new ValidationError("El contrato no puede empezar antes de la fecha de ingreso del trabajador")
        }
        return await sequelize.transaction(async (transaction) => {
            const contrato = await ContratoTrabajo.create(datos, { fields: campos, transaction })
            await asignarCentro(transaction, contrato)
            return contrato
        })
    }

    // Primer contrato de un postulante: la fecha de ingreso de la relación pasa a ser el inicio del contrato
    // (la del postulante era tentativa). No puede cruzarse con otra relación de la persona.
    if (typeof datos.fecha_inicio !== "string" || !esFechaValida(datos.fecha_inicio)) {
        throw new ValidationError("Fecha de inicio del contrato inválida")
    }
    await exigirSinCruce(Trabajador, { personaId: trabajador.persona_id, empresaId: trabajador.empresa_id, desde: datos.fecha_inicio, excluirId: trabajador.id })

    const antes = {
        estado: trabajador.estado,
        fecha_ingreso: trabajador.fecha_ingreso,
        fecha_termino: trabajador.fecha_termino
    }
    const meses = mesesQueSuma(antes, { ...antes, estado: "activo" })
    const empresa = await Empresa.findByPk(trabajador.empresa_id)

    return await conLimiteTrabajadores(empresa.cuenta_id, meses, async (transaction) => {
        const contrato = await ContratoTrabajo.create(datos, { fields: campos, transaction })
        await trabajador.update({ estado: "activo", fecha_ingreso: datos.fecha_inicio }, { transaction })
        await asignarCentro(transaction, contrato)
        return contrato
    })
}


// ---------- Paquete AT: anular y reemplazar un contrato con error ----------
// Un contrato firmado con un error (por ejemplo, indefinido cuando era a plazo fijo) que ya tiene asistencia no se
// puede anular solo (produjo efectos), pero la asistencia, las licencias, las variables y los resúmenes son del
// trabajador, no del contrato: se anula el contrato malo (queda guardado con su motivo) y en la misma transacción se
// crea el correcto, que queda con la firma pendiente. No se permite si ya hay liquidaciones emitidas, finiquito o
// anexos firmados (se anulan primero), ni con resúmenes aprobados (se desaprueban y se regeneran con el contrato nuevo).

async function crearReemplazo({ datos, campos, trabajador, reemplazo, asignarCentro }) {
    const anterior = reemplazo.contrato
    if (typeof datos.fecha_inicio !== "string" || !esFechaValida(datos.fecha_inicio)) {
        throw new ValidationError("Fecha de inicio del contrato inválida")
    }
    // ¿Es el único contrato válido de la relación? Entonces el inicio puede cambiar y la fecha de ingreso lo sigue,
    // siempre que no quede asistencia ni licencias antes del nuevo inicio.
    const otros = await ContratoTrabajo.count({ where: { trabajador_id: trabajador.id, id: { [Op.ne]: anterior.id }, estado: { [Op.ne]: "anulado" } } })
    if (otros === 0) {
        if (datos.fecha_inicio !== trabajador.fecha_ingreso) {
            await exigirSinCruce(Trabajador, { personaId: trabajador.persona_id, empresaId: trabajador.empresa_id, desde: datos.fecha_inicio, excluirId: trabajador.id })
            const antes = await Asistencia.count({ where: { trabajador_id: trabajador.id, fecha: { [Op.lt]: datos.fecha_inicio } } })
                + await LicenciaMedica.count({ where: { trabajador_id: trabajador.id, fecha_inicio: { [Op.lt]: datos.fecha_inicio } } })
            if (antes > 0) {
                throw new ConflictError("Hay asistencia o licencias anteriores al nuevo inicio del contrato: elimínalas o deja el inicio como estaba")
            }
        }
    } else if (datos.fecha_inicio < trabajador.fecha_ingreso) {
        throw new ValidationError("El contrato no puede empezar antes de la fecha de ingreso del trabajador")
    }

    return await sequelize.transaction(async (transaction) => {
        await ContratoAnexo.update({ estado_firma: "rechazado" }, { where: { contrato_id: anterior.id, estado_firma: "pendiente" }, transaction })
        await anterior.update({
            estado: "anulado",
            estado_firma: anterior.estado_firma === "firmado" ? "firmado" : "rechazado",
            motivo_anulacion: reemplazo.motivo,
            fecha_anulacion: new Date()
        }, { transaction })
        const contrato = await ContratoTrabajo.create({ ...datos, rol_privado: anterior.rol_privado }, { fields: campos, transaction })
        // Paquete BP: los anexos personalizados pendientes pasan al contrato nuevo (los firmados quedan con el anulado).
        await require("../shared/associations.js").AnexoPersonalizado.update({ contrato_id: contrato.id }, { where: { contrato_id: anterior.id, estado: "pendiente" }, transaction })
        if (otros === 0 && datos.fecha_inicio !== trabajador.fecha_ingreso) {
            await trabajador.update({ fecha_ingreso: datos.fecha_inicio }, { transaction })
        }
        await asignarCentro(transaction, contrato)
        return contrato
    })
}

async function reemplazarContrato(id, entrada, empresasPermitidas, usuarioId) {
    const anterior = await obtenerContratoPorId(id, empresasPermitidas)
    await exigirRol(usuarioId, anterior.Trabajador.empresa_id, PERMISOS.FIRMAR_CONTRATO)
    const motivo = entrada?.motivo
    if (typeof motivo !== "string" || motivo.trim().length < 5) {
        throw new ValidationError("Indica el motivo del reemplazo (mínimo 5 caracteres)")
    }
    if (anterior.estado !== "vigente") {
        throw new ConflictError("Solo se reemplaza un contrato vigente")
    }
    if (await ContratoAnexo.count({ where: { contrato_id: anterior.id, estado_firma: "firmado" } }) > 0) {
        throw new ConflictError("El contrato tiene anexos firmados: anúlalos primero (Anular (error) en cada anexo) o corrige con un anexo nuevo")
    }
    const trabajadorId = anterior.trabajador_id
    if (await Finiquito.count({ where: { trabajador_id: trabajadorId } }) > 0) {
        throw new ConflictError("El trabajador tiene un finiquito registrado: el contrato no se reemplaza")
    }
    if (await Liquidacion.count({ where: { trabajador_id: trabajadorId, estado: "emitida" } }) > 0) {
        throw new ConflictError("El trabajador ya tiene liquidaciones emitidas: el contrato produjo efectos y no se reemplaza; corrige con un anexo")
    }
    if (await ResumenAsistencia.count({ where: { trabajador_id: trabajadorId, estado: "aprobado" } }) > 0) {
        throw new ConflictError("El trabajador tiene resúmenes de asistencia aprobados: desapruébalos primero (después se regeneran con el contrato nuevo)")
    }
    const datos = { ...(entrada?.contrato ?? {}), trabajador_id: trabajadorId }
    delete datos.rol_privado
    const contrato = await crearContrato(datos, empresasPermitidas, usuarioId, { reemplazo: { contrato: anterior, motivo: motivo.trim() } })

    const avisos = ["El contrato nuevo quedó con la firma pendiente: imprímelo y fírmalo"]
    if (await ResumenAsistencia.count({ where: { trabajador_id: trabajadorId } }) > 0) {
        avisos.push("Vuelve a generar los resúmenes de asistencia del trabajador, para que tomen el contrato nuevo")
    }
    if (await Liquidacion.count({ where: { trabajador_id: trabajadorId, estado: "calculada" } }) > 0) {
        avisos.push("Recalcula las liquidaciones ya calculadas del trabajador")
    }
    return { anulado: anterior.id, contrato, avisos }
}

async function listarContratos(empresasPermitidas) {
    return await ContratoTrabajo.findAll({
        include: [{
            model: Trabajador,
            where: {
                empresa_id: { [Op.in]: empresasPermitidas }
            },
            required: true
        }]
    })
}

async function obtenerContratoPorId(id, empresasPermitidas) {
    const contrato = await ContratoTrabajo.findByPk(id, {
        include: [Trabajador]
    })

    if (contrato === null || !empresasPermitidas.includes(contrato.Trabajador.empresa_id)) {
        throw new NotFoundError("Contrato no encontrado")
    }

    return contrato

}

// Paquete AE: descanso dominical (art. 38). Causal (ninguna, N° 2, N° 7, otra), «contratado solo para sábados, domingos
// o festivos» y, para el N° 7, el recargo de domingo pactado (a lo menos 30 %, art. 38 inc. 2°; reemplaza un «bono
// domingo» propio). Son datos de gestión del contrato vigente: se cambian sin anexo.
const CAUSALES_ART38 = ["ninguna", "n2", "n7", "otra"]
const RECARGO_DOMINGO_MINIMO = 30

async function actualizarDomingos(id, datos, empresasPermitidas, usuarioId) {
    const contrato = await obtenerContratoPorId(id, empresasPermitidas)
    await exigirRol(usuarioId, contrato.Trabajador.empresa_id, PERMISOS.GESTIONAR_FICHAS)
    if (contrato.estado !== "vigente") {
        throw new ConflictError("Solo se actualiza el descanso dominical de un contrato vigente")
    }
    const causal = datos?.art38_causal ?? contrato.art38_causal
    if (!CAUSALES_ART38.includes(causal)) {
        throw new ValidationError("La causal del art. 38 debe ser ninguna, N° 2, N° 7 u otra")
    }
    let recargo = null
    if (causal === "n7") {
        recargo = datos?.recargo_domingo === undefined || datos?.recargo_domingo === null || datos?.recargo_domingo === ""
            ? Number(contrato.recargo_domingo ?? RECARGO_DOMINGO_MINIMO)
            : Number(datos.recargo_domingo)
        if (!Number.isFinite(recargo) || recargo < RECARGO_DOMINGO_MINIMO || recargo > 300) {
            throw new ValidationError(`El recargo de domingo del N° 7 es a lo menos ${RECARGO_DOMINGO_MINIMO} % (art. 38 inc. 2°)`)
        }
    }
    const anio38bis = datos?.domingos_38bis_anio ?? contrato.domingos_38bis_anio ?? "contrato"
    if (!["contrato", "calendario"].includes(anio38bis)) {
        throw new ValidationError("El año de los domingos del art. 38 bis es el de vigencia del contrato o el calendario")
    }
    return await contrato.update({
        domingos_38bis_anio: causal === "n7" ? anio38bis : "contrato",
        pacto_sabados_38bis: causal === "n7" && (datos?.pacto_sabados_38bis === true || (datos?.pacto_sabados_38bis === undefined && contrato.pacto_sabados_38bis)),
        art38_causal: causal,
        solo_fin_semana: causal === "ninguna" ? false : datos?.solo_fin_semana === true || (datos?.solo_fin_semana === undefined && contrato.solo_fin_semana),
        recargo_domingo: recargo
    })
}

// Paquete AM: pacto escrito para compensar horas extra con días adicionales de feriado (art. 32 inc. 4°). Con fecha =
// hay pacto; null lo quita (lo ya compensado sigue su curso: se usa o se paga al vencer).
async function actualizarCompensacionHe(id, datos, empresasPermitidas, usuarioId) {
    const contrato = await obtenerContratoPorId(id, empresasPermitidas)
    await exigirRol(usuarioId, contrato.Trabajador.empresa_id, PERMISOS.GESTIONAR_FICHAS)
    if (contrato.estado !== "vigente") {
        throw new ConflictError("Solo se actualiza el pacto de un contrato vigente")
    }
    const fecha = datos?.pacto_compensacion_he
    if (fecha === null || fecha === "" || fecha === undefined) {
        return await contrato.update({ pacto_compensacion_he: null })
    }
    if (typeof fecha !== "string" || !esFechaValida(fecha) || fecha < String(contrato.fecha_inicio).slice(0, 10)) {
        throw new ValidationError("La fecha del pacto debe ser válida y no anterior al inicio del contrato")
    }
    return await contrato.update({ pacto_compensacion_he: fecha })
}

// Paquete AQ: marca o quita el rol privado. Es una clasificación interna (no va en el contrato ni necesita anexo).
// Se puede cambiar en un contrato vigente o terminado; uno anulado ya no cuenta.
async function actualizarRolPrivado(id, datos, empresasPermitidas, usuarioId) {
    const contrato = await obtenerContratoPorId(id, empresasPermitidas)
    await exigirRol(usuarioId, contrato.Trabajador.empresa_id, PERMISOS.MARCAR_ROL_PRIVADO)
    if (typeof datos?.rol_privado !== "boolean") {
        throw new ValidationError("Indique si el contrato es de rol privado (true o false)")
    }
    if (contrato.estado === "anulado") {
        throw new ConflictError("El contrato está anulado: no se cambia su rol privado")
    }
    return await contrato.update({ rol_privado: datos.rol_privado })
}

async function firmarContrato(id, fechaFirma, empresasPermitidas, usuarioId) {
    const contrato = await obtenerContratoPorId(id, empresasPermitidas)

    await exigirRol(usuarioId, contrato.Trabajador.empresa_id, PERMISOS.FIRMAR_CONTRATO)

    if (contrato.estado_firma !== "pendiente") {
        throw new ConflictError("El contrato ya fue firmado o rechazado")
    }

    if (contrato.fecha_inicio > limiteHaciaAdelante(hoyEnChile())) {
        throw new ValidationError("El contrato empieza más de un año después de hoy: revisa el año y corrígelo antes de firmar")
    }

    const fecha = fechaFirma ?? new Date()
    if (fechaFirma !== undefined && (!esFechaValida(fechaFirma) || fechaFirma < contrato.fecha_inicio)) {
        throw new ValidationError("La fecha de firma debe ser válida (AAAA-MM-DD) y no anterior al inicio del contrato")
    }

    return await contrato.update({ estado_firma: "firmado", fecha_firma: fecha })
}

async function documentoContrato(id, empresasPermitidas) {
    const contrato = await ContratoTrabajo.findByPk(id, {
        include: [
            Cargo,
            Jornada,
            { model: Trabajador, include: [{ model: Persona, include: [Afp, Isapre, SituacionPrevisional] }] }
        ]
    })

    if (contrato === null || !empresasPermitidas.includes(contrato.Trabajador.empresa_id)) {
        throw new NotFoundError("Contrato no encontrado")
    }

    const empresa = await Empresa.findByPk(contrato.Trabajador.empresa_id)
    const persona = contrato.Trabajador.Persona
    const situaciones = persona.SituacionesPrevisionales.map((s) => s.toJSON())
    // El documento es el contrato tal como se firmó: los cambios posteriores constan en sus anexos.
    const anexos = await ContratoAnexo.findAll({ where: { contrato_id: contrato.id } })
    const original = contratoOriginal(contrato.toJSON(), anexos.map((a) => a.toJSON()))
    const jornada = Number(original.jornada_id) === Number(contrato.jornada_id)
        ? contrato.Jornada
        : original.jornada_id ? await Jornada.findByPk(Number(original.jornada_id)) : null

    // Paquete BL: empresaId para dibujar su logo (no va en el texto del contrato).
    return { ...armarContrato({
        contrato: original,
        persona: persona.toJSON(),
        empresa: empresa.toJSON(),
        cargo: contrato.Cargo?.nombre ?? "",
        jornada: jornada ? jornada.toJSON() : null,
        // Paquete BQ: jornadas alternativas pactadas en el contrato.
        alternativas: (contrato.jornadas_alternativas ?? []).length
            ? (await Jornada.findAll({ where: { id: contrato.jornadas_alternativas.map(Number) } })).map((j) => j.toJSON())
                .sort((a, b) => contrato.jornadas_alternativas.map(Number).indexOf(a.id) - contrato.jornadas_alternativas.map(Number).indexOf(b.id))
            : [],
        diasAvisoTurnos: empresa.dias_aviso_turnos ?? 7,
        // Paquete CT: el cargo dice si conduce (cláusula del art. 25).
        conduce: contrato.Cargo?.conduce ?? null,
        trabajador: contrato.Trabajador,
        afp: persona.Afp,
        isapre: persona.Isapre,
        // Calidad de cotizante (activo o pensionado) vigente al inicio del contrato.
        situacion: situacionDelMes(situaciones, contrato.fecha_inicio)
    }), empresaId: empresa.id }
}

// Un contrato solo se corrige o anula mientras la firma está pendiente: todavía no produce efecto
// entre las partes. Firmado, los cambios van por anexo y el término por finiquito.
async function exigirContratoSinFirmar(contrato) {
    if (contrato.estado !== "vigente" || contrato.estado_firma !== "pendiente") {
        throw new ConflictError("Solo se puede corregir o anular un contrato vigente con la firma pendiente. Un contrato firmado se modifica con un anexo.")
    }

    const anexos = await ContratoAnexo.count({ where: { contrato_id: contrato.id } })
    if (anexos > 0) {
        throw new ConflictError("El contrato tiene anexos registrados; no se puede corregir ni anular")
    }
}

async function corregirContrato(id, datos, empresasPermitidas, usuarioId) {
    const contrato = await obtenerContratoPorId(id, empresasPermitidas)

    await exigirRol(usuarioId, contrato.Trabajador.empresa_id, PERMISOS.GESTIONAR_FICHAS)
    await exigirContratoSinFirmar(contrato)
    if (datos.sistema_remuneracion === "hora" && contrato.sistema_remuneracion !== "hora") {
        throw new ValidationError(MENSAJE_POR_HORA)
    }

    // Se valida con los datos finales: lo que llega encima de lo que ya tenía el contrato.
    const finales = { ...contrato.toJSON(), ...datos }
    if (datos.tipo_jornada === "excluido_limitacion" && datos.jornada_id === undefined) {
        finales.jornada_id = null
    }
    await validarDatosContrato(finales, contrato.Trabajador.empresa_id, contrato.jornada_id, contrato.sucursal_id, contrato.jornadas_alternativas ?? [])

    if (finales.fecha_termino && finales.fecha_termino < finales.fecha_inicio) {
        throw new ValidationError("La fecha de término no puede ser anterior a la de inicio")
    }

    const campos = [
        "tipo_contrato",
        "fecha_inicio",
        "fecha_termino",
        "causal_plazo_fijo",
        "obra_faena_descripcion",
        "cargo_id",
        "funciones",
        "lugar_prestacion_servicios",
        "tipo_jornada",
        "horas_semanales",
        "dias_trabajados",
        "jornada_id",
        "jornadas_alternativas",
        "sistema_remuneracion",
        "sueldo_base",
        "periodicidad_pago",
        "comuna_prestacion",
        "sucursal_id"
    ]

    const cambios = {}
    for (const campo of campos) {
        if (finales[campo] !== undefined) {
            cambios[campo] = finales[campo]
        }
    }

    const inicioAnterior = contrato.fecha_inicio
    const actualizado = await contrato.update(cambios, { fields: campos })

    // Si es el único contrato de la relación, la fecha de ingreso del trabajador sigue al inicio corregido.
    if (cambios.fecha_inicio && cambios.fecha_inicio !== inicioAnterior) {
        const otros = await ContratoTrabajo.count({ where: { trabajador_id: contrato.trabajador_id, id: { [Op.ne]: contrato.id }, estado: { [Op.ne]: "anulado" } } })
        if (otros === 0) {
            await Trabajador.update({ fecha_ingreso: cambios.fecha_inicio }, { where: { id: contrato.trabajador_id } })
        }
    }
    return actualizado
}

// Anula un contrato que no debió existir. Con la firma pendiente basta GESTIONAR_FICHAS. Un contrato ya firmado se puede
// anular solo si fue un error y no produjo efectos en el sistema (ni asistencia, licencias, resúmenes, variables,
// liquidaciones ni finiquitos, ni anexos firmados), con FIRMAR_CONTRATO (ADMIN o JEFE_RRHH). Ver «Contrato firmado
// por error» en el SPEC. El contrato queda guardado como anulado, con su motivo.
async function anularContrato(id, motivo, empresasPermitidas, usuarioId) {
    const contrato = await obtenerContratoPorId(id, empresasPermitidas)

    const firmado = contrato.estado_firma === "firmado"
    await exigirRol(usuarioId, contrato.Trabajador.empresa_id, firmado ? PERMISOS.FIRMAR_CONTRATO : PERMISOS.GESTIONAR_FICHAS)

    if (typeof motivo !== "string" || motivo.trim().length < 5) {
        throw new ValidationError("Indica el motivo de la anulación (mínimo 5 caracteres)")
    }

    if (!firmado) {
        await exigirContratoSinFirmar(contrato)
    } else {
        if (contrato.estado !== "vigente") {
            throw new ConflictError("Solo se puede anular un contrato vigente")
        }
        const anexosFirmados = await ContratoAnexo.count({ where: { contrato_id: contrato.id, estado_firma: "firmado" } })
        if (anexosFirmados > 0) {
            throw new ConflictError("El contrato tiene anexos firmados: produjo efectos y no se puede anular; corresponde terminarlo con finiquito")
        }
    }

    // Si ya hay movimientos del trabajador, el contrato produjo efectos: se termina con finiquito.
    const trabajadorId = contrato.trabajador_id
    const movimientos = [
        [Asistencia, "asistencia registrada"],
        [LicenciaMedica, "licencias médicas registradas"],
        [ResumenAsistencia, "resúmenes de asistencia registrados"],
        [VariablePeriodo, "variables del mes registradas"],
        [Liquidacion, "liquidaciones registradas"],
        [Finiquito, "finiquitos registrados"]
    ]
    for (const [modelo, nombre] of movimientos) {
        if (await modelo.count({ where: { trabajador_id: trabajadorId } }) > 0) {
            throw new ConflictError(`El trabajador ya tiene ${nombre}; el contrato no se puede anular, corresponde terminarlo con finiquito${firmado ? ". Si el contrato tiene un error de datos (por ejemplo, el tipo de contrato), usa «Reemplazar (error)»: anula este y crea el correcto, y la asistencia se mantiene" : ""}`)
        }
    }

    return await sequelize.transaction(async (transaction) => {
        // Los anexos pendientes de un contrato anulado quedan rechazados.
        await ContratoAnexo.update({ estado_firma: "rechazado" }, { where: { contrato_id: contrato.id, estado_firma: "pendiente" }, transaction })
        await contrato.update({
            estado: "anulado",
            // Un contrato firmado conserva la firma (queda constancia de que se firmó y luego se anuló).
            estado_firma: firmado ? "firmado" : "rechazado",
            motivo_anulacion: motivo.trim(),
            fecha_anulacion: new Date()
        }, { transaction })

        // Si no le queda otro contrato válido, el trabajador vuelve a postulante y deja de contar en el plan.
        const otros = await ContratoTrabajo.count({
            where: { trabajador_id: trabajadorId, id: { [Op.ne]: contrato.id }, estado: { [Op.ne]: "anulado" } },
            transaction
        })
        if (otros === 0) {
            await Trabajador.update({ estado: "postulante" }, { where: { id: trabajadorId }, transaction })
        }

        return contrato
    })
}

module.exports = {
    crearContrato,
    reemplazarContrato,
    listarContratos,
    obtenerContratoPorId,
    firmarContrato,
    documentoContrato,
    corregirContrato,
    anularContrato,
    actualizarDomingos,
    actualizarCompensacionHe,
    actualizarRolPrivado
}