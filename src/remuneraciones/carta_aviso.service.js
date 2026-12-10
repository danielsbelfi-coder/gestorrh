// Paquete BF: cartas de aviso de término (art. 162 del Código del Trabajo). Se arman con el término registrado del
// trabajador (fecha y causal), su contrato, su previsión y, para el art. 161 y la obra o faena, los montos del finiquito
// calculado o, si todavía no existe (aviso con 30 días de anticipación), montos estimados a la fecha de término.
// Ver «Paquete BF» en el SPEC.
const { Op } = require("sequelize")
const { sequelize } = require("../shared/database.js")
const {
    CartaAviso, Trabajador, Persona, Empresa, ContratoTrabajo, ContratoAnexo, Cargo, Finiquito, LicenciaMedica,
    PeriodoRemuneracion, Liquidacion, LiquidacionLinea, CentroCostoTrabajador, CentroCosto
} = require("../shared/associations.js")
const { Feriado } = require("../calendario/feriado.model.js")
const { NotFoundError, ConflictError, ValidationError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { esFechaValida, fechaEnTexto } = require("../shared/fechas.js")
const { COMUNAS } = require("../shared/comunas_lre.js")
const { contratoDeLaRelacion } = require("../contratos/contrato_relacion.js")
const carta = require("./armar_carta_aviso.js")
const plazos = require("../pendientes/plazos.js")

const MEDIOS = ["personal", "certificada"]
const MODALIDADES = ["presencial", "electronica"]
const MINIMO_HECHOS = 20

const hoyChile = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
const nombrePersona = (p) => [p.nombres, p.apellido_paterno, p.apellido_materno].filter(Boolean).join(" ")
const fechaCorta = (f) => String(f).slice(0, 10).split("-").reverse().join("-")
const mesAnteriorDe = (fecha) => {
    const [anio, mes] = fecha.split("-").map(Number)
    return mes === 1 ? `${anio - 1}-12` : `${anio}-${String(mes - 1).padStart(2, "0")}`
}

async function trabajadorPermitido(trabajadorId, empresasPermitidas) {
    const trabajador = await Trabajador.findByPk(trabajadorId, { include: [Persona] })
    if (trabajador === null || !empresasPermitidas.includes(trabajador.empresa_id)) {
        throw new NotFoundError("Trabajador no encontrado")
    }
    return trabajador
}

async function feriadosNacionales(desde, hasta) {
    const filas = await Feriado.findAll({ where: { fecha: { [Op.between]: [desde, hasta] }, alcance: "nacional" }, attributes: ["fecha"] })
    return new Set(filas.map((f) => String(f.fecha).slice(0, 10)))
}

// Último día para entregar la carta y enviar la copia a la Inspección: 3 días hábiles desde la separación (6 en el caso
// fortuito). En el art. 161 con aviso de 30 días, el día 30 antes del término.
async function plazoDeLaCarta(fechaTermino, causal) {
    const feriados = await feriadosNacionales(fechaTermino, plazos.sumarDias(fechaTermino, 20))
    return plazos.diasHabilesDesde(fechaTermino, causal === carta.CAUSAL_FORTUITO ? 6 : 3, feriados)
}

// Entidades de las cotizaciones del mes anterior al término: previsión de ese mes y lo que la liquidación declaró.
async function cotizacionesDelMesAnterior(trabajador) {
    const mes = mesAnteriorDe(trabajador.fecha_termino)
    if (trabajador.fecha_ingreso.slice(0, 7) > mes) {
        return { mes: null, entidades: [] }
    }
    const [anio, numero] = mes.split("-").map(Number)
    const { previsionEnMes } = require("../trabajadores/prevision_persona.service.js")
    const prevision = await previsionEnMes(trabajador.Persona, anio, numero)
    const liquidacion = await Liquidacion.findOne({
        where: { trabajador_id: trabajador.id, vigente: true },
        include: [{ model: PeriodoRemuneracion, required: true, where: { empresa_id: trabajador.empresa_id, anio, mes: numero } }, { model: LiquidacionLinea }]
    })
    const conMonto = (codigos) => liquidacion?.LiquidacionLineas.some((l) => codigos.includes(l.codigo) && Number(l.monto) > 0)
    const entidades = []
    if (prevision.regimen === "IPS") entidades.push("Instituto de Previsión Social (IPS)")
    else if (prevision.afp?.nombre) entidades.push(`A.F.P. ${prevision.afp.nombre}`)
    if (prevision.sistema_salud === "Isapre") entidades.push(`Isapre ${prevision.isapre?.nombre ?? ""}`.trim())
    else if (prevision.sistema_salud) entidades.push("FONASA")
    if (!liquidacion || conMonto(["CESANTIA", "APORTE_CESANTIA"])) entidades.push("Administradora de Fondos de Cesantía (AFC Chile)")
    if (conMonto(["APORTE_CUENTA_INDIVIDUAL", "APORTE_EXPECTATIVA_VIDA", "APORTE_RENTABILIDAD_PROTEGIDA", "APORTE_SEGURO_SOCIAL"])) entidades.push("Seguro Social Previsional (Ley N° 21.735)")
    const periodo = await PeriodoRemuneracion.findOne({ where: { empresa_id: trabajador.empresa_id, anio, mes: numero } })
    return { mes, entidades, conLiquidacion: Boolean(liquidacion), periodoCerrado: periodo?.estado === "cerrado" }
}

// Montos del finiquito calculado (cualquier estado).
function montosDelFiniquito(finiquito, certificado) {
    const d = finiquito.detalle_calculo ?? {}
    const baseIndemnizacion = Number(d.bases?.baseIndemnizacion ?? 0)
    const base = Number(d.baseTopada ?? baseIndemnizacion)
    return {
        base,
        topada: base < baseIndemnizacion,
        topeUF: d.topeUF ?? 90,
        mesesBase: d.bases?.mesesIndemnizacion ?? [],
        asignaciones: Number(d.bases?.asignaciones ?? 0),
        viatico: Number(d.bases?.viatico ?? 0),
        tiempo: d.tiempo,
        anios: d.anios ?? 0,
        avisoPrevio: Number(finiquito.monto_aviso_previo),
        aniosServicio: Number(finiquito.monto_anios_servicio),
        obraDias: d.indemnizacionObra?.dias ?? 0,
        feriado: { habiles: Number(d.feriado?.diasPendientes ?? 0), inhabiles: Number(d.feriado?.diasInhabiles ?? 0), corridos: Number(d.feriado?.diasPorPagar ?? 0), base: Number(d.bases?.baseFeriado ?? 0), monto: Number(finiquito.monto_feriado) },
        adicionales: Number(finiquito.monto_adicionales_ds48 ?? 0),
        afc: { monto: Number(finiquito.imputacion_afc ?? 0), certificado: certificado || null }
    }
}

// Montos estimados a la fecha de término, con las mismas reglas del finiquito y las liquidaciones ya calculadas.
async function montosEstimados(trabajador, contrato, { avisoAnticipado, imputacionAfc, certificado }) {
    const fs = require("./finiquito.service.js")
    const { tiempoServido, basesFiniquito, montosFiniquito } = require("./calculo_finiquito.js")
    const { mesesTrabajadosArt71 } = require("../asistencia/vacaciones.js")
    const { feriadoParaFiniquito } = require("../asistencia/vacacion.service.js")
    const { obtenerParametroVigente } = require("./parametro_legal.service.js")

    const anio = Number(trabajador.fecha_termino.slice(0, 4))
    const mes = Number(trabajador.fecha_termino.slice(5, 7))
    const { sueldoMensual, porDia } = await fs.sueldoDelMesDeTermino(trabajador, anio, mes)
    const meses = await fs.montosMesesAnteriores(trabajador, anio, mes)
    const bases = basesFiniquito({
        sueldoMensual, meses: meses.slice(0, 3).map((m) => m.montos),
        mesesFeriado: mesesTrabajadosArt71(meses).map((m) => m.montos), sinSemanaCorrida: porDia
    })
    const uf = await obtenerParametroVigente("UF", `${trabajador.fecha_termino.slice(0, 7)}-01`)
        ?? await obtenerParametroVigente("UF", `${hoyChile().slice(0, 7)}-01`)
    if (uf === null) {
        throw new ConflictError("No hay un valor de UF vigente para estimar el tope de las indemnizaciones")
    }
    const tiempo = tiempoServido(trabajador.fecha_ingreso, trabajador.fecha_termino)
    const feriado = await feriadoParaFiniquito(trabajador)
    const m = montosFiniquito({
        causal: trabajador.causal_termino, avisoPrevioDado: avisoAnticipado, tiempo,
        baseIndemnizacion: bases.baseIndemnizacion, baseFeriado: bases.baseFeriado, topeUF: fs.TOPE_UF_INDEMNIZACION, valorUF: Number(uf.valor),
        diasPendientes: feriado.habiles, diasInhabiles: feriado.inhabiles, imputacionAfc: imputacionAfc ?? 0, descuentos: [],
        obraFaena: contrato.tipo_contrato === "obra_faena", diasAdicionales: feriado.adicionales?.diasPorPagar ?? 0
    })
    return {
        base: m.baseTopada,
        topada: m.baseTopada < bases.baseIndemnizacion,
        topeUF: fs.TOPE_UF_INDEMNIZACION,
        mesesBase: meses.slice(0, 3).map((x) => x.periodo),
        asignaciones: bases.asignaciones,
        viatico: bases.viatico,
        tiempo,
        anios: m.anios,
        avisoPrevio: m.montoAvisoPrevio,
        aniosServicio: m.montoAniosServicio,
        obraDias: m.indemnizacionObra?.dias ?? 0,
        feriado: { habiles: feriado.habiles, inhabiles: feriado.inhabiles, corridos: m.diasFeriado, base: bases.baseFeriado, monto: m.montoFeriado },
        adicionales: m.montoAdicionalesDs48,
        afc: { monto: m.imputacion, certificado: certificado || null }
    }
}

function hechosSugeridos(trabajador, contrato, renovaciones) {
    const causal = trabajador.causal_termino
    if (causal === carta.CAUSAL_PLAZO) {
        const renovado = renovaciones > 0 ? ", prorrogado mediante anexo," : ""
        return `Su contrato de trabajo a plazo fijo${renovado} vence el ${fechaEnTexto(trabajador.fecha_termino)}, fecha en que se cumple el plazo convenido, sin que las partes hayan acordado su renovación.`
    }
    if (causal === carta.CAUSAL_OBRA) {
        const obra = contrato?.obra_faena_descripcion ? `la obra o faena «${contrato.obra_faena_descripcion}»` : "el trabajo o servicio"
        return `Con fecha ${fechaEnTexto(trabajador.fecha_termino)} concluyeron las labores para las que fue contratado en ${obra}, que dio origen a su contrato de trabajo. [Describe la etapa o labor concluida.]`
    }
    return ""
}

// Revisa todo lo necesario para armar la carta. Devuelve los datos para armarla, los errores (impiden generarla) y
// las advertencias (se informan; la decisión es del usuario).
async function prepararCarta(trabajador, entrada = {}) {
    const errores = []
    const advertencias = []
    const hoy = hoyChile()

    if (trabajador.fecha_termino === null || trabajador.causal_termino === null) {
        return { errores: ["Registra primero la fecha y la causal de término del trabajador (Finiquitos → Registrar término)"], advertencias }
    }
    const causal = trabajador.causal_termino
    if (!carta.CAUSALES_CARTA[causal]) {
        return { errores: [carta.SIN_CARTA[causal] ?? "La causal registrada no se comunica con carta de aviso"], advertencias }
    }
    const art161 = carta.CAUSALES_161.includes(causal)
    const persona = trabajador.Persona
    const [empresa, contrato, finiquito, activa] = await Promise.all([
        Empresa.findByPk(trabajador.empresa_id),
        contratoDeLaRelacion(ContratoTrabajo, trabajador.id),
        Finiquito.findOne({ where: { trabajador_id: trabajador.id } }),
        CartaAviso.findOne({ where: { trabajador_id: trabajador.id, fecha_anulacion: null } })
    ])
    if (contrato === null) {
        return { errores: ["El trabajador no tiene contrato registrado"], advertencias }
    }
    const [cargo, anexos, centro] = await Promise.all([
        contrato.cargo_id ? Cargo.findByPk(contrato.cargo_id) : null,
        ContratoAnexo.findAll({ where: { contrato_id: contrato.id, campo_modificado: "fecha_termino", estado_firma: "firmado" } }),
        CentroCostoTrabajador.findOne({ where: { trabajador_id: trabajador.id, vigente_desde: { [Op.lte]: trabajador.fecha_termino } }, order: [["vigente_desde", "DESC"]], include: [{ model: CentroCosto, required: false }] })
    ])

    const fecha = entrada.fecha_carta ?? hoy
    if (!esFechaValida(fecha)) errores.push("La fecha de la carta no es válida")
    const avisoAnticipado = art161 && esFechaValida(fecha) && plazos.diasEntre(fecha, trabajador.fecha_termino) >= 30
    const medio = entrada.medio ?? "personal"
    const modalidad = entrada.modalidad_finiquito ?? "presencial"
    if (!MEDIOS.includes(medio)) errores.push("Indica cómo se entrega la carta: personalmente o por carta certificada")
    if (!MODALIDADES.includes(modalidad)) errores.push("Indica si el finiquito se firmará en forma presencial o electrónica")
    const lugar = String(entrada.lugar ?? COMUNAS[empresa.comuna]?.nombre ?? "").trim()
    if (!lugar) errores.push("Indica el lugar de la carta (ciudad o comuna)")
    const hechos = entrada.hechos === undefined ? hechosSugeridos(trabajador, contrato, anexos.length) : String(entrada.hechos ?? "").trim()
    if (causal !== carta.CAUSAL_DESAHUCIO && hechos.length < MINIMO_HECHOS) {
        errores.push("Describe los hechos en que se funda la causal: en un juicio, el empleador no puede invocar hechos distintos de los señalados en la carta (art. 454 N° 1)")
    }
    if (/\[[^\]]+\]/.test(hechos)) errores.push("Completa o borra el texto entre corchetes de los hechos")
    if (activa) errores.push(`Ya hay una carta de aviso del ${fechaCorta(activa.fecha_carta)}: anúlala para generar otra`)
    if (!persona.direccion) errores.push("Falta el domicilio del trabajador en su ficha")

    // Art. 161 inciso final: no se puede invocar con el trabajador con licencia médica.
    // Con licencia el día de la carta o el día del término, no se puede; si la licencia cae entre ambos, se advierte.
    if (art161 && esFechaValida(fecha)) {
        const desde = fecha < trabajador.fecha_termino ? fecha : trabajador.fecha_termino
        const licencias = await LicenciaMedica.findAll({ where: { trabajador_id: trabajador.id, fecha_inicio: { [Op.lte]: trabajador.fecha_termino }, fecha_termino: { [Op.gte]: desde } } })
        const cubre = (l, dia) => String(l.fecha_inicio).slice(0, 10) <= dia && String(l.fecha_termino).slice(0, 10) >= dia
        for (const l of licencias) {
            const texto = `licencia médica del ${fechaCorta(l.fecha_inicio)} al ${fechaCorta(l.fecha_termino)}`
            if (cubre(l, fecha) || cubre(l, trabajador.fecha_termino)) {
                errores.push(`El trabajador tiene ${texto}: las causales del art. 161 no se pueden invocar mientras esté con licencia (art. 161 inciso final)`)
            } else {
                advertencias.push(`El trabajador tiene ${texto}, entre la carta y el término: revisa que siga sin licencia el día del término (art. 161 inciso final)`)
            }
        }
    }

    if (causal === carta.CAUSAL_PLAZO && contrato.tipo_contrato !== "plazo_fijo") advertencias.push("La causal es el vencimiento del plazo (159 N° 4), pero el contrato no es a plazo fijo")
    if (causal === carta.CAUSAL_OBRA && contrato.tipo_contrato !== "obra_faena") advertencias.push("La causal es la conclusión de la obra (159 N° 5), pero el contrato no es por obra o faena")
    if (empresa.tipo_empleador !== "natural" && !empresa.representante_legal_nombre) advertencias.push("La empresa no tiene representante legal registrado: la firma quedará como «REPRESENTANTE LEGAL»")

    // Plazo de entrega y copia a la Inspección.
    const limite = await plazoDeLaCarta(trabajador.fecha_termino, causal)
    if (esFechaValida(fecha) && !avisoAnticipado && fecha > limite) {
        advertencias.push(`La carta queda fuera del plazo legal (hasta el ${fechaCorta(limite)}): no invalida el término, pero puede ser multada (art. 162 inciso final y art. 506)`)
    }
    if (art161 && esFechaValida(fecha) && fecha < trabajador.fecha_termino && !avisoAnticipado) {
        advertencias.push(`La carta tiene menos de 30 días de anticipación al término: se paga la indemnización sustitutiva del aviso previo`)
    }

    // Cotizaciones del mes anterior (art. 162 inc. 5°: si no están pagadas, el despido no pone término al contrato).
    const cotizaciones = await cotizacionesDelMesAnterior(trabajador)
    if (cotizaciones.mes && !cotizaciones.periodoCerrado) {
        advertencias.push(`El periodo ${cotizaciones.mes.split("-").reverse().join("-")} no está cerrado: verifica que las cotizaciones de ese mes estén pagadas antes de entregar la carta (si no lo están, el despido no pone término al contrato, art. 162)`)
    }

    // Montos: art. 161 y obra o faena con indemnización; en las demás causales, el feriado si ya hay finiquito.
    let montos = null
    let fuente = null
    const imputacionAfc = entrada.imputacion_afc === undefined || entrada.imputacion_afc === "" || entrada.imputacion_afc === null ? 0 : Number(entrada.imputacion_afc)
    if (!Number.isInteger(imputacionAfc) || imputacionAfc < 0) errores.push("El aporte del empleador al seguro de cesantía debe ser un monto entero de 0 o más")
    const certificado = String(entrada.certificado_afc ?? "").trim()
    const conIndemnizacion = art161 || (causal === carta.CAUSAL_OBRA && contrato.tipo_contrato === "obra_faena")
    if (finiquito) {
        const d = finiquito.detalle_calculo ?? {}
        if (d.fechaTermino !== trabajador.fecha_termino || d.causal !== causal) {
            errores.push("El finiquito calculado no coincide con el término registrado: recalcúlalo antes de generar la carta")
        } else if (art161 && finiquito.aviso_previo_dado !== avisoAnticipado) {
            errores.push(avisoAnticipado
                ? "El finiquito se calculó sin aviso previo, pero esta carta tiene 30 días de anticipación: recalcula el finiquito marcando que se dio aviso previo"
                : "El finiquito se calculó con aviso previo, pero esta carta no tiene 30 días de anticipación: recalcula el finiquito sin aviso previo (se paga la sustitutiva)")
        } else {
            montos = montosDelFiniquito(finiquito, certificado)
            fuente = "finiquito"
        }
    } else if (conIndemnizacion && errores.length === 0) {
        try {
            montos = await montosEstimados(trabajador, contrato, { avisoAnticipado, imputacionAfc, certificado })
            fuente = "estimado"
            advertencias.push("Los montos son estimados (todavía no hay finiquito calculado). Ojo: en el art. 161 la carta es una oferta irrevocable de pago (art. 169 letra a), así que el finiquito no podrá pagar menos que lo indicado")
            if (montos.aniosServicio > 0 && imputacionAfc === 0) advertencias.push("No se indicó el aporte del empleador al seguro de cesantía: la carta dirá que se deducirá según el certificado de la AFC, sin monto")
        } catch (error) {
            errores.push(`No se pudieron estimar los montos: ${error.message}`)
        }
    }

    const datos = {
        empleador: {
            tipo_empleador: empresa.tipo_empleador, razon_social: empresa.razon_social, nombre_fantasia: empresa.nombre_fantasia,
            rut: empresa.rut, dv: empresa.dv, direccion: empresa.direccion, comuna: COMUNAS[empresa.comuna]?.nombre ?? null,
            region: COMUNAS[empresa.comuna]?.region ?? null,
            representante_legal_nombre: empresa.representante_legal_nombre, representante_legal_rut: empresa.representante_legal_rut
        },
        trabajador: { nombre: nombrePersona(persona), rut: persona.rut, dv: persona.dv, direccion: persona.direccion, sexo: persona.sexo_genero, forma_pago: persona.forma_pago },
        carta: {
            fecha, lugar, medio, modalidad, causal, fechaTermino: trabajador.fecha_termino, fechaIngreso: trabajador.fecha_ingreso,
            cargo: cargo?.nombre ?? "", centro: centro?.CentroCosto?.nombre ?? null, hechos, avisoAnticipado
        },
        cotizaciones,
        montos
    }
    return { errores, advertencias, datos, fuente, avisoAnticipado, limite, hechos, finiquito, contrato }
}

// ---------- API ----------

function resumenCarta(c) {
    return {
        id: c.id, causal: c.causal, fecha_carta: c.fecha_carta, fecha_termino: c.fecha_termino, medio: c.medio,
        modalidad_finiquito: c.modalidad_finiquito, aviso_anticipado: c.aviso_anticipado, fuente_montos: c.fuente_montos,
        total: c.total, fecha_entrega: c.fecha_entrega, fecha_copia_inspeccion: c.fecha_copia_inspeccion,
        fecha_anulacion: c.fecha_anulacion, motivo_anulacion: c.motivo_anulacion, createdAt: c.createdAt
    }
}

async function borradorCarta(trabajadorId, empresasPermitidas, usuarioId) {
    const trabajador = await trabajadorPermitido(trabajadorId, empresasPermitidas)
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.GESTIONAR_FINIQUITOS)
    const revision = await prepararCarta(trabajador)
    const cartas = await CartaAviso.findAll({ where: { trabajador_id: trabajador.id }, order: [["createdAt", "DESC"]] })
    return {
        trabajador: { id: trabajador.id, empresa_id: trabajador.empresa_id, nombre: nombrePersona(trabajador.Persona), fecha_ingreso: trabajador.fecha_ingreso, fecha_termino: trabajador.fecha_termino, causal_termino: trabajador.causal_termino },
        requiere_carta: Boolean(carta.CAUSALES_CARTA[trabajador.causal_termino]),
        plazo: revision.limite ?? null,
        lugar_sugerido: revision.datos?.carta.lugar ?? "",
        hechos_sugeridos: revision.hechos ?? "",
        finiquito: revision.finiquito ? { estado: revision.finiquito.estado, imputacion_afc: Number(revision.finiquito.imputacion_afc), aviso_previo_dado: revision.finiquito.aviso_previo_dado } : null,
        con_indemnizacion: carta.CAUSALES_161.includes(trabajador.causal_termino) || (trabajador.causal_termino === carta.CAUSAL_OBRA && revision.contrato?.tipo_contrato === "obra_faena"),
        // Errores del término mismo (sin carta, sin contrato…); los del formulario se ven al revisar.
        errores: revision.datos ? revision.errores.filter((e) => !/^(Describe los hechos|Completa o borra|El finiquito se calculó)/.test(e)) : revision.errores,
        cartas: cartas.map(resumenCarta)
    }
}

// POST: revisa (confirmar ≠ true) o registra la carta. La revisión devuelve el contenido para la vista previa.
async function generarCarta(entrada, empresasPermitidas, usuarioId) {
    const trabajador = await trabajadorPermitido(entrada?.trabajador_id, empresasPermitidas)
    await exigirRol(usuarioId, trabajador.empresa_id, PERMISOS.GESTIONAR_FINIQUITOS)
    const revision = await prepararCarta(trabajador, entrada)
    let contenido = null
    if (revision.datos && revision.errores.length === 0) {
        try {
            contenido = carta.armarCartaAviso(revision.datos)
        } catch (error) {
            revision.errores.push(error.message)
        }
    }
    const respuesta = { confirmado: false, errores: revision.errores, advertencias: revision.advertencias, contenido, fuente_montos: revision.fuente, aviso_anticipado: revision.avisoAnticipado ?? false, plazo: revision.limite ?? null }
    if (entrada.confirmar !== true || contenido === null) {
        return respuesta
    }
    const tabla = contenido.clausulas.find((c) => c.total)
    const nueva = await sequelize.transaction(async (transaction) => {
        // Una carta vigente por relación: se revisa de nuevo dentro de la transacción.
        const otra = await CartaAviso.findOne({ where: { trabajador_id: trabajador.id, fecha_anulacion: null }, transaction, lock: transaction.LOCK.UPDATE })
        if (otra) throw new ConflictError(`Ya hay una carta de aviso del ${fechaCorta(otra.fecha_carta)}: anúlala para generar otra`)
        return await CartaAviso.create({
            trabajador_id: trabajador.id, causal: trabajador.causal_termino, fecha_carta: revision.datos.carta.fecha,
            fecha_termino: trabajador.fecha_termino, medio: revision.datos.carta.medio, modalidad_finiquito: revision.datos.carta.modalidad,
            aviso_anticipado: revision.avisoAnticipado, hechos: revision.datos.carta.hechos || null, fuente_montos: revision.fuente,
            total: tabla ? tabla.total.monto : null, contenido, usuario_registro_id: usuarioId
        }, { transaction })
    })
    return { ...respuesta, confirmado: true, carta: resumenCarta(nueva) }
}

async function cartaPermitida(id, empresasPermitidas, usuarioId) {
    const registro = await CartaAviso.findByPk(id, { include: [{ model: Trabajador, include: [Persona] }] })
    if (registro === null || !empresasPermitidas.includes(registro.Trabajador.empresa_id)) {
        throw new NotFoundError("Carta de aviso no encontrada")
    }
    await exigirRol(usuarioId, registro.Trabajador.empresa_id, PERMISOS.GESTIONAR_FINIQUITOS)
    return registro
}

async function documentoCarta(id, empresasPermitidas, usuarioId) {
    const registro = await cartaPermitida(id, empresasPermitidas, usuarioId)
    const persona = registro.Trabajador.Persona
    const nombre = `carta-aviso-${persona.apellido_paterno ?? ""}-${persona.nombres ?? ""}-${registro.fecha_carta}`
        .normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9-]+/g, "-").toLowerCase()
    return { contenido: registro.contenido, nombre, anulada: registro.fecha_anulacion !== null, empresaId: registro.Trabajador.empresa_id }
}

async function registrarEntrega(id, entrada, empresasPermitidas, usuarioId) {
    const registro = await cartaPermitida(id, empresasPermitidas, usuarioId)
    if (registro.fecha_anulacion) throw new ConflictError("La carta está anulada")
    const cambios = {}
    for (const campo of ["fecha_entrega", "fecha_copia_inspeccion"]) {
        if (entrada?.[campo] === undefined) continue
        const valor = entrada[campo] === "" ? null : entrada[campo]
        if (valor !== null && (!esFechaValida(valor) || valor < registro.fecha_carta || valor > hoyChile())) {
            throw new ValidationError(`${campo === "fecha_entrega" ? "La fecha de entrega" : "La fecha de la copia a la Inspección"} debe ser válida, no anterior a la carta ni futura`)
        }
        cambios[campo] = valor
    }
    await registro.update(cambios)
    return resumenCarta(registro)
}

async function anularCarta(id, entrada, empresasPermitidas, usuarioId) {
    const registro = await cartaPermitida(id, empresasPermitidas, usuarioId)
    if (registro.fecha_anulacion) throw new ConflictError("La carta ya está anulada")
    const motivo = String(entrada?.motivo ?? "").trim()
    if (motivo.length < 5) throw new ValidationError("Indica el motivo de la anulación")
    await registro.update({ fecha_anulacion: hoyChile(), motivo_anulacion: motivo, usuario_anulo_id: usuarioId })
    return resumenCarta(registro)
}

module.exports = { prepararCarta, borradorCarta, generarCarta, documentoCarta, registrarEntrega, anularCarta, plazoDeLaCarta, cotizacionesDelMesAnterior }
