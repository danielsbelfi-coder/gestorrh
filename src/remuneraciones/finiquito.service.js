const { Finiquito, Trabajador, Persona, Liquidacion, LiquidacionLinea, ConceptoRemuneracion,
    PeriodoRemuneracion, ContratoTrabajo, ContratoAnexo,
    Empresa, Cargo, FiniquitoEliminado } = require("../shared/associations.js")
const { Op } = require("sequelize")
const { sequelize } = require("../shared/database.js")
const { obtenerParametroVigente } = require("./parametro_legal.service.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { NotFoundError, ConflictError, ValidationError } = require("../shared/errors.js")
const { contratoDelMes } = require("./contrato_del_mes.js")
const { camposMontosLre } = require("./archivo_lre.js")
const { tiempoServido, basesFiniquito, montosFiniquito } = require("./calculo_finiquito.js")
const { esFechaValida } = require("../shared/fechas.js")
const { armarFiniquito } = require("./armar_finiquito.js")
const { contratoDeLaRelacion } = require("../contratos/contrato_relacion.js")

const TOPE_UF_INDEMNIZACION = 90

const CODIGOS_DESCUENTO_FINIQUITO = [3171, 3183, 3185, 3186, 3188]
const GLOSA_SALDO_PAGO_EXCESO = "Saldo de pago en exceso"
const CODIGO_LRE_PAGO_EXCESO = 3188
// Vacaciones anticipadas no devengadas que se descuentan al término (LRE: otros descuentos).
const CODIGO_LRE_ANTICIPADAS = 3185

function calcularMontosSeguro(calcular, descuentos) {
    try {
        return calcular(descuentos)
    } catch (error) {
        throw new ConflictError(error.message)
    }
}

// Mes completo para el art. 71: sin licencia médica, sin permiso sin goce y con contrato todo el mes. Una liquidación
// antigua sin ese detalle se considera completa.
function mesCompleto(diasPago) {
    if (!diasPago) {
        return true
    }
    return Number(diasPago.licenciaMedica ?? 0) === 0 && Number(diasPago.permisoSinGoce ?? 0) === 0 && Number(diasPago.diasNoContratado ?? 0) === 0
}

async function montosMesesAnteriores(trabajador, anio, mes) {
    const liquidaciones = await Liquidacion.findAll({
        where: { trabajador_id: trabajador.id, vigente: true, estado: { [Op.ne]: "calculada" } },
        include: [
            { model: LiquidacionLinea, include: [ConceptoRemuneracion] },
            {
                model: PeriodoRemuneracion,
                required: true,
                where: {
                    empresa_id: trabajador.empresa_id,
                    [Op.or]: [{ anio: { [Op.lt]: anio } }, { anio, mes: { [Op.lt]: mes } }]
                }
            }
        ],
        order: [[PeriodoRemuneracion, "anio", "DESC"], [PeriodoRemuneracion, "mes", "DESC"]]
    })

    // Del más reciente al más antiguo, con todos los meses: la indemnización usa los 3 últimos y el feriado (art. 71)
    // los 3 últimos completos (mesesTrabajadosArt71). Hasta 12 meses atrás.
    return liquidaciones.slice(0, 12).map((liquidacion) => ({
        periodo: `${liquidacion.PeriodoRemuneracion.anio}-${String(liquidacion.PeriodoRemuneracion.mes).padStart(2, "0")}`,
        completo: mesCompleto(liquidacion.detalle_calculo?.diasPago),
        montos: camposMontosLre(liquidacion.LiquidacionLineas.map((linea) => ({
            codigo: linea.codigo,
            codigo_lre: linea.ConceptoRemuneracion.codigo_lre,
            tipo: linea.tipo,
            monto: Number(linea.monto)
        }))).valores
    }))
}

async function sueldoDelMesDeTermino(trabajador, anio, mes) {
    const vigente = await contratoDeLaRelacion(ContratoTrabajo, trabajador.id)

    if (vigente === null) {
        throw new ConflictError("El trabajador no tiene contrato")
    }

    const anexos = await ContratoAnexo.findAll({ where: { contrato_id: vigente.id } })
    const { contrato } = contratoDelMes({ contrato: vigente.toJSON(), anexos: anexos.map((a) => a.toJSON()), anio, mes })

    const { sueldoMensualDe } = require("./contrato_del_mes.js")
    // Contrato por día (jornal): el sueldo del contrato es el valor del día. Su equivalente mensual es × 30 (incluye los
    // domingos y festivos, que la semana corrida paga): así el valor diario del feriado es el jornal y la base de las
    // indemnizaciones es un mes de remuneración. Ver «Finiquito de un contrato por día» en el SPEC.
    if (contrato.sistema_remuneracion === "diario") {
        return { sueldoMensual: Math.round(Number(contrato.sueldo_base) * 30), porDia: true }
    }
    return { sueldoMensual: sueldoMensualDe(contrato.sistema_remuneracion, contrato.sueldo_base), porDia: false }
}

function validarDatosFiniquito(datos, fechaTermino) {
    if (typeof datos.fecha_finiquito !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(datos.fecha_finiquito) || datos.fecha_finiquito < fechaTermino) {
        throw new ValidationError("La fecha del finiquito debe ser válida (AAAA-MM-DD) y no anterior a la fecha de término")
    }
    if (typeof datos.lugar !== "string" || datos.lugar.trim() === "") {
        throw new ValidationError("Debe indicar el lugar donde se firma el finiquito")
    }
    if (typeof datos.aviso_previo_dado !== "boolean") {
        throw new ValidationError("Debe indicar si se dio aviso previo (true o false)")
    }
    if (!Number.isInteger(Number(datos.imputacion_afc ?? 0)) || Number(datos.imputacion_afc ?? 0) < 0) {
        throw new ValidationError("La imputación del seguro de cesantía debe ser un monto entero de 0 o más")
    }

    // El descuento del saldo de pago en exceso lo agrega el sistema: si la pantalla lo reenvía, se ignora.
    const descuentos = Array.isArray(datos.descuentos) ? datos.descuentos.filter((d) => d?.automatico !== true) : (datos.descuentos ?? [])
    const descuentosValidos = Array.isArray(descuentos) && descuentos.every((d) =>
        typeof d.glosa === "string" && d.glosa.trim() !== "" && Number.isInteger(d.monto) && d.monto > 0
        && CODIGOS_DESCUENTO_FINIQUITO.includes(d.codigo_lre))

    if (!descuentosValidos) {
        throw new ValidationError(`Cada descuento debe tener una glosa, un monto entero mayor que 0 y un código LRE (${CODIGOS_DESCUENTO_FINIQUITO.join(", ")})`)
    }

    return descuentos.map((d) => ({ glosa: d.glosa.trim(), monto: d.monto, codigo_lre: d.codigo_lre }))
}

// Liquidaciones del trabajador en meses posteriores al término (por ejemplo, calculadas antes de registrar el término).
// Mientras existan, el finiquito no se calcula ni se cierra: hay que eliminarlas primero.
async function exigirSinLiquidacionesPosteriores(trabajador) {
    const anio = Number(trabajador.fecha_termino.slice(0, 4))
    const mes = Number(trabajador.fecha_termino.slice(5, 7))
    const posterior = await Liquidacion.findOne({
        where: { trabajador_id: trabajador.id, vigente: true },
        include: [{
            model: PeriodoRemuneracion,
            required: true,
            where: { empresa_id: trabajador.empresa_id, [Op.or]: [{ anio: { [Op.gt]: anio } }, { anio, mes: { [Op.gt]: mes } }] }
        }],
        order: [[PeriodoRemuneracion, "anio", "ASC"], [PeriodoRemuneracion, "mes", "ASC"]]
    })
    if (posterior !== null) {
        const p = posterior.PeriodoRemuneracion
        throw new ConflictError(`El trabajador tiene una liquidación de ${String(p.mes).padStart(2, "0")}-${p.anio}, posterior al término: elimínela antes de calcular o cerrar el finiquito (Liquidaciones → Eliminar)`)
    }
}

async function exigirPeriodoAbierto(trabajador) {
    const anio = Number(trabajador.fecha_termino.slice(0, 4))
    const mes = Number(trabajador.fecha_termino.slice(5, 7))
    const periodo = await PeriodoRemuneracion.findOne({ where: { empresa_id: trabajador.empresa_id, anio, mes } })

    if (periodo === null || periodo.estado !== "abierto") {
        throw new ConflictError(`El periodo ${mes}/${anio} del término no existe o está cerrado; el finiquito ya no se puede calcular ni emitir`)
    }

    return periodo
}

async function calcularFiniquito(datos, empresasPermitidas, usuarioId) {
    const trabajador = await Trabajador.findByPk(datos?.trabajador_id, { include: [Persona] })

    if (trabajador === null || !empresasPermitidas.includes(trabajador.empresa_id)) {
        throw new NotFoundError("Trabajador no encontrado")
    }

    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.GESTIONAR_FINIQUITOS)

    if (trabajador.fecha_termino === null || trabajador.causal_termino === null) {
        throw new ConflictError("Registre primero la fecha y la causal de término del trabajador")
    }

    const periodo = await exigirPeriodoAbierto(trabajador)
    await exigirSinLiquidacionesPosteriores(trabajador)

    // El finiquito descuenta el saldo de pago en exceso que deja la liquidación del mes de término: debe existir.
    const liquidacionDelMes = await Liquidacion.findOne({ where: { periodo_id: periodo.id, trabajador_id: trabajador.id, vigente: true } })
    if (liquidacionDelMes === null) {
        throw new ConflictError(`Calcule primero la liquidación de ${String(periodo.mes).padStart(2, "0")}-${periodo.anio} del trabajador: el finiquito descuenta el saldo de pago en exceso que deje`)
    }
    const saldoPendiente = Number(liquidacionDelMes.saldo_pago_exceso)

    const descuentos = validarDatosFiniquito(datos, trabajador.fecha_termino)

    const existente = await Finiquito.findOne({ where: { trabajador_id: trabajador.id } })
    if (existente !== null && existente.estado === "pagado") {
        throw new ConflictError("El finiquito ya está pagado; las diferencias se tratan como refiniquito")
    }

    const anio = Number(trabajador.fecha_termino.slice(0, 4))
    const mes = Number(trabajador.fecha_termino.slice(5, 7))
    const { sueldoMensual, porDia } = await sueldoDelMesDeTermino(trabajador, anio, mes)
    const meses = await montosMesesAnteriores(trabajador, anio, mes)
    // Indemnización (art. 172): últimos 3 meses calendario. Feriado (art. 73 → art. 71): últimos 3 meses trabajados completos.
    const { mesesTrabajadosArt71 } = require("../asistencia/vacaciones.js")
    const mesesFeriado = mesesTrabajadosArt71(meses)
    // Sin meses anteriores con liquidación: la gratificación mensual de un mes completo, si el mes del término la paga.
    let gratificacionSinHistorial = 0
    // Paquete BM: tampoco se conoce la colación y movilización de un mes completo: la del mes del término llevada a 30 días.
    let asignacionesSinHistorial = 0
    if (meses.length === 0) {
        const lineas = await LiquidacionLinea.findAll({ where: { liquidacion_id: liquidacionDelMes.id }, include: [ConceptoRemuneracion] })
        const suma = lineas.filter((l) => [2301, 2302].includes(Number(l.ConceptoRemuneracion?.codigo_lre))).reduce((s, l) => s + Number(l.monto), 0)
        const diasPagados = Number(liquidacionDelMes.detalle_calculo?.diasPago?.diasPagados ?? 30)
        asignacionesSinHistorial = suma > 0 && diasPagados > 0 ? Math.round(suma * 30 / diasPagados) : 0
        const lineaGratificacion = await LiquidacionLinea.findOne({ where: { liquidacion_id: liquidacionDelMes.id, codigo: "GRATIFICACION" } })
        const imm = await obtenerParametroVigente("INGRESO_MINIMO_MENSUAL", `${trabajador.fecha_termino.slice(0, 7)}-01`)
        if (lineaGratificacion && Number(lineaGratificacion.monto) > 0 && imm !== null) {
            gratificacionSinHistorial = Math.min(Math.round(sueldoMensual * 0.25), Math.round(4.75 * Number(imm.valor) / 12))
        }
    }
    const bases = {
        // Por día: la semana corrida ya está en el × 30, no se promedia otra vez.
        ...basesFiniquito({ sueldoMensual, meses: meses.slice(0, 3).map((m) => m.montos), mesesFeriado: mesesFeriado.map((m) => m.montos), sinSemanaCorrida: porDia, gratificacionSinHistorial, asignacionesSinHistorial }),
        gratificacionProyectada: gratificacionSinHistorial > 0,
        asignacionesProyectadas: asignacionesSinHistorial > 0,
        mesesIndemnizacion: meses.slice(0, 3).map((m) => m.periodo),
        mesesFeriado: mesesFeriado.map((m) => m.periodo)
    }

    const uf = await obtenerParametroVigente("UF", `${datos.fecha_finiquito.slice(0, 7)}-01`)
    if (uf === null) {
        throw new ConflictError("No existe un valor de UF vigente para el mes del finiquito")
    }

    const tiempo = tiempoServido(trabajador.fecha_ingreso, trabajador.fecha_termino)
    // Feriado: días del módulo de vacaciones a la fecha del término (períodos pendientes + proporcional, art. 44)
    // e inhábiles calculados desde el día siguiente al término. Ver «Módulo de vacaciones, parte 3» en el SPEC.
    const { feriadoParaFiniquito } = require("../asistencia/vacacion.service.js")
    const feriado = await feriadoParaFiniquito(trabajador)
    const diasPendientes = feriado.habiles
    const diasInhabiles = feriado.inhabiles

    // Contrato de la relación (no anulado): si es por obra o faena, la causal 159 N° 5 da la indemnización de la Ley 21.122.
    const contratoRelacion = await contratoDeLaRelacion(ContratoTrabajo, trabajador.id)
    const obraFaena = contratoRelacion?.tipo_contrato === "obra_faena"

    // Los domingos del art. 38 bis no otorgados ya no van en el finiquito: se pagan como remuneración en la última
    // liquidación (paquete AJ).

    const calcularMontos = (lista) => montosFiniquito({
        obraFaena,
        causal: trabajador.causal_termino,
        avisoPrevioDado: datos.aviso_previo_dado,
        tiempo,
        baseIndemnizacion: bases.baseIndemnizacion,
        baseFeriado: bases.baseFeriado,
        topeUF: TOPE_UF_INDEMNIZACION,
        valorUF: Number(uf.valor),
        diasPendientes,
        diasInhabiles,
        imputacionAfc: Number(datos.imputacion_afc ?? 0),
        descuentos: lista,
        diasAdicionales: feriado.adicionales?.diasPorPagar ?? 0
    })

    // Vacaciones anticipadas no devengadas: se descuentan en dinero al valor diario del feriado (base / 30).
    let anticipadasNoRecuperadas = 0
    if (feriado.anticipados > 0) {
        const montoAnticipadas = Math.round(bases.baseFeriado / 30 * feriado.anticipados)
        const disponible = calcularMontosSeguro(calcularMontos, descuentos).totalAPagar
        const descontado = Math.min(montoAnticipadas, Math.max(0, disponible))
        anticipadasNoRecuperadas = montoAnticipadas - descontado
        if (descontado > 0) {
            descuentos.push({ glosa: `Vacaciones anticipadas no devengadas (${String(feriado.anticipados).replace(".", ",")} días)`, monto: descontado, codigo_lre: CODIGO_LRE_ANTICIPADAS, automatico: true })
        }
    }

    // Paquete AN: días adicionales del D.S. 48 tomados por anticipado y no ganados: se descuentan igual.
    const anticipadosDs48 = feriado.adicionales?.anticipados ?? 0
    let anticipadosDs48NoRecuperados = 0
    if (anticipadosDs48 > 0) {
        const montoDs48 = Math.round(bases.baseFeriado / 30 * anticipadosDs48)
        const disponible = calcularMontosSeguro(calcularMontos, descuentos).totalAPagar
        const descontado = Math.min(montoDs48, Math.max(0, disponible))
        anticipadosDs48NoRecuperados = montoDs48 - descontado
        if (descontado > 0) {
            descuentos.push({ glosa: `Días adicionales de descanso (D.S. 48) anticipados no ganados (${String(anticipadosDs48).replace(".", ",")} días)`, monto: descontado, codigo_lre: CODIGO_LRE_ANTICIPADAS, automatico: true })
        }
    }

    let montos
    try {
        montos = calcularMontos(descuentos)
    } catch (error) {
        throw new ConflictError(error.message)
    }

    // Saldo de pago en exceso: se descuenta hasta dejar el finiquito en cero; lo que no alcanza queda informado.
    const saldoDescontado = Math.min(saldoPendiente, montos.totalAPagar)
    if (saldoDescontado > 0) {
        descuentos.push({ glosa: GLOSA_SALDO_PAGO_EXCESO, monto: saldoDescontado, codigo_lre: CODIGO_LRE_PAGO_EXCESO, automatico: true })
        montos = calcularMontos(descuentos)
    }

    const campos = {
        fecha_finiquito: datos.fecha_finiquito,
        lugar: datos.lugar.trim(),
        aviso_previo_dado: datos.aviso_previo_dado,
        dias_tomados: feriado.tomados,
        dias_inhabiles: feriado.inhabiles,
        imputacion_afc: montos.imputacion,
        descuentos,
        monto_feriado: montos.montoFeriado,
        monto_aviso_previo: montos.montoAvisoPrevio,
        monto_anios_servicio: montos.montoAniosServicio,
        monto_domingos_38bis: montos.montoDomingos38bis,
        monto_adicionales_ds48: montos.montoAdicionalesDs48,
        total_descuentos: montos.totalDescuentos,
        total_a_pagar: montos.totalAPagar,
        detalle_calculo: {
            fechaIngreso: trabajador.fecha_ingreso,
            fechaTermino: trabajador.fecha_termino,
            causal: trabajador.causal_termino,
            tiempo,
            anios: montos.anios,
            // Ley 21.122: { meses, dias } de la indemnización por término de obra o faena (va en monto_anios_servicio, LRE 2314).
            indemnizacionObra: montos.indemnizacionObra,
            sueldoMensual,
            mesesPromedio: meses.map((m) => m.periodo),
            bases,
            valorUF: Number(uf.valor),
            topeUF: TOPE_UF_INDEMNIZACION,
            baseTopada: montos.baseTopada,
            feriado: {
                diasGanados: feriado.ganados, diasTomados: feriado.tomados, pendientes: feriado.pendientes, proporcional: feriado.proporcional,
                art44: feriado.art44, diasPendientes, diasInhabiles, diasPorPagar: montos.diasFeriado,
                anticipados: feriado.anticipados, anticipadasNoRecuperadas, periodos: feriado.periodos
            },
            // Paquete AL: días adicionales del D.S. 48 (pendientes + proporcional, con sus inhábiles).
            ...(feriado.adicionales ? { adicionalesDs48: { ...feriado.adicionales, monto: montos.montoAdicionalesDs48, anticipadosNoRecuperados: anticipadosDs48NoRecuperados } } : {}),
            saldoPagoExceso: { saldo: saldoPendiente, descontado: saldoDescontado, noRecuperado: saldoPendiente - saldoDescontado },
        }
    }

    if (existente !== null) {
        return await existente.update({ ...campos, estado: "calculado", fecha_emision: null, emitido_por_id: null })
    }

    return await Finiquito.create({ ...campos, trabajador_id: trabajador.id, usuario_registro_id: usuarioId })
}

async function obtenerFiniquitoPermitido(where, empresasPermitidas) {
    const finiquito = await Finiquito.findOne({ where, include: [Trabajador] })

    if (finiquito === null || !empresasPermitidas.includes(finiquito.Trabajador.empresa_id)) {
        throw new NotFoundError("Finiquito no encontrado")
    }

    return finiquito
}

// ¿El saldo de pago en exceso que descontó el finiquito sigue siendo el de la liquidación del mes de término?
// Solo para finiquitos que todavía se pueden recalcular (calculado o emitido).
async function estadoSaldoFiniquito(finiquito, trabajador) {
    if (finiquito.estado === "pagado" || !trabajador.fecha_termino) {
        return { desactualizado: false }
    }
    const anio = Number(trabajador.fecha_termino.slice(0, 4))
    const mes = Number(trabajador.fecha_termino.slice(5, 7))
    const periodo = await PeriodoRemuneracion.findOne({ where: { empresa_id: trabajador.empresa_id, anio, mes } })
    const liquidacion = periodo === null ? null : await Liquidacion.findOne({ where: { periodo_id: periodo.id, trabajador_id: trabajador.id, vigente: true } })
    const guardado = Number(finiquito.detalle_calculo?.saldoPagoExceso?.saldo ?? 0)
    const actual = liquidacion === null ? 0 : Number(liquidacion.saldo_pago_exceso)
    return { desactualizado: guardado !== actual, guardado, actual, periodoAbierto: periodo?.estado === "abierto" }
}

// El finiquito con la marca de saldo desactualizado (para la lista de Finiquitos).
async function obtenerFiniquito(trabajadorId, empresasPermitidas) {
    // Sin este control, un trabajador_id ausente llega a Sequelize como undefined y responde 500.
    if (!/^[1-9]\d*$/.test(String(trabajadorId ?? ""))) {
        throw new ValidationError("Indique el trabajador (trabajador_id)")
    }
    const finiquito = await obtenerFiniquitoPermitido({ trabajador_id: trabajadorId }, empresasPermitidas)
    const saldo = await estadoSaldoFiniquito(finiquito, finiquito.Trabajador)
    return { ...finiquito.toJSON(), saldo_desactualizado: saldo.desactualizado, saldo_liquidacion: saldo.actual ?? null }
}

// Datos del cálculo guardados en el finiquito, para recalcularlo sin volver a llenar el formulario.
function datosGuardados(finiquito) {
    return {
        trabajador_id: finiquito.trabajador_id,
        fecha_finiquito: finiquito.fecha_finiquito,
        lugar: finiquito.lugar,
        aviso_previo_dado: finiquito.aviso_previo_dado,
        imputacion_afc: Number(finiquito.imputacion_afc),
        descuentos: (finiquito.descuentos ?? []).filter((d) => !d.automatico)
    }
}

async function recalcularFiniquito(id, empresasPermitidas, usuarioId) {
    const finiquito = await obtenerFiniquitoPermitido({ id }, empresasPermitidas)
    return await calcularFiniquito(datosGuardados(finiquito), empresasPermitidas, usuarioId)
}

// Periodo del mes de término: debe estar abierto para eliminar el finiquito o quitar el término.
async function exigirPeriodoDelTerminoAbierto(trabajador) {
    const anio = Number(trabajador.fecha_termino.slice(0, 4))
    const mes = Number(trabajador.fecha_termino.slice(5, 7))
    const periodo = await PeriodoRemuneracion.findOne({ where: { empresa_id: trabajador.empresa_id, anio, mes } })
    if (periodo !== null && periodo.estado !== "abierto") {
        throw new ConflictError(`El periodo ${String(mes).padStart(2, "0")}-${anio} del término está cerrado; si es necesario, el administrador puede reabrirlo`)
    }
    return periodo
}

// Quita la fecha y la causal de término (el trabajador vuelve a activo). Pasa por actualizarTrabajador para respetar
// el límite de trabajadores del plan (sin término, el trabajador vuelve a contar en los meses siguientes).
// Avisa si hay que recalcular la liquidación del mes.
async function quitarTerminoDe(trabajador, periodo, empresasPermitidas, usuarioId) {
    const { actualizarTrabajador } = require("../trabajadores/trabajador.service.js")
    await actualizarTrabajador(trabajador.id, {
        fecha_termino: null,
        causal_termino: null,
        estado: trabajador.estado === "desvinculado" ? "activo" : trabajador.estado
    }, empresasPermitidas, usuarioId)
    const liquidacion = periodo === null ? null : await Liquidacion.findOne({ where: { periodo_id: periodo.id, trabajador_id: trabajador.id, vigente: true } })
    return liquidacion === null
        ? []
        : [`Recalcule la liquidación de ${String(periodo.mes).padStart(2, "0")}-${periodo.anio}: se calculó con la fecha de término que se quitó`]
}

// Elimina un finiquito calculado o emitido (nunca pagado) con el mes del término abierto. El emitido pide motivo.
// Opcionalmente quita también el término del trabajador. Toda eliminación queda en finiquitos_eliminados.
async function eliminarFiniquito(id, { motivo, quitar_termino: quitarTermino } = {}, empresasPermitidas, usuarioId) {
    const finiquito = await obtenerFiniquitoPermitido({ id }, empresasPermitidas)
    const trabajador = finiquito.Trabajador
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.GESTIONAR_FINIQUITOS)

    if (finiquito.estado === "pagado") {
        throw new ConflictError("El finiquito ya está pagado: no se elimina; las diferencias se tratan como refiniquito")
    }
    const textoMotivo = typeof motivo === "string" ? motivo.trim() : ""
    if (finiquito.estado === "emitido" && textoMotivo === "") {
        throw new ValidationError("Para eliminar un finiquito emitido debe indicar el motivo")
    }
    const periodo = await exigirPeriodoDelTerminoAbierto(trabajador)

    await sequelize.transaction(async (transaction) => {
        await FiniquitoEliminado.create({
            trabajador_id: trabajador.id,
            finiquito_id: finiquito.id,
            estado: finiquito.estado,
            datos: finiquito.toJSON(),
            motivo: textoMotivo || null,
            quito_termino: quitarTermino === true,
            usuario_id: usuarioId
        }, { transaction })
        await finiquito.destroy({ transaction })
    })

    if (quitarTermino !== true) {
        return { eliminado: true, termino_quitado: false, advertencias: [] }
    }
    try {
        const advertencias = await quitarTerminoDe(trabajador, periodo, empresasPermitidas, usuarioId)
        return { eliminado: true, termino_quitado: true, advertencias }
    } catch (error) {
        return { eliminado: true, termino_quitado: false, advertencias: [`Se eliminó el finiquito, pero no se pudo quitar el término: ${error.message}`] }
    }
}

// Quita el término de un trabajador que no tiene finiquito (por ejemplo, registrado por error).
async function quitarTermino(trabajadorId, empresasPermitidas, usuarioId) {
    const trabajador = await Trabajador.findByPk(trabajadorId)
    if (trabajador === null || !empresasPermitidas.includes(trabajador.empresa_id)) {
        throw new NotFoundError("Trabajador no encontrado")
    }
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.GESTIONAR_FINIQUITOS)
    if (!trabajador.fecha_termino) {
        throw new ConflictError("El trabajador no tiene término registrado")
    }
    if (await Finiquito.count({ where: { trabajador_id: trabajador.id } }) > 0) {
        throw new ConflictError("El trabajador tiene finiquito: elimínelo y marque «quitar también el término»")
    }
    const periodo = await exigirPeriodoDelTerminoAbierto(trabajador)
    const advertencias = await quitarTerminoDe(trabajador, periodo, empresasPermitidas, usuarioId)
    return { termino_quitado: true, advertencias }
}

async function emitirFiniquito(id, empresasPermitidas, usuarioId) {
    const finiquito = await obtenerFiniquitoPermitido({ id }, empresasPermitidas)

    await exigirRol(usuarioId, finiquito.Trabajador.empresa_id, PERMISOS.GESTIONAR_FINIQUITOS)

    if (finiquito.estado !== "calculado") {
        throw new ConflictError("El finiquito ya fue emitido")
    }

    const periodo = await exigirPeriodoAbierto(finiquito.Trabajador)
    await exigirSinLiquidacionesPosteriores(finiquito.Trabajador)

    const liquidacion = await Liquidacion.findOne({
        where: { periodo_id: periodo.id, trabajador_id: finiquito.trabajador_id, vigente: true }
    })

    if (liquidacion === null || liquidacion.estado === "calculada") {
        throw new ConflictError("La liquidación del mes del término debe estar emitida antes de emitir el finiquito")
    }

    const detalle = finiquito.detalle_calculo
    if (Number(liquidacion.saldo_pago_exceso) !== Number(detalle.saldoPagoExceso?.saldo ?? 0)) {
        throw new ConflictError("El saldo de pago en exceso de la liquidación del mes cambió después del cálculo; recalcule el finiquito antes de emitirlo")
    }
    if (detalle.fechaTermino !== finiquito.Trabajador.fecha_termino || detalle.causal !== finiquito.Trabajador.causal_termino) {
        throw new ConflictError("La fecha o la causal de término cambiaron después del cálculo; recalcule el finiquito antes de emitirlo")
    }

    return await finiquito.update({ estado: "emitido", fecha_emision: new Date(), emitido_por_id: usuarioId })
}

async function pagarFiniquito(id, fechaPago, empresasPermitidas, usuarioId) {
    const finiquito = await obtenerFiniquitoPermitido({ id }, empresasPermitidas)

    await exigirRol(usuarioId, finiquito.Trabajador.empresa_id, PERMISOS.GESTIONAR_FINIQUITOS)

    if (!esFechaValida(fechaPago) || fechaPago < finiquito.Trabajador.fecha_termino) {
        throw new ValidationError("La fecha de pago debe ser válida (AAAA-MM-DD) y no anterior a la fecha de término")
    }
    if (finiquito.estado !== "emitido") {
        throw new ConflictError(finiquito.estado === "pagado" ? "El finiquito ya está pagado" : "El finiquito debe emitirse antes de marcarlo como pagado")
    }

    return await finiquito.update({ estado: "pagado", fecha_pago: fechaPago })
}

async function documentoFiniquito(id, empresasPermitidas) {
    const finiquito = await Finiquito.findOne({
        where: { id },
        include: [{ model: Trabajador, include: [Persona] }]
    })

    if (finiquito === null || !empresasPermitidas.includes(finiquito.Trabajador.empresa_id)) {
        throw new NotFoundError("Finiquito no encontrado")
    }

    const empresa = await Empresa.findByPk(finiquito.Trabajador.empresa_id)
    const contrato = await contratoDeLaRelacion(ContratoTrabajo, finiquito.trabajador_id, { include: [Cargo] })

    // Paquete BH: centro de costo vigente a la fecha de término, si tiene.
    const { CentroCostoTrabajador, CentroCosto } = require("../shared/associations.js")
    const { centroEnFecha } = require("../empresas/centros_costo.js")
    const historial = await CentroCostoTrabajador.findAll({ where: { trabajador_id: finiquito.trabajador_id }, attributes: ["centro_costo_id", "vigente_desde"] })
    const centroId = centroEnFecha(historial, String(finiquito.Trabajador.fecha_termino ?? finiquito.detalle_calculo?.fechaTermino).slice(0, 10))
    const centro = centroId === null ? null : await CentroCosto.findByPk(centroId, { attributes: ["codigo", "nombre"] })

    const documento = armarFiniquito({
        finiquito: finiquito.toJSON(),
        empresa,
        cargo: contrato?.Cargo?.nombre ?? "",
        lugarServicios: contrato?.lugar_prestacion_servicios ?? "",
        centroCosto: centro ? (centro.codigo ? `${centro.codigo} - ${centro.nombre}` : centro.nombre) : null
    })

    if (!documento.totalCuadra) {
        throw new ConflictError("El documento no cuadra con el total guardado en el finiquito")
    }

    return { ...documento, empresaId: empresa.id }
}

module.exports = {
    montosMesesAnteriores,
    sueldoDelMesDeTermino,
    TOPE_UF_INDEMNIZACION,
    calcularFiniquito,
    recalcularFiniquito,
    eliminarFiniquito,
    quitarTermino,
    estadoSaldoFiniquito,
    obtenerFiniquito,
    emitirFiniquito,
    pagarFiniquito,
    documentoFiniquito
}