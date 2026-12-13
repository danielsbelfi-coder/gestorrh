const { Liquidacion, PeriodoRemuneracion, ContratoTrabajo,
    Trabajador, TramoImpuesto, SituacionPrevisional,
    Persona, Afp, ConceptoRemuneracion,
    ResumenAsistencia, VariablePeriodo, LiquidacionLinea,
    Empresa, LicenciaMedica, ContratoAnexo, Finiquito, LiquidacionEliminada } = require("../shared/associations.js")
const { Op } = require("sequelize")
const { obtenerParametroVigente } = require("./parametro_legal.service.js")
const { obtenerPeriodoPorId, rangoDelPeriodo } = require("./periodo_remuneracion.service.js")
const { NotFoundError, ConflictError, ValidationError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { sequelize } = require("../shared/database.js")
const { calcularDiasPago, DIAS_MES_COMERCIAL, rimaDelMes, diasPorTramo } = require("./dias_pago.js")
const { calcularLiquidacionPorLineas, valorHoraOrdinaria } = require("./calculo_lineas.js")
const { calcularAportesEmpleador } = require("./aportes_empleador.js")
const { contratoDelMes } = require("./contrato_del_mes.js")
const { fechaPagoDelPeriodo } = require("./fecha_pago.service.js")
const { fechasDeMarcas } = require("../asistencia/marcas_asistencia.js")
const { sumarDias, edadAl } = require("../shared/fechas.js")
const { situacionDelMes, tipoCotizante, reglasCotizante } = require("./tipo_cotizante.js")
const { saludParaCcaf, codigoTasaSaludCcaf } = require("./ccaf.js")
const { revisarArt58 } = require("./art58.js")
const { contratoDeLaRelacion } = require("../contratos/contrato_relacion.js")

const FECHA_VIGENCIA_SEGURO_CESANTIA = "2002-10-01"
const ANIOS_MAXIMO_COTIZACION_CESANTIA = 11

function fechaOnceAnios(trabajador) {
    const anioIngreso = Number(trabajador.fecha_ingreso.slice(0, 4))
    const mesYDia = trabajador.fecha_ingreso.slice(4)
    return `${anioIngreso + ANIOS_MAXIMO_COTIZACION_CESANTIA}${mesYDia}`
}

function trabajadorCotizaCesantia(contrato, trabajador, primerDia) {
    const tipoContrato = contrato.tipo_contrato
    const fechaIngreso = trabajador.fecha_ingreso
    const fechaLimite = fechaOnceAnios(trabajador)

    if (tipoContrato === "indefinido" && fechaIngreso > FECHA_VIGENCIA_SEGURO_CESANTIA && primerDia < fechaLimite) {
        return true
    }

    return false
}

function tasaCesantiaEmpleador(contrato, trabajador, parametros, primerDia) {
    if (contrato.tipo_contrato !== "indefinido") {
        return parametros.cesantiaEmpleadorPlazoFijo
    }
    if (trabajador.fecha_ingreso <= FECHA_VIGENCIA_SEGURO_CESANTIA) {
        return 0
    }

    return primerDia < fechaOnceAnios(trabajador) ? parametros.cesantiaEmpleadorIndefinido : parametros.cesantiaEmpleador11Anios
}

const CODIGOS_SISTEMA = [
    "SUELDO_BASE", "GRATIFICACION", "DESCUENTO_ATRASOS", "ASIGNACION_FAMILIAR", "AFP", "SALUD",
    "SALUD_ADICIONAL_ISAPRE", "CESANTIA", "IMPUESTO_UNICO",
    "DESCUENTO_PAGO_EXCESO", "AJUSTE_PAGO_EXCESO",
    "APORTE_CESANTIA", "APORTE_MUTUAL", "APORTE_SANNA",
    "APORTE_SIS", "APORTE_EXPECTATIVA_VIDA", "APORTE_CUENTA_INDIVIDUAL", "APORTE_RENTABILIDAD_PROTEGIDA",
    "APVI_A", "APVI_B", "APVC_A", "APVC_B", "DEPOSITO_CONVENIDO", "DEPOSITO_CONVENIDO_EXCESO", "DESCUENTO_DEPOSITO_CONVENIDO", "APORTE_APVC",
    "REMUNERACION_VARIABLE_VACACIONES", "SEMANA_CORRIDA", "COTIZACION_IPS", "COTIZACION_DESAHUCIO"
]

async function obtenerConceptosSistema() {
    const conceptos = await ConceptoRemuneracion.findAll({
        where: { empresa_id: null, codigo: CODIGOS_SISTEMA }
    })

    const porCodigo = Object.fromEntries(conceptos.map((concepto) => [concepto.codigo, concepto]))
    const faltantes = CODIGOS_SISTEMA.filter((codigo) => !porCodigo[codigo])

    if (faltantes.length > 0) {
        throw new ConflictError(`Faltan conceptos del sistema en el catálogo: ${faltantes.join(", ")}`)
    }

    return porCodigo
}

async function obtenerResumenAprobado(periodoId, trabajadorId) {
    const resumen = await ResumenAsistencia.findOne({
        where: { periodo_id: periodoId, trabajador_id: trabajadorId }
    })

    if (resumen === null || resumen.estado !== "aprobado") {
        throw new ConflictError("La asistencia del mes del trabajador no está cerrada: ciérrala en Asistencia del mes")
    }

    return resumen
}

async function obtenerVariablesDelMes(periodoId, trabajadorId) {
    const variables = await VariablePeriodo.findAll({
        where: { periodo_id: periodoId, trabajador_id: trabajadorId },
        include: [ConceptoRemuneracion]
    })

    const aprobadas = variables
        .filter((variable) => variable.estado === "aprobada")
        .map((variable) => ({
            id: variable.id,
            concepto: variable.ConceptoRemuneracion,
            cantidad: variable.cantidad,
            monto: variable.monto,
            fuente: variable.fuente,
            mes_origen: variable.mes_origen,
            proporcional: variable.proporcional === true
        }))

    return { aprobadas, pendientes: variables.length - aprobadas.length }
}

// Saldo de pago en exceso que queda por descontar: el de la última liquidación vigente del trabajador en un periodo
// anterior (no solo el mes inmediatamente anterior: si un mes no tuvo liquidación, el saldo no se pierde).
// Depósito convenido ya enterado en el año por la persona en la empresa (todas sus relaciones), en los meses
// anteriores y en otra relación del mismo mes. Sirve para el tope anual de 900 UF.
async function depositoConvenidoDelAnio(periodo, trabajador) {
    const relaciones = await Trabajador.findAll({ where: { persona_id: trabajador.persona_id, empresa_id: trabajador.empresa_id }, attributes: ["id"] })
    const periodos = await PeriodoRemuneracion.findAll({
        where: { empresa_id: periodo.empresa_id, anio: periodo.anio, mes: { [Op.lte]: periodo.mes } },
        attributes: ["id", "mes"]
    })
    const mesDe = new Map(periodos.map((p) => [p.id, p.mes]))
    const liquidaciones = await Liquidacion.findAll({
        where: { periodo_id: [...mesDe.keys()], trabajador_id: relaciones.map((r) => r.id), vigente: true },
        attributes: ["id", "periodo_id", "trabajador_id"]
    })
    const previas = liquidaciones.filter((l) => mesDe.get(l.periodo_id) < periodo.mes || l.trabajador_id !== trabajador.id)
    if (previas.length === 0) {
        return 0
    }
    const lineas = await LiquidacionLinea.findAll({
        where: { liquidacion_id: previas.map((l) => l.id), codigo: ["DEPOSITO_CONVENIDO", "DEPOSITO_CONVENIDO_EXCESO"] },
        attributes: ["monto"]
    })
    return lineas.reduce((suma, linea) => suma + Number(linea.monto), 0)
}

// Art. 71: días de feriado aprobados que caen en el mes (corridos, como se cuentan en la liquidación) y promedio de
// comisiones, tratos, semana corrida y bonos variables de los tres últimos meses trabajados completos de la relación.
// null si no tuvo vacaciones en el mes.
async function remuneracionVariableDelMes(periodo, trabajador) {
    const { Vacacion } = require("../shared/associations.js")
    const { diasCorridosEnMes, remuneracionVariableVacaciones } = require("../asistencia/vacaciones.js")
    const { primerDia, ultimoDia } = rangoDelPeriodo(periodo)
    const vacaciones = await Vacacion.findAll({ where: { trabajador_id: trabajador.id, estado: "aprobada", desde: { [Op.lte]: ultimoDia }, hasta: { [Op.gte]: primerDia } } })
    const dias = diasCorridosEnMes(vacaciones.map((v) => ({ desde: v.desde, hasta: v.hasta })), periodo.anio, periodo.mes)
    if (dias === 0) {
        return null
    }
    const { montosMesesAnteriores } = require("./finiquito.service.js")
    const { mesesTrabajadosArt71 } = require("../asistencia/vacaciones.js")
    // Los 3 meses trabajados completos anteriores: sin licencia, permiso sin goce ni días sin contrato (Dict. DT 2921/55).
    const meses = mesesTrabajadosArt71(await montosMesesAnteriores(trabajador, periodo.anio, periodo.mes))
    return { ...remuneracionVariableVacaciones(meses.map((m) => m.montos), dias), periodos: meses.map((m) => m.periodo) }
}

// Contrato diario o por hora: sueldo de los días u horas del libro de asistencia. Semana corrida (art. 45) del sueldo
// diario o por hora y de los haberes variables de devengo diario. Ver «Semana corrida (art. 45)» en el SPEC.
async function sueldoYSemanaCorrida({ periodo, trabajador, contrato, tramosSueldo, resumen, variables, ingresoMinimoMensual }) {
    const sistema = contrato.sistema_remuneracion
    const porDias = sistema === "diario" || sistema === "hora"
    const variablesDiarias = variables
        .filter((v) => v.concepto.tipo === "haber" && v.concepto.devengo_diario === true)
        .reduce((suma, v) => suma + Number(v.monto ?? 0), 0)
    if (!porDias && variablesDiarias === 0) {
        return { sueldoPorDias: null, semanaCorrida: null, valorHoraContrato: undefined, avisos: [] }
    }

    const { libroDelTrabajador } = require("../asistencia/libro_asistencia.service.js")
    const sc = require("./semana_corrida.js")
    const libro = await libroDelTrabajador(trabajador, periodo.anio, periodo.mes)
    const laborales = libro.dias.filter((f) => f.esperado.tipo === "laboral")
    // Art. 25 (paquete W): los días trabajados son los días con turno de conducción aprobado.
    if (libro.dias.some((f) => f.esperado.tipo === "turnos")) {
        return await sueldoYSemanaCorridaArt25({ periodo, trabajador, contrato, tramosSueldo, resumen, variablesDiarias, libro, ingresoMinimoMensual })
    }
    if (libro.dias.some((f) => f.esperado.tipo === "sin_horario")) {
        // Paquete BO: jornada por ciclo sin programación de turnos del trabajador.
        if (libro.dias.some((f) => f.esperado.motivo === "sin_programacion")) {
            const mensajeProgramacion = "La jornada es por turnos y el trabajador no tiene programación de turnos (su día 1 del ciclo): regístrala en su ficha o en Programación de turnos para calcular los días trabajados y la semana corrida"
            if (porDias) throw new ConflictError(mensajeProgramacion)
            return { sueldoPorDias: null, semanaCorrida: null, valorHoraContrato: undefined, avisos: [mensajeProgramacion] }
        }
        if (porDias) {
            throw new ConflictError(`El contrato es ${sistema === "hora" ? "por hora" : "por día"} y no tiene plantilla de jornada: asígnele una (Jornadas y anexo de contrato) para calcular los días trabajados y la semana corrida`)
        }
        return { sueldoPorDias: null, semanaCorrida: null, valorHoraContrato: undefined, avisos: ["Tiene haberes variables de devengo diario, pero el contrato no tiene plantilla de jornada: no se calculó la semana corrida (art. 45). Asígnele una jornada y vuelva a calcular"] }
    }

    const trabajaDomingo = laborales.some((f) => f.diaSemana === 7)
    // Jornada por ciclo (paquete T): la vigente al final del mes decide cómo se cuentan los días de descanso.
    const conPlantilla = (libro.tramos ?? []).filter((t) => t.jornada_id !== null)
    const jornadaFinal = conPlantilla[conPlantilla.length - 1]
    const porCiclo = Boolean(jornadaFinal && jornadaFinal.tipo && jornadaFinal.tipo !== "semanal")
    const semanaCorrida = sc.calcularSemanaCorrida({ sistema, dias: libro.dias, tramos: tramosSueldo, resumen, variablesDiarias, trabajaDomingo, porCiclo })
    if (!porDias) {
        return { sueldoPorDias: null, semanaCorrida, valorHoraContrato: undefined, avisos: [] }
    }
    // Días por semana para el valor hora del contrato diario: en la semanal, los días de la semana con horario; en una
    // jornada por ciclo, el promedio semanal de la jornada (un 7x7 = 3,5).
    const diasSemana = porCiclo && jornadaFinal.dias_trabajados
        ? Number(jornadaFinal.dias_trabajados)
        : new Set(laborales.map((f) => f.diaSemana)).size
    const horasSemanales = Number(contrato.horas_semanales)
    return {
        sueldoPorDias: sc.sueldoPorDias({ sistema, dias: libro.dias, tramos: tramosSueldo, resumen }),
        semanaCorrida,
        valorHoraContrato: sc.valorHoraPorDias({
            sistema,
            sueldo: tramosSueldo[tramosSueldo.length - 1].sueldo,
            diasSemana,
            horasSemanales,
            minimoPorHora: valorHoraOrdinaria(ingresoMinimoMensual, horasSemanales)
        }),
        avisos: []
    }
}

// Jornada del art. 25 (paquete W). El libro se adapta para usar las mismas reglas del sueldo por día y de la semana
// corrida de las jornadas por ciclo:
// - día con turno aprobado → laboral trabajado (un festivo con turno es laboral y sigue contando como festivo);
// - día sin turno con inasistencia, permiso o vacaciones aprobados → laboral (esos días deciden el pago y el divisor);
// - el resto de los días del contrato → libre.
// Así el divisor son los días con turno más los de inasistencia (el criterio de siempre, DT 110/001) y la semana
// corrida paga los domingos y festivos del mes dentro del contrato. Valor hora del contrato diario: valor del día × 30 /
// horas mensuales (con 180 h, el día / 6), nunca menor que con el ingreso mínimo.
async function sueldoYSemanaCorridaArt25({ periodo, trabajador, contrato, tramosSueldo, resumen, variablesDiarias, libro, ingresoMinimoMensual }) {
    const sistema = contrato.sistema_remuneracion
    if (sistema === "hora") {
        throw new ConflictError("La jornada del art. 25 no admite sueldo por hora: usa sueldo mensual o por día")
    }
    const sc = require("./semana_corrida.js")
    const { datosParaRemuneraciones } = require("../asistencia/turno_conduccion.service.js")
    const turnos = await datosParaRemuneraciones(trabajador, periodo.anio, periodo.mes)
    const AUSENCIAS = ["inasistencia", "permiso_sin_goce", "permiso_con_goce", "vacaciones"]
    const dias = libro.dias.map((f) => {
        if (["fuera_contrato", "licencia"].includes(f.esperado.tipo)) {
            return f
        }
        if (turnos.fechasTrabajadas.has(f.fecha)) {
            return { ...f, esperado: { tipo: "laboral", festivo: f.esperado.tipo === "feriado" }, marca: null }
        }
        if (f.esperado.tipo === "turnos") {
            const ausencia = f.marca && AUSENCIAS.includes(f.marca.tipo) && f.marca.estado_aprobacion === "aprobada"
            return { ...f, esperado: { tipo: ausencia ? "laboral" : "libre" } }
        }
        return f
    })
    const semanaCorrida = sc.calcularSemanaCorrida({ sistema, dias, tramos: tramosSueldo, resumen, variablesDiarias, trabajaDomingo: true, porCiclo: true })
    // El aviso de turnos pendientes lo agrega la revisión contra los turnos (avisosLibro), para cualquier sistema.
    const avisos = []
    if (sistema !== "diario") {
        return { sueldoPorDias: null, semanaCorrida, valorHoraContrato: undefined, avisos }
    }
    const valorDia = Number(tramosSueldo[tramosSueldo.length - 1].sueldo)
    const horasSemanales = Number(contrato.horas_semanales)
    return {
        sueldoPorDias: sc.sueldoPorDias({ sistema, dias, tramos: tramosSueldo, resumen }),
        semanaCorrida,
        valorHoraContrato: Math.max(valorDia * 30 / turnos.horasMensuales, valorHoraOrdinaria(ingresoMinimoMensual, horasSemanales)),
        avisos
    }
}

// Huella de las marcas del libro de asistencia del mes. El sueldo diario y la semana corrida se calculan con esas marcas
// (no solo con el resumen): si cambian después del cálculo, la liquidación hay que recalcularla antes de emitirla.
async function huellaAsistencia(trabajadorId, periodo) {
    const { Asistencia } = require("../shared/associations.js")
    const { primerDia, ultimoDia } = rangoDelPeriodo(periodo)
    const marcas = await Asistencia.findAll({
        where: { trabajador_id: trabajadorId, fecha: { [Op.between]: [primerDia, ultimoDia] } },
        attributes: ["fecha", "tipo", "estado_aprobacion", "hora_entrada", "hora_salida", "recargo_hora_extra"],
        order: [["fecha", "ASC"], ["id", "ASC"]]
    })
    // El recargo entra a la huella solo si no es el 50 % por defecto: las huellas guardadas antes siguen coincidiendo.
    let texto = marcas.map((m) => [m.fecha, m.tipo, m.estado_aprobacion, m.hora_entrada ?? "", m.hora_salida ?? "",
        ...(Number(m.recargo_hora_extra) === 100 ? ["100"] : [])].join("|")).join(";")
    // Turnos de conducción (art. 25, paquete W): entran a la huella solo si hay, así las huellas guardadas antes siguen
    // coincidiendo.
    const { TurnoConduccion } = require("../shared/associations.js")
    const turnos = await TurnoConduccion.findAll({
        where: { trabajador_id: trabajadorId, fecha: { [Op.between]: [primerDia, ultimoDia] } },
        attributes: ["id", "fecha", "hora_inicio", "hora_fin", "estado_aprobacion", "pausas"],
        order: [["fecha", "ASC"], ["id", "ASC"]]
    })
    if (turnos.length > 0) {
        texto += "#" + turnos.map((t) => [t.id, t.fecha, t.hora_inicio, t.hora_fin, t.estado_aprobacion, JSON.stringify(t.pausas ?? [])].join("|")).join(";")
    }
    // Descansos compensatorios (paquete AC): cambian el saldo que se paga al término. Solo si hay.
    const { DescansoCompensatorio } = require("../shared/associations.js")
    const descansos = await DescansoCompensatorio.findAll({
        where: { trabajador_id: trabajadorId, fecha: { [Op.lte]: ultimoDia } },
        attributes: ["id", "fecha", "minutos", "estado_aprobacion"],
        order: [["id", "ASC"]]
    })
    if (descansos.length > 0) {
        texto += "~" + descansos.map((d) => [d.id, d.fecha, d.minutos, d.estado_aprobacion].join("|")).join(";")
    }
    return require("crypto").createHash("sha256").update(texto).digest("hex")
}

async function obtenerSaldoAnterior(periodo, trabajadorId) {
    const liquidacionAnterior = await Liquidacion.findOne({
        where: { trabajador_id: trabajadorId, vigente: true },
        include: [{
            model: PeriodoRemuneracion,
            attributes: ["anio", "mes"],
            required: true,
            where: {
                empresa_id: periodo.empresa_id,
                [Op.or]: [{ anio: { [Op.lt]: periodo.anio } }, { anio: periodo.anio, mes: { [Op.lt]: periodo.mes } }]
            }
        }],
        order: [[PeriodoRemuneracion, "anio", "DESC"], [PeriodoRemuneracion, "mes", "DESC"]]
    })

    return liquidacionAnterior === null ? 0 : Number(liquidacionAnterior.saldo_pago_exceso)
}

// ¿La liquidación se calculó con un saldo anterior distinto del que hay ahora? (por ejemplo, porque después se
// recalculó el mes anterior). Se calcula al momento, para no guardar una marca que se pueda desincronizar.
async function saldoDesactualizado(liquidacion, periodo) {
    const guardado = Number(liquidacion.detalle_calculo?.saldoAnterior ?? 0)
    const actual = await obtenerSaldoAnterior(periodo, liquidacion.trabajador_id)
    return { desactualizado: guardado !== actual, guardado, actual }
}

// ---------- Dos relaciones laborales en el mismo mes ----------

// Otras relaciones (Trabajador) de la misma persona en la misma empresa que se cruzan con el mes del periodo:
// la anterior más cercana (ingreso antes que esta) y si hay alguna posterior (ingreso después).
async function relacionesDelMes(periodo, trabajador) {
    const { primerDia, ultimoDia } = rangoDelPeriodo(periodo)
    const otras = await Trabajador.findAll({
        where: {
            persona_id: trabajador.persona_id,
            empresa_id: trabajador.empresa_id,
            id: { [Op.ne]: trabajador.id },
            estado: { [Op.ne]: "postulante" },
            fecha_ingreso: { [Op.lte]: ultimoDia },
            [Op.or]: [{ fecha_termino: null }, { fecha_termino: { [Op.gte]: primerDia } }]
        },
        order: [["fecha_ingreso", "DESC"], ["id", "DESC"]]
    })
    const esAnterior = (otra) => otra.fecha_ingreso < trabajador.fecha_ingreso || (otra.fecha_ingreso === trabajador.fecha_ingreso && otra.id < trabajador.id)
    return {
        anterior: otras.find(esAnterior) ?? null,
        hayPosterior: otras.some((otra) => !esAnterior(otra))
    }
}

// Lo que ya usó en el mes la relación anterior (acumulado, por si hubo más de dos): base de cotizaciones, base de
// cesantía, base tributable, impuesto retenido y gratificación. null si no hay relación anterior.
// Lanza 409 si la relación anterior todavía no tiene su liquidación.
async function datosRelacionAnterior(periodo, trabajador) {
    const { anterior } = await relacionesDelMes(periodo, trabajador)
    if (anterior === null) {
        return null
    }
    const liquidacion = await Liquidacion.findOne({ where: { periodo_id: periodo.id, trabajador_id: anterior.id, vigente: true } })
    if (liquidacion === null) {
        const [anio, mes, dia] = anterior.fecha_ingreso.split("-")
        throw new ConflictError(`La persona tiene otra relación laboral en este mes (ingreso ${dia}-${mes}-${anio}): calcule primero esa liquidación, porque los topes y el impuesto del mes se comparten`)
    }
    const d = liquidacion.detalle_calculo ?? {}
    const previa = d.relacionAnterior ?? {}
    const suma = (propio, campo) => Number(propio ?? 0) + Number(previa[campo] ?? 0)
    return {
        trabajadorId: anterior.id,
        liquidacionId: liquidacion.id,
        baseCotizaciones: suma(d.cotizaciones?.baseCotizaciones, "baseCotizaciones"),
        baseCesantia: suma(d.cesantia?.base, "baseCesantia"),
        baseTributable: suma(d.impuesto?.baseTributable, "baseTributable"),
        impuesto: suma(liquidacion.monto_impuesto_unico, "impuesto"),
        gratificacion: suma(liquidacion.monto_gratificacion, "gratificacion")
    }
}

const CAMPOS_RELACION = ["baseCotizaciones", "baseCesantia", "baseTributable", "impuesto", "gratificacion"]

// ¿La liquidación se calculó con otros datos de la relación anterior del mes (o sin ella, o con una que ya no está)?
async function relacionDesactualizada(liquidacion, periodo) {
    const trabajador = await Trabajador.findByPk(liquidacion.trabajador_id)
    const guardada = liquidacion.detalle_calculo?.relacionAnterior ?? null
    let actual
    try {
        actual = await datosRelacionAnterior(periodo, trabajador)
    } catch {
        return { desactualizada: true }
    }
    if (guardada === null && actual === null) {
        return { desactualizada: false }
    }
    if (guardada === null || actual === null) {
        return { desactualizada: true }
    }
    return { desactualizada: CAMPOS_RELACION.some((campo) => Number(guardada[campo]) !== Number(actual[campo])) }
}

const MENSAJE_RELACION = "La otra relación laboral de la persona en este mes cambió (o se calculó después): recalcule esta liquidación antes de emitirla"

function mensajeSaldoDesactualizado({ guardado, actual }) {
    const pesos = (monto) => `$${monto.toLocaleString("es-CL")}`
    return `Cambió el saldo de pago en exceso del mes anterior (${pesos(guardado)} → ${pesos(actual)}): recalcule la liquidación antes de emitirla`
}

async function rimaDeLicencia(licencia, empresaId) {
    const anio = Number(licencia.fecha_inicio.slice(0, 4))
    const mes = Number(licencia.fecha_inicio.slice(5, 7))

    const anteriores = await Liquidacion.findAll({
        where: { trabajador_id: licencia.trabajador_id, vigente: true },
        include: [{
            model: PeriodoRemuneracion,
            required: true,
            where: {
                empresa_id: empresaId,
                [Op.or]: [{ anio: { [Op.lt]: anio } }, { anio, mes: { [Op.lt]: mes } }]
            }
        }],
        order: [[PeriodoRemuneracion, "anio", "DESC"], [PeriodoRemuneracion, "mes", "DESC"]]
    })

    const conRenta = anteriores.find((l) => Number(l.detalle_calculo?.cotizaciones?.rentaImponible ?? 0) > 0)

    return conRenta ? Number(conRenta.detalle_calculo.cotizaciones.rentaImponible) : 0
}

async function licenciasConRima(trabajadorId, periodo) {
    const { primerDia, ultimoDia } = rangoDelPeriodo(periodo)

    const licencias = await LicenciaMedica.findAll({
        where: {
            trabajador_id: trabajadorId,
            fecha_inicio: { [Op.lte]: ultimoDia },
            fecha_termino: { [Op.gte]: primerDia }
        },
        order: [["fecha_inicio", "ASC"]]
    })

    const resultado = []
    for (const licencia of licencias) {
        resultado.push({
            id: licencia.id,
            fecha_inicio: licencia.fecha_inicio,
            fecha_termino: licencia.fecha_termino,
            tipo: licencia.tipo,
            folio: licencia.folio,
            pagador_rut: licencia.pagador_rut,
            pagador_dv: licencia.pagador_dv,
            rima: await rimaDeLicencia(licencia, periodo.empresa_id)
        })
    }

    return resultado
}

async function fechasDeAusencia(trabajadorId, periodo, resumen, licencias) {
    const { primerDia, ultimoDia } = rangoDelPeriodo(periodo)
    const inasistencias = await fechasDeMarcas(trabajadorId, "inasistencia", primerDia, ultimoDia)
    const permisos = await fechasDeMarcas(trabajadorId, "permiso_sin_goce", primerDia, ultimoDia)

    if (inasistencias.length !== resumen.dias_inasistencia || permisos.length !== resumen.dias_permiso_sin_goce) {
        throw new ConflictError("Hay un cambio de sueldo a mitad de mes: los días de inasistencia y de permiso sin goce del resumen deben estar registrados con fecha en la asistencia")
    }

    const diasLicencia = []
    for (const licencia of licencias) {
        let fecha = licencia.fecha_inicio > primerDia ? licencia.fecha_inicio : primerDia
        const hasta = licencia.fecha_termino < ultimoDia ? licencia.fecha_termino : ultimoDia

        while (fecha <= hasta) {
            diasLicencia.push(fecha)
            fecha = sumarDias(fecha, 1)
        }
    }

    return [...inasistencias, ...permisos, ...diasLicencia]
}

const CODIGOS_PARAMETROS = {
    valorUF: "UF",
    valorUTM: "UTM",
    topeImponibleUF: "TOPE_IMPONIBLE_UF",
    cotizacionAfp: "COTIZACION_OBLIGATORIA_AFP",
    tasaSalud: "TASA_SALUD_MINIMA",
    tasaCesantia: "TASA_CESANTIA_TRABAJADOR",
    topeCesantiaUF: "TOPE_CESANTIA_UF",
    ingresoMinimoMensual: "INGRESO_MINIMO_MENSUAL",
    mutualBasica: "MUTUAL_TASA_BASICA",
    sanna: "LEY_SANNA",
    cesantiaEmpleadorIndefinido: "CESANTIA_EMPLEADOR_INDEFINIDO",
    cesantiaEmpleadorPlazoFijo: "CESANTIA_EMPLEADOR_PLAZO_FIJO",
    sis: "TASA_SIS",
    expectativaVida: "TASA_EXPECTATIVA_VIDA",
    cuentaIndividual: "REFORMA_CUENTA_INDIVIDUAL",
    rentabilidadProtegida: "REFORMA_RENTABILIDAD_PROTEGIDA",
    cesantiaEmpleador11Anios: "CESANTIA_EMPLEADOR_11_ANIOS",
}

async function obtenerParametrosDelMes(fecha) {
    const parametros = {}

    for (const [nombre, codigo] of Object.entries(CODIGOS_PARAMETROS)) {
        const parametro = await obtenerParametroVigente(codigo, fecha)

        if (parametro === null) {
            throw new ConflictError(`No existe un parámetro ${codigo} vigente para la fecha del periodo`)
        }

        parametros[nombre] = Number(parametro.valor)
    }

    return parametros
}

// Valor unitario por carga de los tramos A, B y C vigente en la fecha. Un tramo sin parámetro queda sin monto
// (el cálculo solo falla si la persona tiene cargas en ese tramo).
async function montosAsignacionFamiliar(fecha) {
    const { CODIGOS_MONTOS } = require("./montos_asignacion_familiar.js")
    const montos = {}
    for (const [tramo, codigo] of Object.entries(CODIGOS_MONTOS)) {
        const parametro = await obtenerParametroVigente(codigo, fecha)
        if (parametro !== null) {
            montos[tramo] = Number(parametro.valor)
        }
    }
    return montos
}

async function obtenerTramos(fecha) {
    const tramos = await TramoImpuesto.findAll({
        where: {
            vigencia_desde: { [Op.lte]: fecha },
            [Op.or]: [{ vigencia_hasta: null }, { vigencia_hasta: { [Op.gte]: fecha } }]
        },
        order: [["desde_utm", "ASC"]]
    })

    return tramos.map((t) => ({
        desdeUTM: Number(t.desde_utm),
        hastaUTM: t.hasta_utm === null ? null : Number(t.hasta_utm),
        tasa: Number(t.tasa),
        rebajaUTM: Number(t.rebaja_utm)
    }))
}

function filasLineas(lineasOrdenadas, liquidacionId) {
    return lineasOrdenadas.map((linea, indice) => ({
        liquidacion_id: liquidacionId,
        concepto_id: linea.concepto.id,
        codigo: linea.concepto.codigo,
        nombre: linea.concepto.nombre,
        tipo: linea.concepto.tipo,
        imponible: linea.concepto.imponible,
        tributable: linea.concepto.tributable,
        base_gratificacion: linea.concepto.base_gratificacion,
        cantidad: linea.cantidad,
        monto: linea.monto,
        orden: indice + 1
    }))
}

function advertenciasDe(pendientes, avisos = []) {
    return [
        ...(pendientes > 0 ? [`Hay ${pendientes} variable(s) pendiente(s) de aprobación que no se consideraron en el cálculo`] : []),
        ...avisos
    ]
}

async function obtenerTrabajadorDelPeriodo(periodo, trabajadorId) {
    const trabajador = await Trabajador.findByPk(trabajadorId, {
        include: [{ model: Persona, include: [{ model: Afp }] }]
    })

    if (trabajador === null || trabajador.empresa_id !== periodo.empresa_id) {
        throw new NotFoundError("Trabajador no encontrado")
    }

    // Solo se liquida un mes en que la relación laboral existe (no antes del ingreso ni después del término).
    const { primerDia, ultimoDia } = rangoDelPeriodo(periodo)
    if (trabajador.fecha_ingreso > ultimoDia || (trabajador.fecha_termino !== null && trabajador.fecha_termino < primerDia)) {
        throw new ConflictError("El trabajador no tiene relación laboral en este periodo (ingresa después o terminó antes)")
    }

    return trabajador
}

// Valor hora de las horas extra y atrasos con sueldo mensual (ver valor_hora.js y «Valor hora: día y mes de origen» en el
// SPEC). Devuelve las variables con su valorHora (cuando corresponde), el valor hora de los atrasos y lo que se guarda
// en el detalle para el informe de horas extra y atrasos.
// Paquete AG: tope imponible de los imponentes del IPS (ex INP), en UF.
async function topeImponibleIps(fecha) {
    const parametro = await obtenerParametroVigente("TOPE_IMPONIBLE_IPS_UF", fecha)
    if (parametro === null) {
        throw new ConflictError("No existe un parámetro TOPE_IMPONIBLE_IPS_UF vigente para la fecha del periodo")
    }
    return Number(parametro.valor)
}

async function valoresHoraDelMes({ periodo, trabajador, contratoVigente, anexos, contrato, tramosSueldo, aprobadas }) {
    const vh = require("./valor_hora.js")
    const { sueldoMensualDe } = require("./contrato_del_mes.js")
    const horas = Number(contrato.horas_semanales)
    const porTramo = vh.valoresHoraPorTramo(tramosSueldo, horas)
    const delMes = porTramo[porTramo.length - 1].valorHora

    // Anexo de sueldo en el mes: cada día del libro con su sueldo.
    let delLibro = { 50: null, 100: null, atraso: null }
    if (tramosSueldo.length > 1) {
        const { libroDelTrabajador } = require("../asistencia/libro_asistencia.service.js")
        const libro = await libroDelTrabajador(trabajador, periodo.anio, periodo.mes)
        delLibro = vh.valoresHoraDelLibro(libro.dias, porTramo)
    }

    const mesDelPeriodo = `${periodo.anio}-${String(periodo.mes).padStart(2, "0")}`
    const horasExtra = []
    const variables = aprobadas.map((variable) => {
        const recargo = variable.concepto.recargo_hora_extra
        if (recargo === null || recargo === undefined) {
            return variable
        }
        const origen = variable.mes_origen ? String(variable.mes_origen).slice(0, 7) : null
        let valorHora = null
        if (origen && origen !== mesDelPeriodo) {
            // Horas pendientes de un mes cerrado: sueldo y jornada vigentes al cierre del mes de origen.
            const [anio, mes] = origen.split("-").map(Number)
            const enOrigen = contratoDelMes({ contrato: contratoVigente.toJSON(), anexos: anexos.map((a) => a.toJSON()), anio, mes })
            if (enOrigen.contrato !== null) {
                const sueldo = enOrigen.tramosSueldo[enOrigen.tramosSueldo.length - 1].sueldo
                valorHora = vh.valorHoraOrdinaria(sueldoMensualDe(enOrigen.contrato.sistema_remuneracion, sueldo), Number(enOrigen.contrato.horas_semanales))
            }
        } else if (delLibro[Number(recargo)] !== null) {
            valorHora = delLibro[Number(recargo)]
        }
        horasExtra.push({
            codigo: variable.concepto.codigo,
            recargo: Number(recargo),
            cantidad: Number(variable.cantidad ?? 0),
            mesOrigen: origen && origen !== mesDelPeriodo ? origen : null,
            valorHora: Math.round((valorHora ?? delMes) * 100) / 100
        })
        return valorHora === null ? variable : { ...variable, valorHora }
    })

    return {
        variables,
        valorHoraAtraso: delLibro.atraso ?? undefined,
        detalle: {
            porTramo: porTramo.map((t) => ({ desdeDia: t.desdeDia, valorHora: Math.round(t.valorHora * 100) / 100 })),
            horasExtra,
            atraso: Math.round((delLibro.atraso ?? delMes) * 100) / 100
        }
    }
}

async function prepararCalculo(periodo, trabajador) {
    // El de la relación: en el mes del término el contrato ya está terminado y se sigue liquidando con él.
    const contratoVigente = await contratoDeLaRelacion(ContratoTrabajo, trabajador.id)

    if (contratoVigente === null) {
        throw new ConflictError("No existe un contrato para este trabajador")
    }

    const anexos = await ContratoAnexo.findAll({ where: { contrato_id: contratoVigente.id } })
    const { contrato, tramosSueldo } = contratoDelMes({
        contrato: contratoVigente.toJSON(),
        anexos: anexos.map((anexo) => anexo.toJSON()),
        anio: periodo.anio,
        mes: periodo.mes
    })

    if (contrato === null) {
        throw new ConflictError("No existe un contrato vigente para este trabajador")
    }
    // Sistema semanal: el sueldo se mensualiza (× 30 / 7) y se liquida como un mensual.
    const { sueldoMensualDe } = require("./contrato_del_mes.js")
    if (contrato.sistema_remuneracion === "semanal") {
        for (const tramo of tramosSueldo) {
            tramo.sueldo = sueldoMensualDe("semanal", tramo.sueldo)
        }
    }

    const persona = trabajador.Persona

    // La previsión (AFP y salud) que regía en el mes del periodo, no la de hoy.
    const { previsionEnMes } = require("../trabajadores/prevision_persona.service.js")
    const prevision = await previsionEnMes(persona, periodo.anio, periodo.mes)

    // El técnico extranjero (Ley 18.156) no cotiza en la AFP: puede no tener una asignada.
    const situacionesPersona = await SituacionPrevisional.findAll({ where: { persona_id: persona.id } })
    const situacionInicioMes = situacionDelMes(situacionesPersona.map((s) => s.toJSON()), `${periodo.anio}-${String(periodo.mes).padStart(2, "0")}-01`)
    const tecnicoExtranjero = situacionInicioMes.tecnico_extranjero === true
    // Paquete AG: imponente del antiguo sistema (IPS, ex INP): cotiza en su ex-caja, no en una AFP.
    const imponenteIps = prevision.regimen === "IPS"
    let tasaExCaja = null
    if (imponenteIps) {
        if (!prevision.exCaja) {
            throw new ConflictError("El trabajador es imponente del IPS pero no tiene ex-caja y régimen para este mes")
        }
        const { tasaVigente } = require("./ex_caja.service.js")
        tasaExCaja = await tasaVigente(prevision.exCaja.id, `${periodo.anio}-${String(periodo.mes).padStart(2, "0")}-01`)
        if (tasaExCaja === null) {
            throw new ConflictError(`La ex-caja ${prevision.exCaja.caja} régimen ${prevision.exCaja.regimen} no tiene tasa vigente para este mes: soporte debe registrarla en Parámetros → Ex-cajas del IPS`)
        }
    }
    if (!prevision.afp && !tecnicoExtranjero && !imponenteIps) {
        throw new ConflictError("El trabajador no tiene una AFP asignada para este mes")
    }
    if (prevision.afp && prevision.afp.comision === null && !tecnicoExtranjero && !imponenteIps) {
        throw new ConflictError("La AFP del trabajador no tiene comisión registrada")
    }
    if (!prevision.sistema_salud) {
        throw new ConflictError("El trabajador no tiene un sistema de salud asignado para este mes")
    }
    if (prevision.sistema_salud === "Isapre" && prevision.plan_isapre_uf === null) {
        throw new ConflictError("El trabajador no tiene un valor de plan de isapre para este mes")
    }

    // Tramo y cargas familiares del mes (ver «Cargas familiares y asignación familiar» en el SPEC).
    const { asignacionEnMes } = require("../trabajadores/carga_familiar.service.js")
    const { calcularAsignacion } = require("./asignacion_familiar.js")
    const delMes = await asignacionEnMes(persona.id, periodo.anio, periodo.mes)

    // Dos relaciones en el mismo mes: la anterior debe estar calculada (topes e impuesto compartidos) y la asignación
    // familiar se paga una sola vez, en la última relación.
    const relacionAnterior = await datosRelacionAnterior(periodo, trabajador)
    const { hayPosterior } = await relacionesDelMes(periodo, trabajador)
    if (hayPosterior) {
        delMes.cargas = []
    }
    let asignacionFamiliar
    try {
        asignacionFamiliar = calcularAsignacion({
            tramo: delMes.tramo,
            cargas: delMes.cargas,
            montos: await montosAsignacionFamiliar(`${periodo.anio}-${String(periodo.mes).padStart(2, "0")}-01`)
        })
    } catch (error) {
        if (error.codigo === "sin_tramo") {
            // Mensaje con lo que hay que hacer: el tramo se registra en la ficha de la persona.
            const mes = `${String(periodo.mes).padStart(2, "0")}-${periodo.anio}`
            const nombre = [persona.nombres, persona.apellido_paterno].filter(Boolean).join(" ")
            throw new ConflictError(`Falta el tramo de asignación familiar de ${nombre}: tiene cargas vigentes en ${mes}. ` +
                `Regístrelo en Personas → ficha de ${nombre} → Cargas familiares → «Tramo de asignación familiar», ` +
                `desde ${mes} o el mes que indique el documento de la CCAF o del IPS, y vuelva a calcular`)
        }
        throw new ConflictError(error.message)
    }

    // APV individual, APV colectivo y depósito convenido vigentes en el mes (ficha de la persona).
    const { ahorrosEnMes } = require("../trabajadores/ahorro_voluntario.service.js")
    // Con dos relaciones en el mes, el APV y el depósito convenido se descuentan una sola vez, en la última relación.
    const ahorrosDelMes = hayPosterior ? [] : await ahorrosEnMes(persona.id, periodo.anio, periodo.mes)
    // Art. 71: vacaciones aprobadas en el mes → promedio de lo variable de los últimos 3 meses liquidados.
    const remuneracionVacaciones = await remuneracionVariableDelMes(periodo, trabajador)
    const depositoConvenidoAcumulado = ahorrosDelMes.some((a) => a.tipo === "deposito_convenido")
        ? await depositoConvenidoDelAnio(periodo, trabajador)
        : 0

    const resumen = await obtenerResumenAprobado(periodo.id, trabajador.id)
    // Variables permanentes y cuotas de préstamos del mes, al día antes de calcular.
    const { materializarPeriodo } = require("./variable_recurrente.service.js")
    await materializarPeriodo(periodo, { trabajadorId: trabajador.id })
    const { aprobadas, pendientes } = await obtenerVariablesDelMes(periodo.id, trabajador.id)
    // Horas extra de un solo origen: las del mes vienen del libro; una variable manual solo trae horas de un mes cerrado.
    const { problemasOrigenHorasExtra } = require("./horas_extra.js")
    const problemasHoras = problemasOrigenHorasExtra(aprobadas, periodo)
    if (problemasHoras.length > 0) {
        throw new ConflictError(problemasHoras.join(". "))
    }
    const conceptos = await obtenerConceptosSistema()
    const saldoPendiente = await obtenerSaldoAnterior(periodo, trabajador.id)

    const { diasNoContratado, diasPagados } = calcularDiasPago({
        anio: periodo.anio,
        mes: periodo.mes,
        fechaIngreso: trabajador.fecha_ingreso,
        fechaTermino: trabajador.fecha_termino,
        resumen
    })

    // Variable permanente proporcional (por ejemplo, colación): su monto del mes completo se ajusta a los días pagados.
    const { montoProporcional } = require("./recurrentes.js")
    for (const variable of aprobadas) {
        if (variable.proporcional && variable.monto !== null) {
            variable.monto = montoProporcional(variable.monto, diasPagados)
        }
    }

    const licenciasDelMes = await licenciasConRima(trabajador.id, periodo)

    const fechasAusencia = tramosSueldo.length > 1
        ? await fechasDeAusencia(trabajador.id, periodo, resumen, licenciasDelMes)
        : []

    const tramosConDias = diasPorTramo({
        tramos: tramosSueldo,
        anio: periodo.anio,
        mes: periodo.mes,
        diasPagados,
        fechaIngreso: trabajador.fecha_ingreso,
        fechaTermino: trabajador.fecha_termino,
        fechasAusencia
    })

    const primerDia = `${periodo.anio}-${String(periodo.mes).padStart(2, "0")}-01`
    const situaciones = await SituacionPrevisional.findAll({ where: { persona_id: persona.id } })
    const situacion = situacionDelMes(situaciones.map((s) => s.toJSON()), primerDia)
    const tipoCotizanteMes = tipoCotizante(situacion, edadAl(persona.fecha_nacimiento, primerDia))
    // Paquete AG: el imponente IPS no cotiza en AFP ni tiene SIS ni los aportes del empleador de la reforma; su cotización
    // va a la ex-caja (pensionado: solo el desahucio, si lo cotiza).
    const reglas = imponenteIps ? { ...reglasCotizante(tipoCotizanteMes), afp: false, seguroSocial: false } : reglasCotizante(tipoCotizanteMes)
    const siSeguroSocial = (tasa) => reglas.seguroSocial ? tasa : 0
    const parametros = await obtenerParametrosDelMes(primerDia)
    const tramos = await obtenerTramos(primerDia)
    const empresa = await Empresa.findByPk(periodo.empresa_id)
    const tasasAportes = {
        cesantia: reglas.cesantia ? tasaCesantiaEmpleador(contrato, trabajador, parametros, primerDia) : 0,
        sis: siSeguroSocial(parametros.sis),
        expectativaVida: siSeguroSocial(parametros.expectativaVida),
        cuentaIndividual: siSeguroSocial(parametros.cuentaIndividual),
        rentabilidadProtegida: siSeguroSocial(parametros.rentabilidadProtegida),
        mutual: parametros.mutualBasica + Number(empresa.tasa_adicional_mutual),
        sanna: parametros.sanna
    }
    const porDias = await sueldoYSemanaCorrida({ periodo, trabajador, contrato, tramosSueldo, resumen, variables: aprobadas, ingresoMinimoMensual: parametros.ingresoMinimoMensual })
    // Sueldo mensual: horas extra y atrasos con el sueldo del día (anexo en el mes) o del mes de origen (horas pendientes).
    // Contrato diario o por hora: su propio valor hora (valorHoraContrato), sin cambios.
    const valoresHora = porDias.valorHoraContrato === undefined
        ? await valoresHoraDelMes({ periodo, trabajador, contratoVigente, anexos, contrato, tramosSueldo, aprobadas })
        : { variables: aprobadas, valorHoraAtraso: undefined, detalle: null }
    const datos = {
        sueldoBase: sueldoMensualDe(contrato.sistema_remuneracion, contrato.sueldo_base),
        horasSemanales: Number(contrato.horas_semanales),
        diasPagados,
        tramosSueldo: tramosConDias,
        variables: valoresHora.variables,
        minutosAtraso: resumen.minutos_atraso,
        valorHoraAtraso: valoresHora.valorHoraAtraso,
        ingresoMinimoMensual: parametros.ingresoMinimoMensual,
        asignacionFamiliar: {
            monto: asignacionFamiliar.monto,
            cargas: asignacionFamiliar.simples + asignacionFamiliar.maternales + asignacionFamiliar.invalidez
        },
        tasaAfp: reglas.afp ? parametros.cotizacionAfp + Number(prevision.afp.comision) : 0,
        tasaSalud: parametros.tasaSalud,
        planSaludUF: prevision.sistema_salud === "Isapre" ? Number(prevision.plan_isapre_uf) : 0,
        topeImponibleUF: imponenteIps ? await topeImponibleIps(primerDia) : parametros.topeImponibleUF,
        tasaIps: imponenteIps && !situacion.pensionado ? Number(tasaExCaja.tasa_prevision) : 0,
        tasaDesahucio: imponenteIps && prevision.cotizaDesahucio && prevision.exCaja.codigo_desahucio ? Number(tasaExCaja.tasa_desahucio) : 0,
        valorUF: parametros.valorUF,
        valorUTM: parametros.valorUTM,
        tasaCesantia: reglas.cesantia && trabajadorCotizaCesantia(contrato, trabajador, primerDia) ? parametros.tasaCesantia : 0,
        topeCesantiaUF: parametros.topeCesantiaUF,
        tramos,
        saldoPendiente,
        relacionAnterior,
        ahorros: ahorrosDelMes,
        depositoConvenidoAcumulado,
        remuneracionVacaciones,
        sueldoPorDias: porDias.sueldoPorDias,
        semanaCorrida: porDias.semanaCorrida,
        valorHoraContrato: porDias.valorHoraContrato,
        conceptos
    }

    // Paquete AC: al término de la relación, el saldo de tiempo compensatorio sin usar se paga al valor hora de esta
    // liquidación (el mismo que usan las horas extra del mes, sin recargo).
    const { variableSaldoAlTermino } = require("../asistencia/descanso_compensatorio.service.js")
    const saldoCompensatorio = await variableSaldoAlTermino(trabajador, periodo, datos.valorHoraContrato ?? valorHoraOrdinaria(datos.sueldoBase, datos.horasSemanales))
    if (saldoCompensatorio.variable !== null) {
        datos.variables = [...datos.variables, saldoCompensatorio.variable]
    }
    // Paquete AE: N° 7 del art. 38 (comercio y servicios que atienden al público): las horas ordinarias trabajadas en
    // domingo llevan el recargo pactado (a lo menos 30 %, inc. 2°) sobre el valor hora; la hora extra de domingo se
    // calcula sobre la hora ordinaria con ese recargo (el concepto viene al 95 % = 1,3 × 1,5; con otro % se ajusta).
    const { reglasDomingo } = require("../asistencia/domingos_art38.js")
    const reglasDom = reglasDomingo(contrato)
    let recargoDomingo = null
    if (reglasDom.n7) {
        const valorHoraBase = datos.valorHoraContrato ?? valorHoraOrdinaria(datos.sueldoBase, datos.horasSemanales)
        const { libroDelTrabajador } = require("../asistencia/libro_asistencia.service.js")
        const libroDom = await libroDelTrabajador(trabajador, periodo.anio, periodo.mes)
        const minutos = Number(libroDom.totales.minutos_domingo_ordinarios ?? 0)
        if (minutos > 0) {
            const concepto = await ConceptoRemuneracion.findOne({ where: { empresa_id: null, codigo: "RECARGO_DOMINGO" } })
            if (concepto === null) {
                throw new ConflictError("Falta el concepto común RECARGO_DOMINGO")
            }
            const monto = Math.round(minutos / 60 * valorHoraBase * reglasDom.recargo / 100)
            datos.variables = [...datos.variables, { concepto, cantidad: null, monto, fuente: "asistencia", mes_origen: null }]
            recargoDomingo = { minutos, porcentaje: reglasDom.recargo, valorHora: Math.round(valorHoraBase * 100) / 100, monto }
        }
        if (reglasDom.recargo !== 30) {
            const factor = (1 + reglasDom.recargo / 100) / 1.3
            datos.variables = datos.variables.map((v) => v.concepto?.codigo === "HORAS_EXTRA_DOMINGO"
                ? { ...v, valorHora: (v.valorHora ?? valorHoraBase) * factor }
                : v)
        }
    }

    // Paquete AD: festivos trabajados sin día compensatorio al término, a un día de sueldo cada uno (sueldo del mes / 30;
    // en el contrato diario, el valor del día).
    const { variableFestivosAlTermino } = require("../asistencia/festivos_compensatorios.service.js")
    // (Los tramos del sistema semanal ya vienen mensualizados.)
    const ultimoSueldo = Number(tramosSueldo[tramosSueldo.length - 1].sueldo)
    const valorDia = contrato.sistema_remuneracion === "diario" ? ultimoSueldo : ultimoSueldo / 30
    const festivosTermino = await variableFestivosAlTermino(trabajador, periodo, valorDia)
    if (festivosTermino.variable !== null) {
        datos.variables = [...datos.variables, festivosTermino.variable]
    }
    // Paquete AJ: domingos del art. 38 bis no otorgados al término (Ord. DT 806/14), al mismo valor día, como remuneración.
    const { variable38bisAlTermino } = require("../asistencia/domingos_38bis.service.js")
    const domingos38bisTermino = await variable38bisAlTermino(trabajador, contrato, periodo, valorDia)
    if (domingos38bisTermino.variable !== null) {
        datos.variables = [...datos.variables, domingos38bisTermino.variable]
    }
    // Paquete BR: descansos del ciclo (sistema excepcional) ganados y no gozados al término (Ord. DT 2316/39), al mismo
    // valor día, como remuneración.
    const { variableDescansosCicloAlTermino } = require("../asistencia/descansos_ciclo.service.js")
    const descansosCicloTermino = await variableDescansosCicloAlTermino(trabajador, contrato, periodo, valorDia)
    if (descansosCicloTermino.variable !== null) {
        datos.variables = [...datos.variables, descansosCicloTermino.variable]
    }
    // Paquete AN: días adicionales del D.S. 48 pagados en dinero en este periodo (no imponible, LRE 2313).
    const { PagoDiasAdicionales } = require("../shared/associations.js")
    const pagoAdicionales = await PagoDiasAdicionales.findOne({ where: { trabajador_id: trabajador.id, periodo_id: periodo.id } })
    let detallePagoAdicionales = null
    if (pagoAdicionales !== null) {
        const concepto = await ConceptoRemuneracion.findOne({ where: { empresa_id: null, codigo: "PAGO_ADICIONALES_DS48" } })
        if (concepto === null) {
            throw new ConflictError("Falta el concepto común PAGO_ADICIONALES_DS48")
        }
        const monto = Math.round(Number(pagoAdicionales.dias) * valorDia)
        datos.variables = [...datos.variables, { concepto, cantidad: null, monto, fuente: "asistencia", mes_origen: null }]
        detallePagoAdicionales = { dias: Number(pagoAdicionales.dias), valorDia: Math.round(valorDia * 100) / 100, monto }
    }

    // Paquete BB: sueldo pactado (líquido o imponible): el concepto elegido completa lo fijo del mes hasta el pactado
    // proporcional; lo variable va encima (ver sueldo_pactado.js).
    const { pactadoDelPeriodo } = require("./sueldo_pactado.service.js")
    const pactado = await pactadoDelPeriodo(trabajador, periodo)
    let detallePactado = null
    const avisosPactado = []
    if (pactado !== null) {
        const { completarPactado } = require("./sueldo_pactado.js")
        let completado
        try {
            completado = completarPactado(datos, pactado, calcularLiquidacionPorLineas)
        } catch (error) {
            throw new ConflictError(error.message)
        }
        if (completado.monto > 0) {
            datos.variables = [...datos.variables, { concepto: pactado.concepto, cantidad: null, monto: completado.monto, fuente: "pactado", mes_origen: null }]
        }
        avisosPactado.push(...completado.avisos)
        detallePactado = { tipo: pactado.tipo, pactado: pactado.monto, objetivo: completado.objetivo, alcanzado: completado.alcanzado, concepto: pactado.concepto.codigo, completador: completado.monto, diasPagados }
    }

    // Paquete BV: anticipo registrado del mes (descuento ANTICIPO), después del pactado (no lo afecta).
    const { variableAnticipo } = require("./anticipo.service.js")
    const anticipoMes = await variableAnticipo(trabajador.id, periodo)
    const avisosAnticipo = []
    if (anticipoMes !== null) {
        if (datos.variables.some((v) => v.concepto?.codigo === "ANTICIPO")) {
            avisosAnticipo.push(`Hay un anticipo registrado en Anticipos ($${anticipoMes.anticipo.monto.toLocaleString("es-CL")}) y además un anticipo cargado como variable del mes: se descuentan ambos; revisa que no esté duplicado`)
        }
        datos.variables = [...datos.variables, anticipoMes.variable]
    }

    let resultado
    try {
        resultado = calcularLiquidacionPorLineas(datos)
    } catch (error) {
        throw new ConflictError(error.message)
    }


    const rimaMes = rimaDelMes(licenciasDelMes, periodo.anio, periodo.mes)
    const { basesConLicencia } = require("./aportes_empleador.js")
    const { baseSeguroSocial, baseCesantiaEmpleador } = basesConLicencia({
        baseCotizaciones: resultado.baseCotizaciones,
        baseCesantia: resultado.baseCesantia,
        rimaMes,
        topeImponible: resultado.topeImponible,
        topeCesantia: resultado.topeCesantia,
        usadoCesantia: Number(relacionAnterior?.baseCesantia ?? 0)
    })
    const { aportes, totalAportes } = calcularAportesEmpleador({
        baseCotizaciones: resultado.baseCotizaciones,
        baseCesantia: resultado.baseCesantia,
        baseSeguroSocial,
        baseCesantiaEmpleador,
        tasas: tasasAportes,
        fijos: resultado.ahorros.apvc?.empleador > 0 ? [{ concepto: conceptos.APORTE_APVC, monto: resultado.ahorros.apvc.empleador }] : [],
        conceptos
    })

    // Caja de compensación de la empresa al calcular: Previred reparte el 7 % de Fonasa entre la caja y Fonasa
    // (activos 4,2 %; pensionados 1 %).
    let saludCcaf = 0
    let tasaSaludCcaf = null
    if (empresa.ccaf) {
        // Paquete AG: imponente IPS activo: del 7 % de salud, 3,1 % a la caja y 3,9 % a Fonasa.
        const codigoTasa = imponenteIps && !situacion.pensionado ? "TASA_SALUD_CCAF_IPS" : codigoTasaSaludCcaf(situacion.pensionado)
        const tasaCcaf = await obtenerParametroVigente(codigoTasa, primerDia)
        if (tasaCcaf === null) {
            throw new ConflictError(`No existe un parámetro ${codigoTasa} vigente para la fecha del periodo`)
        }
        tasaSaludCcaf = Number(tasaCcaf.valor)
        saludCcaf = saludParaCcaf({
            caja: empresa.ccaf,
            sistemaSalud: prevision.sistema_salud,
            baseCotizaciones: resultado.baseCotizaciones,
            saludLegal: resultado.descuentoSaludLegal,
            tasa: Number(tasaCcaf.valor)
        })
    }
    // Libro de asistencia contra lo aprobado: si se cambió una marca después de aprobar, se avisa (no se bloquea: una
    // propuesta del libro se puede editar a propósito antes de aprobarla). Ver avisosLibroDesincronizado.
    const avisosLibro = await (async () => {
        const { libroDelTrabajador } = require("../asistencia/libro_asistencia.service.js")
        const { avisosLibroDesincronizado, horasPorRecargo } = require("./horas_extra.js")
        const libro = await libroDelTrabajador(trabajador, periodo.anio, periodo.mes)
        if (libro.contrato === null) {
            return []
        }
        // Art. 25 (paquete W): las horas extra y el tiempo de espera se comparan con los turnos de conducción.
        if (libro.dias.some((d) => d.esperado.tipo === "turnos")) {
            const { datosParaRemuneraciones } = require("../asistencia/turno_conduccion.service.js")
            const turnos = await datosParaRemuneraciones(trabajador, periodo.anio, periodo.mes)
            const avisos = avisosLibroDesincronizado({ horasLibro: { 50: turnos.horasSobreTope, 100: 0 }, aprobadas, resumen, totales: libro.totales })
                .map((aviso) => aviso.replace("el libro de asistencia tiene", "los turnos de conducción tienen"))
            // Paquete AU: con las fechas, para ubicarlos (en Turnos de conducción, «Solo por revisar»).
            const porRevisar = turnos.porRevisar ?? []
            if (porRevisar.length > 0) {
                const { textoTurnosPorRevisar } = require("../asistencia/calculo_turnos.js")
                avisos.push(`Hay ${porRevisar.length} turno(s) de conducción sin aprobar o con errores en el mes: ${textoTurnosPorRevisar(porRevisar)}. No se consideran: corrígelos o apruébalos en Turnos de conducción, genera el resumen de nuevo y vuelve a calcular`)
            }
            const espera = aprobadas.filter((v) => v.fuente === "turnos" && v.concepto.codigo === "TIEMPO_ESPERA").reduce((suma, v) => suma + Number(v.monto ?? 0), 0)
            if (espera !== turnos.montoEsperas) {
                avisos.push(`Tiempo de espera: los turnos de conducción suman $${turnos.montoEsperas.toLocaleString("es-CL")} y lo aprobado es $${espera.toLocaleString("es-CL")}. En Resumen de asistencia, «Generar desde la asistencia» reemplaza la propuesta; apruébala y vuelve a calcular`)
            }
            return avisos
        }
        // Paquete AB: las horas sobre el promedio del ciclo del 22 bis al término también vienen del libro.
        const { horasPromedioDelPeriodo } = require("../asistencia/promedio_ciclo.service.js")
        const promedio = await horasPromedioDelPeriodo(trabajador, periodo)
        const horasLibro = horasPorRecargo(libro.totales)
        // Paquete AD: y las horas de los festivos de turno que se pagan con recargo.
        const horasFestivo = Math.round(Number(libro.totales.minutos_festivo_pago ?? 0) / 60 * 100) / 100
        horasLibro[50] = Math.round((horasLibro[50] + horasFestivo + promedio.propuestas.reduce((suma, p) => suma + p.horas, 0)) * 100) / 100
        // Paquete AE: en el N° 7 del art. 38, las horas extra al 50 % de domingo van aparte, al 95 %.
        if (libro.domingos?.n7 && Number(libro.totales.minutos_extra_domingo_50 ?? 0) > 0) {
            const horasDomingo = Math.round(Number(libro.totales.minutos_extra_domingo_50) / 60 * 100) / 100
            horasLibro[50] = Math.round((horasLibro[50] - horasDomingo) * 100) / 100
            horasLibro[95] = horasDomingo
        }
        return [...avisosLibroDesincronizado({ horasLibro, aprobadas, resumen, totales: libro.totales }), ...promedio.avisos]
    })()
    const avisos = [...avisosPactado, ...porDias.avisos, ...avisosLibro, ...saldoCompensatorio.avisos, ...festivosTermino.avisos, ...domingos38bisTermino.avisos, ...descansosCicloTermino.avisos, ...avisosAnticipo, ...(resultado.nuevoSaldoPendiente > 0
        ? [`Los descuentos superan los haberes: queda un saldo de $${resultado.nuevoSaldoPendiente.toLocaleString("es-CL")} que se descontará el mes siguiente. Revise los descuentos voluntarios (CCAF, APV, anticipos)`]
        : [])]
    // Art. 58: descuentos voluntarios sobre el 15 % de los haberes imponibles. Solo se avisa.
    const art58 = revisarArt58(resultado.lineas, resultado.rentaImponible)
    if (art58.exceso > 0) {
        avisos.push(`Los descuentos voluntarios ($${art58.voluntarios.toLocaleString("es-CL")}) superan el 15 % de la remuneración imponible ($${art58.tope.toLocaleString("es-CL")}) que permite el art. 58 del Código del Trabajo, por $${art58.exceso.toLocaleString("es-CL")}. Se descuentan igual: revise los descuentos pactados`)
    }
    const exceso = resultado.ahorros.depositoConvenido?.exceso ?? 0
    if (exceso > 0) {
        avisos.push(`El depósito convenido del año supera las 900 UF: $${exceso.toLocaleString("es-CL")} de este mes pasan a ser renta tributable y pagan impuesto único (art. 20 del D.L. 3.500)`)
    }

    // Saldo de pago en exceso que quedó sin recuperar en el finiquito de una relación anterior: no se descuenta solo
    // (es otra relación laboral; requiere la autorización firmada del trabajador), pero se avisa.
    const { saldosDePersona } = require("./saldo_relaciones.service.js")
    const { saldoPendiente: pendienteDe } = require("./saldo_relaciones.js")
    const saldos = await saldosDePersona(persona.id, trabajador.empresa_id)
    const deOtrasRelaciones = saldos.finiquitos.filter((f) => f.trabajador_id !== trabajador.id)
    const pendienteAnterior = pendienteDe(deOtrasRelaciones, saldos.descontado)
    if (pendienteAnterior > 0) {
        avisos.push(`La persona tiene un saldo de pago en exceso de $${pendienteAnterior.toLocaleString("es-CL")} de una relación anterior que el finiquito no alcanzó a descontar. No se descuenta solo: con la autorización firmada del trabajador, ingréselo como variable «Descuento por pago en exceso»; si no se cobrará, márquelo en la ficha de la persona`)
    }

    // Si el trabajador ya tiene finiquito (no pagado) y este cálculo cambia el saldo que el finiquito descontó, se avisa.
    const finiquito = await Finiquito.findOne({ where: { trabajador_id: trabajador.id } })
    if (finiquito !== null && finiquito.estado !== "pagado" && trabajador.fecha_termino?.slice(0, 7) === primerDia.slice(0, 7)) {
        const saldoFiniquito = Number(finiquito.detalle_calculo?.saldoPagoExceso?.saldo ?? 0)
        if (saldoFiniquito !== resultado.nuevoSaldoPendiente) {
            const pesos = (monto) => `$${monto.toLocaleString("es-CL")}`
            avisos.push(`El finiquito se calculó con un saldo de pago en exceso de ${pesos(saldoFiniquito)} y ahora es ${pesos(resultado.nuevoSaldoPendiente)}: recalcule el finiquito (Finiquitos → Recalcular)`)
        }
    }
    const montoDe = (codigo) => resultado.lineas
        .filter((l) => l.concepto.codigo === codigo)
        .reduce((suma, l) => suma + l.monto, 0)
    const lineasHoras = resultado.lineas.filter((l) => l.concepto.recargo_hora_extra !== null)
    const lineasOrdenadas = [
        ...resultado.lineas.filter((l) => l.concepto.tipo === "haber"),
        ...resultado.lineas.filter((l) => l.concepto.tipo === "descuento"),
        ...aportes
    ]
    const detalleCalculo = {
        diasPago: {
            diasPagados,
            diasNoContratado,
            inasistencia: resumen.dias_inasistencia,
            licenciaMedica: resumen.dias_licencia_medica,
            permisoSinGoce: resumen.dias_permiso_sin_goce,
            vacaciones: resumen.dias_vacaciones,
            minutosAtraso: resumen.minutos_atraso
        },
        sueldo: { tramos: tramosConDias },
        ...(saldoCompensatorio.detalle ? { saldoCompensatorio: saldoCompensatorio.detalle } : {}),
        ...(festivosTermino.detalle ? { festivosCompensatorios: festivosTermino.detalle } : {}),
        ...(domingos38bisTermino.detalle ? { domingos38bis: domingos38bisTermino.detalle } : {}),
        ...(descansosCicloTermino.detalle ? { descansosCiclo: descansosCicloTermino.detalle } : {}),
        ...(detallePagoAdicionales ? { pagoAdicionalesDs48: detallePagoAdicionales } : {}),
        ...(recargoDomingo ? { recargoDomingo } : {}),
        ...(detallePactado ? { sueldoPactado: detallePactado } : {}),
        // Fecha de pago según la regla de la empresa al calcular (null si no tiene). El PDF y la nómina la muestran.
        fechaPago: await fechaPagoDelPeriodo(empresa, periodo.anio, periodo.mes),
        cotizante: { tipo: tipoCotizanteMes, pensionado: situacion.pensionado, cotizaAfp: situacion.cotiza_afp, tipoPension: situacion.tipo_pension, tecnicoExtranjero: situacion.tecnico_extranjero === true },
        valorHoraOrdinaria: Math.round(resultado.valorHora * 100) / 100,
        // Valor hora por tramo de sueldo, por variable de horas extra y de los atrasos (informe de horas extra y atrasos).
        valoresHora: valoresHora.detalle,
        gratificacion: { base: resultado.baseGratificacion, tope: resultado.topeGratificacion },
        cotizaciones: { rentaImponible: resultado.rentaImponible, topeImponible: resultado.topeImponible, baseCotizaciones: resultado.baseCotizaciones },
        // Los identificadores permiten que el PDF, el LRE y Previred usen la previsión de este mes aunque la persona cambie después.
        afp: { id: prevision.afp?.id ?? null, codigo: prevision.afp?.codigo ?? null, tasa: datos.tasaAfp },
        // Paquete AG: imponente del IPS (ex INP): ex-caja, códigos (LRE 1142, Previred 62 y 67), tasas y montos.
        ...(imponenteIps ? {
            ips: {
                exCajaId: prevision.exCaja.id,
                caja: prevision.exCaja.caja,
                regimen: prevision.exCaja.regimen,
                codigoLre: prevision.exCaja.codigo_lre,
                codigoPrevired: prevision.exCaja.codigo_previred,
                codigoDesahucio: datos.tasaDesahucio > 0 ? prevision.exCaja.codigo_desahucio : null,
                tasaPrevision: datos.tasaIps,
                tasaDesahucio: datos.tasaDesahucio,
                base: resultado.baseCotizaciones,
                cotizacion: resultado.descuentoIps,
                desahucio: resultado.descuentoDesahucio
            }
        } : {}),
        salud: { sistema: prevision.sistema_salud, isapre_id: prevision.sistema_salud === "Isapre" ? prevision.isapre?.id ?? null : null, planUF: datos.planSaludUF, legal: resultado.descuentoSaludLegal, adicionalIsapre: resultado.descuentoAdicionalIsapre },
        // Tramo y número de cargas del mes: Previred y el LRE los informan aunque la persona cambie después.
        asignacionFamiliar,
        // APV y depósito convenido (institución, contrato, forma de pago, régimen y montos) y caja de la empresa.
        apv: resultado.ahorros,
        ccaf: { caja: empresa.ccaf ?? null, saludCcaf, tasa: tasaSaludCcaf },
        art58,
        vacacionesArt71: remuneracionVacaciones,
        sueldoPorDias: porDias.sueldoPorDias,
        semanaCorrida: porDias.semanaCorrida,
        // Variables aprobadas usadas: si después se elimina o desaprueba una, no se emite sin recalcular.
        variablesUsadas: aprobadas.map((v) => v.id).sort((a, b) => a - b),
        // Huella de las marcas del mes: si cambian después del cálculo, no se emite sin recalcular.
        huellaAsistencia: await huellaAsistencia(trabajador.id, periodo),
        cesantia: { tasa: datos.tasaCesantia, base: resultado.baseCesantia, baseEmpleador: baseCesantiaEmpleador, tope: resultado.topeCesantia },
        impuesto: { baseTributable: resultado.baseTributable, baseTributableMes: resultado.baseTributableMes, baseEnUTM: resultado.baseEnUTM, tasa: resultado.tramo.tasa, rebajaUTM: resultado.tramo.rebajaUTM },
        // Dos relaciones en el mismo mes: lo que ya había usado la anterior (para detectar si después cambia).
        relacionAnterior,
        saldoAnterior: saldoPendiente,
        variablesPendientes: pendientes,
        aportes: { tasas: tasasAportes, total: totalAportes, rimaMes, baseSeguroSocial },
        licencias: licenciasDelMes
    }
    const campos = {
        snapshot_contrato: {
            sueldo_base: contrato.sueldo_base,
            horas_semanales: contrato.horas_semanales,
            tipo_contrato: contrato.tipo_contrato,
            cargo_id: contrato.cargo_id,
            sistema_remuneracion: contrato.sistema_remuneracion,
            periodicidad_pago: contrato.periodicidad_pago
        },
        dias_trabajados: diasPagados,
        dias_periodo: DIAS_MES_COMERCIAL,
        sueldo_base_proporcional: montoDe("SUELDO_BASE"),
        horas_extra: lineasHoras.reduce((suma, l) => suma + l.cantidad, 0),
        valor_hora_extra: Math.round(resultado.valorHora * 1.5),
        monto_horas_extra: lineasHoras.reduce((suma, l) => suma + l.monto, 0),
        monto_gratificacion: montoDe("GRATIFICACION"),
        total_haberes: resultado.totalHaberes,
        descuento_afp: montoDe("AFP"),
        descuento_salud: montoDe("SALUD") + montoDe("SALUD_ADICIONAL_ISAPRE"),
        descuento_cesantia: montoDe("CESANTIA"),
        monto_impuesto_unico: montoDe("IMPUESTO_UNICO"),
        total_descuentos: resultado.totalDescuentos,
        liquido_a_pagar: resultado.liquidoAPagar,
        total_aportes_empleador: totalAportes,
        saldo_pago_exceso: resultado.nuevoSaldoPendiente,
        detalle_calculo: detalleCalculo,
        fecha_calculo: new Date().toISOString().slice(0, 10)
    }

    return { campos, lineasOrdenadas, pendientes, avisos }
}

async function crearLiquidacion(periodo_id, trabajador_id, empresasPermitidas, usuarioId) {
    const periodo = await obtenerPeriodoPorId(periodo_id, empresasPermitidas)

    await exigirRol(usuarioId, periodo.empresa_id, PERMISOS.CALCULAR_LIQUIDACION)

    if (periodo.estado !== "abierto") {
        throw new ConflictError("El periodo de remuneraciones se encuentra cerrado")
    }

    const trabajador = await obtenerTrabajadorDelPeriodo(periodo, trabajador_id)

    const vigente = await Liquidacion.findOne({
        where: { periodo_id: periodo.id, trabajador_id: trabajador.id, vigente: true }
    })

    if (vigente !== null && vigente.estado !== "calculada") {
        throw new ConflictError("La liquidación ya fue emitida; para modificarla use el recálculo")
    }

    const { campos, lineasOrdenadas, pendientes, avisos } = await prepararCalculo(periodo, trabajador)

    const liquidacion = await sequelize.transaction(async (transaction) => {
        if (vigente !== null) {
            await vigente.update(campos, { transaction })
            await LiquidacionLinea.destroy({ where: { liquidacion_id: vigente.id }, transaction })
            await LiquidacionLinea.bulkCreate(filasLineas(lineasOrdenadas, vigente.id), { transaction })
            return vigente
        }

        const nueva = await Liquidacion.create({
            periodo_id: periodo.id,
            trabajador_id: trabajador.id,
            ...campos,
            version: 1,
            vigente: true
        }, { transaction })

        await LiquidacionLinea.bulkCreate(filasLineas(lineasOrdenadas, nueva.id), { transaction })

        return nueva
    })

    return { liquidacion, advertencias: advertenciasDe(pendientes, avisos), reemplazada: vigente !== null }
}

async function recalcularLiquidacion(periodo_id, liquidacion_id, motivo, empresasPermitidas, usuarioId) {
    const periodo = await obtenerPeriodoPorId(periodo_id, empresasPermitidas)

    await exigirRol(usuarioId, periodo.empresa_id, PERMISOS.CALCULAR_LIQUIDACION)

    const anterior = await Liquidacion.findOne({
        where: { id: liquidacion_id, periodo_id: periodo.id }
    })

    if (anterior === null) {
        throw new NotFoundError("Liquidación no encontrada")
    }

    if (typeof motivo !== "string" || motivo.trim() === "") {
        throw new ValidationError("Debe indicar el motivo del recálculo")
    }

    if (periodo.estado !== "abierto") {
        throw new ConflictError("El periodo de remuneraciones se encuentra cerrado")
    }
    if (!anterior.vigente) {
        throw new ConflictError("Solo se puede recalcular la versión vigente de la liquidación")
    }
    if (anterior.estado === "calculada") {
        throw new ConflictError("La liquidación está en borrador; recalcúlela desde el cálculo normal")
    }

    const trabajador = await obtenerTrabajadorDelPeriodo(periodo, anterior.trabajador_id)

    const { campos, lineasOrdenadas, pendientes, avisos } = await prepararCalculo(periodo, trabajador)

    const liquidacion = await sequelize.transaction(async (transaction) => {
        await anterior.update({ vigente: false }, { transaction })

        const nueva = await Liquidacion.create({
            periodo_id: periodo.id,
            trabajador_id: trabajador.id,
            ...campos,
            version: anterior.version + 1,
            vigente: true,
            reemplaza_a_id: anterior.id,
            motivo_version: motivo.trim()
        }, { transaction })

        await LiquidacionLinea.bulkCreate(filasLineas(lineasOrdenadas, nueva.id), { transaction })

        return nueva
    })

    return { liquidacion, advertencias: advertenciasDe(pendientes, avisos) }
}

async function validarEmision(periodo, liquidacion) {
    if (periodo.estado !== "abierto") {
        throw new ConflictError("El periodo de remuneraciones se encuentra cerrado")
    }
    if (!liquidacion.vigente) {
        throw new ConflictError("Solo se puede emitir la versión vigente de la liquidación")
    }
    if (liquidacion.estado !== "calculada") {
        throw new ConflictError("La liquidación ya fue emitida")
    }

    // Si una variable permanente o un préstamo cambió después del cálculo, sus variables del mes cambian aquí y las
    // revisiones de abajo piden recalcular.
    const { materializarPeriodo } = require("./variable_recurrente.service.js")
    await materializarPeriodo(periodo, { trabajadorId: liquidacion.trabajador_id })

    const filtro = { periodo_id: periodo.id, trabajador_id: liquidacion.trabajador_id }

    const pendientes = await VariablePeriodo.count({ where: { ...filtro, estado: "pendiente" } })

    if (pendientes > 0) {
        throw new ConflictError(`El trabajador tiene ${pendientes} variable(s) pendiente(s) de aprobación`)
    }

    const despues = { updatedAt: { [Op.gt]: liquidacion.updatedAt } }
    const cambiosVariables = await VariablePeriodo.count({ where: { ...filtro, ...despues } })
    const cambiosResumen = await ResumenAsistencia.count({ where: { ...filtro, ...despues } })

    if (cambiosVariables + cambiosResumen > 0) {
        throw new ConflictError("Hubo cambios en las variables o en la asistencia después del cálculo; recalcule antes de emitir")
    }
    // Una variable eliminada o desaprobada después del cálculo no deja rastro en updatedAt: se comparan las usadas.
    const usadas = liquidacion.detalle_calculo?.variablesUsadas
    if (Array.isArray(usadas)) {
        const actuales = (await VariablePeriodo.findAll({ where: { ...filtro, estado: "aprobada" }, attributes: ["id"] })).map((v) => v.id).sort((a, b) => a - b)
        if (actuales.join(",") !== usadas.join(",")) {
            throw new ConflictError("Se eliminaron, desaprobaron o agregaron variables aprobadas después del cálculo; recalcule antes de emitir")
        }
    }
    const huella = liquidacion.detalle_calculo?.huellaAsistencia
    if (huella && huella !== await huellaAsistencia(liquidacion.trabajador_id, periodo)) {
        throw new ConflictError("Cambiaron las marcas del libro de asistencia (o los turnos de conducción) del mes después del cálculo. Si cambian horas extra o atrasos, en Resumen de asistencia «Generar desde la asistencia» y aprueba lo propuesto; luego recalcule antes de emitir")
    }

    const saldo = await saldoDesactualizado(liquidacion, periodo)
    if (saldo.desactualizado) {
        throw new ConflictError(mensajeSaldoDesactualizado(saldo))
    }
    if ((await relacionDesactualizada(liquidacion, periodo)).desactualizada) {
        throw new ConflictError(MENSAJE_RELACION)
    }
}

async function emitirLiquidacion(periodo_id, liquidacion_id, empresasPermitidas, usuarioId) {
    const periodo = await obtenerPeriodoPorId(periodo_id, empresasPermitidas)

    await exigirRol(usuarioId, periodo.empresa_id, PERMISOS.EMITIR_LIQUIDACION)

    const liquidacion = await Liquidacion.findOne({
        where: { id: liquidacion_id, periodo_id: periodo.id }
    })

    if (liquidacion === null) {
        throw new NotFoundError("Liquidación no encontrada")
    }

    await validarEmision(periodo, liquidacion)

    return await liquidacion.update({
        estado: "emitida",
        fecha_emision: new Date(),
        emitido_por_id: usuarioId
    })
}

async function emitirLiquidacionesPeriodo(periodo_id, empresasPermitidas, usuarioId) {
    const periodo = await obtenerPeriodoPorId(periodo_id, empresasPermitidas)

    await exigirRol(usuarioId, periodo.empresa_id, PERMISOS.EMITIR_LIQUIDACION)

    if (periodo.estado !== "abierto") {
        throw new ConflictError("El periodo de remuneraciones se encuentra cerrado")
    }

    const calculadas = await Liquidacion.findAll({
        where: { periodo_id: periodo.id, vigente: true, estado: "calculada" }
    })

    if (calculadas.length === 0) {
        throw new ConflictError("No hay liquidaciones calculadas para emitir en este periodo")
    }

    const problemas = []

    for (const liquidacion of calculadas) {
        try {
            await validarEmision(periodo, liquidacion)
        } catch (error) {
            if (!(error instanceof ConflictError)) {
                throw error
            }
            problemas.push({ id: liquidacion.id, trabajador_id: liquidacion.trabajador_id, motivo: error.message })
        }
    }

    if (problemas.length > 0) {
        return { emitidas: 0, problemas }
    }

    const fechaEmision = new Date()

    await sequelize.transaction(async (transaction) => {
        for (const liquidacion of calculadas) {
            await liquidacion.update({ estado: "emitida", fecha_emision: fechaEmision, emitido_por_id: usuarioId }, { transaction })
        }
    })

    return { emitidas: calculadas.length, problemas: [] }
}

// Cada liquidación con el saldo que descuenta del mes anterior y si ese saldo quedó desactualizado.
// Elimina la liquidación de un trabajador en un periodo abierto (todas sus versiones). La emitida pide motivo.
// Toda eliminación queda en liquidaciones_eliminadas. Si el mes siguiente usaba su saldo de pago en exceso o era la
// relación anterior del mes, esas liquidaciones quedan marcadas para recalcular (los avisos que ya existen).
async function eliminarLiquidacion(periodo_id, liquidacion_id, motivo, empresasPermitidas, usuarioId) {
    const periodo = await obtenerPeriodoPorId(periodo_id, empresasPermitidas)
    await exigirRol(usuarioId, periodo.empresa_id, PERMISOS.CALCULAR_LIQUIDACION)

    if (periodo.estado !== "abierto") {
        throw new ConflictError("El periodo de remuneraciones se encuentra cerrado")
    }
    const liquidacion = await Liquidacion.findOne({ where: { id: liquidacion_id, periodo_id: periodo.id, vigente: true } })
    if (liquidacion === null) {
        throw new NotFoundError("Liquidación no encontrada")
    }
    const texto = typeof motivo === "string" ? motivo.trim() : ""
    if (liquidacion.estado === "emitida" && texto === "") {
        throw new ValidationError("Para eliminar una liquidación emitida debe indicar el motivo")
    }
    const finiquito = await Finiquito.findOne({ where: { trabajador_id: liquidacion.trabajador_id } })
    const trabajador = await Trabajador.findByPk(liquidacion.trabajador_id)
    const mes = `${periodo.anio}-${String(periodo.mes).padStart(2, "0")}`
    if (finiquito !== null && finiquito.estado !== "calculado" && trabajador.fecha_termino?.slice(0, 7) === mes) {
        throw new ConflictError("El trabajador tiene su finiquito emitido en este mes: elimine primero el finiquito")
    }

    const versiones = await Liquidacion.findAll({
        where: { periodo_id: periodo.id, trabajador_id: liquidacion.trabajador_id },
        include: [LiquidacionLinea],
        order: [["version", "DESC"]]
    })

    await sequelize.transaction(async (transaction) => {
        await LiquidacionEliminada.create({
            trabajador_id: liquidacion.trabajador_id,
            periodo_id: periodo.id,
            estado: liquidacion.estado,
            datos: versiones.map((v) => v.toJSON()),
            motivo: texto || null,
            usuario_id: usuarioId
        }, { transaction })
        const ids = versiones.map((v) => v.id)
        await LiquidacionLinea.destroy({ where: { liquidacion_id: ids }, transaction })
        await Liquidacion.update({ reemplaza_a_id: null }, { where: { id: ids }, transaction })
        await Liquidacion.destroy({ where: { id: ids }, transaction })
    })

    return { eliminada: true, versiones: versiones.length }
}

async function listarLiquidaciones(periodo_id, empresasPermitidas) {
    const liquidaciones = await Liquidacion.findAll({
        where: { periodo_id: periodo_id, vigente: true },
        include: [{
            model: PeriodoRemuneracion,
            where: {
                empresa_id: { [Op.in]: empresasPermitidas }
            }, required: true
        }]
    })

    // Paquete AR: centro de costo del mes de cada trabajador.
    const { centrosDelPeriodo } = require("../empresas/centro_costo.service.js")
    const centros = liquidaciones.length > 0
        ? await centrosDelPeriodo(liquidaciones[0].PeriodoRemuneracion, liquidaciones.map((l) => l.trabajador_id))
        : new Map()

    const resultado = []
    for (const liquidacion of liquidaciones) {
        const saldo = await saldoDesactualizado(liquidacion, liquidacion.PeriodoRemuneracion)
        const relacion = await relacionDesactualizada(liquidacion, liquidacion.PeriodoRemuneracion)
        resultado.push({
            ...liquidacion.toJSON(),
            centro_costo: centros.get(liquidacion.trabajador_id) ?? null,
            relacion_desactualizada: relacion.desactualizada,
            saldo_anterior: saldo.guardado,
            saldo_desactualizado: saldo.desactualizado,
            saldo_anterior_actual: saldo.actual
        })
    }
    return resultado
}

async function obtenerLiquidacionPorId(id, empresasPermitidas) {
    const liquidacion = await Liquidacion.findByPk(id, {
        include: [{
            model: PeriodoRemuneracion,
            where: {
                empresa_id: { [Op.in]: empresasPermitidas }
            },
            required: true
        }]
    },
    )

    if (liquidacion === null) {
        throw new NotFoundError("Liquidación no encontrada")
    }

    return liquidacion
}


module.exports = {
    crearLiquidacion,
    listarLiquidaciones,
    obtenerLiquidacionPorId,
    recalcularLiquidacion,
    emitirLiquidacion,
    emitirLiquidacionesPeriodo,
    saldoDesactualizado,
    relacionDesactualizada,
    eliminarLiquidacion,
    CODIGOS_PARAMETROS
}