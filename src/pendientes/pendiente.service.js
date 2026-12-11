// Pendientes: todo lo que espera firma o aprobación en las empresas del usuario. Ver «Módulo Pendientes» en el SPEC.
const { Op } = require("sequelize")
const {
    ContratoTrabajo, ContratoAnexo, Asistencia, AsistenciaCorreccion, VariablePeriodo, ResumenAsistencia, Liquidacion, Finiquito,
    PeriodoRemuneracion, Trabajador, Persona, Empresa, ConceptoRemuneracion, UsuarioEmpresaRol, Rol, Vacacion, LicenciaMedica, CartaAviso
} = require("../shared/associations.js")
const { PERMISOS, ROLES_ASIGNABLES } = require("../shared/permisos.js")
const armar = require("./armar_pendientes.js")
const { Feriado } = require("../calendario/feriado.model.js")

const PERSONA = { model: Persona, attributes: ["nombres", "apellido_paterno", "apellido_materno"] }
const EMPRESA = { model: Empresa, attributes: ["razon_social", "nombre_fantasia"] }

// El trabajador (con su nombre y su empresa), filtrado por las empresas que el usuario puede ver.
function trabajadorDe(empresas) {
    return { model: Trabajador, attributes: ["id", "empresa_id"], where: { empresa_id: { [Op.in]: empresas } }, required: true, include: [PERSONA, EMPRESA] }
}

function periodoAbiertoDe(empresas) {
    return { model: PeriodoRemuneracion, attributes: ["id", "empresa_id", "mes", "anio"], where: { empresa_id: { [Op.in]: empresas }, estado: "abierto" }, required: true }
}

// Las marcas de un mes cuyo periodo ya está cerrado no se pueden aprobar: no se muestran.
async function mesesCerrados(empresas) {
    const periodos = await PeriodoRemuneracion.findAll({ where: { empresa_id: { [Op.in]: empresas }, estado: "cerrado" }, attributes: ["empresa_id", "mes", "anio"] })
    return new Set(periodos.map((p) => `${p.empresa_id}-${p.anio}-${String(p.mes).padStart(2, "0")}`))
}

// Liquidaciones de periodos abiertos cuyo saldo de pago en exceso cambió después del cálculo.
async function saldosDesactualizados(empresas) {
    const { saldoDesactualizado, relacionDesactualizada } = require("../remuneraciones/liquidacion.service.js")
    const liquidaciones = await Liquidacion.findAll({
        where: { vigente: true },
        attributes: ["id", "trabajador_id", "estado", "detalle_calculo"],
        include: [periodoAbiertoDe(empresas), trabajadorDe(empresas)]
    })
    const resultado = []
    for (const liquidacion of liquidaciones) {
        const saldo = await saldoDesactualizado(liquidacion, liquidacion.PeriodoRemuneracion)
        if (saldo.desactualizado) {
            resultado.push({ liquidacion, saldo })
        } else if ((await relacionDesactualizada(liquidacion, liquidacion.PeriodoRemuneracion)).desactualizada) {
            resultado.push({ liquidacion, relacion: true })
        }
    }
    return resultado
}

// Finiquitos calculados o emitidos (mes del término abierto) cuyo saldo de pago en exceso ya no coincide con la liquidación.
async function finiquitosDesactualizados(empresas) {
    const { estadoSaldoFiniquito } = require("../remuneraciones/finiquito.service.js")
    const finiquitos = await Finiquito.findAll({
        where: { estado: { [Op.in]: ["calculado", "emitido"] } },
        include: [{ ...trabajadorDe(empresas), attributes: ["id", "empresa_id", "fecha_termino"] }]
    })
    const resultado = []
    for (const finiquito of finiquitos) {
        const saldo = await estadoSaldoFiniquito(finiquito, finiquito.Trabajador)
        if (saldo.desactualizado && saldo.periodoAbierto) {
            resultado.push({ finiquito, saldo })
        }
    }
    return resultado
}

// Plazos fijos vencidos con la relación vigente y sin anexo pendiente de renovación o conversión.
async function plazosVencidos(empresas) {
    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
    const contratos = await ContratoTrabajo.findAll({
        where: { estado: "vigente", tipo_contrato: "plazo_fijo", fecha_termino: { [Op.lt]: hoy } },
        include: [{ ...trabajadorDe(empresas), attributes: ["id", "empresa_id", "fecha_termino", "estado"] }]
    })
    const abiertos = contratos.filter((c) => c.Trabajador.estado !== "postulante"
        && (c.Trabajador.fecha_termino === null || c.Trabajador.fecha_termino > c.fecha_termino))
    if (abiertos.length === 0) {
        return []
    }
    const conAnexo = new Set((await ContratoAnexo.findAll({
        where: { contrato_id: abiertos.map((c) => c.id), estado_firma: "pendiente", campo_modificado: ["fecha_termino", "tipo_contrato"] },
        attributes: ["contrato_id"]
    })).map((a) => a.contrato_id))
    return abiertos.filter((c) => !conAnexo.has(c.id))
}

// Paquete BE: avisos de plazos por vencer, con los días de anticipación de cada empresa (dias_aviso_plazos).
async function avisosDePlazos(empresas) {
    const plazos = require("./plazos.js")
    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
    const diasDe = new Map((await Empresa.findAll({ where: { id: empresas }, attributes: ["id", "dias_aviso_plazos"] }))
        .map((e) => [e.id, e.dias_aviso_plazos ?? 5]))
    const maximo = Math.max(0, ...diasDe.values())
    const tope = plazos.sumarDias(hoy, maximo)
    const enAviso = (trabajador, fecha) => plazos.dentroDelAviso(hoy, String(fecha).slice(0, 10), diasDe.get(trabajador.empresa_id) ?? 5)
    const sigueVigente = (trabajador, fecha) => trabajador.estado !== "postulante" && (trabajador.fecha_termino === null || trabajador.fecha_termino > String(fecha).slice(0, 10))
    const conDatos = { ...trabajadorDe(empresas), attributes: ["id", "empresa_id", "fecha_termino", "estado"] }

    const [contratos, licencias, vacaciones, terminados] = await Promise.all([
        ContratoTrabajo.findAll({ where: { estado: "vigente", tipo_contrato: "plazo_fijo", fecha_termino: { [Op.between]: [hoy, tope] } }, include: [conDatos] }),
        LicenciaMedica.findAll({ where: { fecha_termino: { [Op.gte]: hoy } }, include: [conDatos] }),
        Vacacion.findAll({ where: { estado: "aprobada", hasta: { [Op.gte]: hoy } }, include: [conDatos] }),
        Trabajador.findAll({
            where: { empresa_id: { [Op.in]: empresas }, fecha_termino: { [Op.between]: [plazos.sumarDias(hoy, -plazos.DIAS_ATRAS_FINIQUITO), tope] } },
            attributes: ["id", "empresa_id", "fecha_termino", "estado", "causal_termino"],
            include: [PERSONA, EMPRESA, { model: Finiquito, attributes: ["estado"], required: false },
                { model: CartaAviso, attributes: ["id", "fecha_carta", "medio", "fecha_entrega", "fecha_copia_inspeccion"], where: { fecha_anulacion: null }, required: false }]
        })
    ])

    // Plazos fijos: sin término registrado ni anexo de renovación o conversión pendiente.
    const porVencer = contratos.filter((c) => sigueVigente(c.Trabajador, c.fecha_termino) && enAviso(c.Trabajador, c.fecha_termino))
    const anexos = porVencer.length === 0 ? [] : await ContratoAnexo.findAll({
        where: { contrato_id: porVencer.map((c) => c.id), campo_modificado: ["fecha_termino", "tipo_contrato"] },
        attributes: ["contrato_id", "campo_modificado", "estado_firma"]
    })
    const conPendiente = new Set(anexos.filter((a) => a.estado_firma === "pendiente").map((a) => a.contrato_id))
    const renovaciones = (id) => anexos.filter((a) => a.contrato_id === id && a.campo_modificado === "fecha_termino" && a.estado_firma !== "pendiente").length

    // Licencias y vacaciones: solo el fin del último tramo seguido, si la relación sigue después de ese día.
    const licenciasFinales = plazos.soloFinales(licencias)
        .filter((l) => enAviso(l.Trabajador, l.fecha_termino) && sigueVigente(l.Trabajador, l.fecha_termino))
    const vacacionesFinales = plazos.soloFinales(vacaciones, "desde", "hasta")
        .filter((v) => enAviso(v.Trabajador, v.hasta) && sigueVigente(v.Trabajador, v.hasta))

    // Finiquitos: 10 días hábiles desde el término, mientras no se registre el pago.
    const porPagar = terminados.filter((t) => t.estado !== "postulante" && t.Finiquito?.estado !== "pagado")
    const avisosFiniquito = []
    if (porPagar.length > 0) {
        const desde = porPagar.map((t) => t.fecha_termino).sort()[0]
        const feriados = await Feriado.findAll({ where: { fecha: { [Op.between]: [desde, plazos.sumarDias(tope, 30)] }, alcance: "nacional" }, attributes: ["fecha"] })
        const nacionales = new Set(feriados.map((f) => String(f.fecha).slice(0, 10)))
        for (const t of porPagar) {
            const plazo = plazos.plazoFiniquito(t.fecha_termino, nacionales)
            if (plazo <= plazos.sumarDias(hoy, diasDe.get(t.empresa_id) ?? 5)) {
                avisosFiniquito.push(armar.deFiniquitoPorPagar(t, plazo, hoy, t.Finiquito?.estado ?? "sin"))
            }
        }
    }

    // Paquete BF: carta de aviso de término (art. 162) sin generar, sin entregar o sin copia a la Inspección.
    const { CAUSALES_CARTA } = require("../remuneraciones/armar_carta_aviso.js")
    const { plazoDeLaCarta } = require("../remuneraciones/carta_aviso.service.js")
    const avisosCarta = []
    for (const t of terminados) {
        if (t.estado === "postulante" || !CAUSALES_CARTA[t.causal_termino]) continue
        const cartaVigente = t.CartasAviso?.[0] ?? null
        const completa = cartaVigente && cartaVigente.fecha_copia_inspeccion && (cartaVigente.medio !== "personal" || cartaVigente.fecha_entrega)
        if (completa) continue
        const plazo = await plazoDeLaCarta(t.fecha_termino, t.causal_termino)
        if (plazo <= plazos.sumarDias(hoy, diasDe.get(t.empresa_id) ?? 5)) {
            avisosCarta.push(armar.deCartaAviso(t, plazo, hoy, cartaVigente))
        }
    }

    return [
        ...avisosCarta,
        ...porVencer.filter((c) => !conPendiente.has(c.id)).map((c) => armar.dePlazoPorVencer(c, hoy, renovaciones(c.id))),
        ...licenciasFinales.map((l) => armar.deLicenciaPorTerminar(l, hoy)),
        ...vacacionesFinales.map((v) => armar.deVacacionPorTerminar(v, hoy)),
        ...avisosFiniquito
    ]
}

// Paquete BO: relaciones vigentes (o por empezar) cuya jornada por turnos no tiene día 1 del ciclo en la fecha de hoy
// (o de ingreso). Solo se revisan las empresas con alguna jornada por ciclo sin fecha de referencia.
async function sinProgramacion(empresas) {
    const { Jornada } = require("../shared/associations.js")
    const { TIPOS_CON_CICLO, jornadaEn } = require("../asistencia/libro_asistencia.js")
    const { tramosDeJornada } = require("../asistencia/libro_asistencia.service.js")
    const { contratoDeLaRelacion } = require("../contratos/contrato_relacion.js")
    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
    const conJornadaSinFecha = [...new Set((await Jornada.findAll({
        where: { empresa_id: { [Op.in]: empresas }, tipo: TIPOS_CON_CICLO, inicio_ciclo: null }, attributes: ["empresa_id"]
    })).map((j) => j.empresa_id))]
    if (conJornadaSinFecha.length === 0) {
        return []
    }
    const trabajadores = await Trabajador.findAll({
        where: { empresa_id: { [Op.in]: conJornadaSinFecha }, estado: { [Op.ne]: "postulante" }, [Op.or]: [{ fecha_termino: null }, { fecha_termino: { [Op.gte]: hoy } }] },
        attributes: ["id", "empresa_id", "fecha_ingreso"],
        include: [PERSONA, EMPRESA]
    })
    const resultado = []
    for (const trabajador of trabajadores) {
        const contrato = await contratoDeLaRelacion(ContratoTrabajo, trabajador.id)
        if (!contrato) continue
        const fecha = trabajador.fecha_ingreso > hoy ? trabajador.fecha_ingreso : hoy
        const jornada = jornadaEn(await tramosDeJornada(contrato), fecha)
        if (jornada && TIPOS_CON_CICLO.includes(jornada.tipo) && !jornada.inicio_ciclo) {
            resultado.push(armar.deSinProgramacion(trabajador, jornada.nombre, fecha))
        }
    }
    return resultado
}

async function rolesPorEmpresa(usuarioId) {
    const vinculos = await UsuarioEmpresaRol.findAll({
        where: { usuario_id: usuarioId, estado: "activo" },
        include: [{ model: Rol, attributes: ["codigo"], where: { codigo: ROLES_ASIGNABLES }, required: true }]
    })
    return Object.fromEntries(vinculos.map((vinculo) => [vinculo.empresa_id, vinculo.Rol.codigo]))
}

async function listarPendientes(usuario, empresasPermitidas) {
    const empresas = [...new Set(empresasPermitidas ?? [])]
    if (empresas.length === 0) {
        return { items: [], total: 0, accionables: 0 }
    }

    const [contratos, anexos, marcas, correcciones, variables, resumenes, cerrados, roles, saldos, finiquitos, vencidos, vacaciones, avisos, turnosSinProgramacion, personalizados] = await Promise.all([
        ContratoTrabajo.findAll({ where: { estado_firma: "pendiente", estado: "vigente" }, include: [trabajadorDe(empresas)] }),
        ContratoAnexo.findAll({
            where: { estado_firma: "pendiente" },
            include: [{ model: ContratoTrabajo, attributes: ["id"], where: { estado: { [Op.ne]: "anulado" } }, required: true, include: [trabajadorDe(empresas)] }]
        }),
        Asistencia.findAll({ where: { estado_aprobacion: "pendiente" }, include: [trabajadorDe(empresas)] }),
        AsistenciaCorreccion.findAll({
            where: { estado_aprobacion: "pendiente" },
            include: [{ model: Asistencia, attributes: ["id", "fecha"], required: true, include: [trabajadorDe(empresas)] }]
        }),
        VariablePeriodo.findAll({
            where: { estado: "pendiente" },
            include: [periodoAbiertoDe(empresas), trabajadorDe(empresas), { model: ConceptoRemuneracion, attributes: ["nombre"] }]
        }),
        ResumenAsistencia.findAll({ where: { estado: "pendiente" }, include: [periodoAbiertoDe(empresas), trabajadorDe(empresas)] }),
        mesesCerrados(empresas),
        rolesPorEmpresa(usuario.id),
        saldosDesactualizados(empresas),
        finiquitosDesactualizados(empresas),
        plazosVencidos(empresas),
        Vacacion.findAll({ where: { estado: "pendiente" }, include: [trabajadorDe(empresas)] }),
        avisosDePlazos(empresas),
        sinProgramacion(empresas),
        require("../shared/associations.js").AnexoPersonalizado.findAll({
            where: { estado: "pendiente" },
            include: [{ model: ContratoTrabajo, attributes: ["id"], where: { estado: "vigente" }, required: true, include: [trabajadorDe(empresas)] }]
        })
    ])

    const marcasAbiertas = marcas.filter((marca) => !cerrados.has(`${marca.Trabajador.empresa_id}-${String(marca.fecha).slice(0, 7)}`))

    const items = armar.ordenar([
        ...contratos.map(armar.deContrato),
        ...anexos.map(armar.deAnexo),
        ...marcasAbiertas.map(armar.deMarca),
        ...correcciones.map(armar.deCorreccion),
        ...variables.map(armar.deVariable),
        ...resumenes.map(armar.deResumen),
        ...saldos.map(({ liquidacion, saldo, relacion }) => relacion ? armar.deRelacion(liquidacion) : armar.deSaldo(liquidacion, saldo)),
        ...finiquitos.map(({ finiquito, saldo }) => armar.deFiniquitoSaldo(finiquito, saldo)),
        ...vencidos.map(armar.dePlazoVencido),
        ...vacaciones.map(armar.deVacacion),
        ...avisos,
        ...turnosSinProgramacion,
        ...personalizados.map(armar.deAnexoPersonalizado)
    ]).map((item) => ({ ...item, puede_actuar: armar.puedeActuar(item, roles, PERMISOS) }))

    return { items, total: items.length, accionables: items.filter((item) => item.puede_actuar).length, avisos: items.filter((item) => item.aviso).length }
}

module.exports = { listarPendientes }
