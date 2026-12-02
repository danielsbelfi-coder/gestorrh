// Paquete AY: sección Informes (ausentismo y saldos de vacaciones). Ver «Paquete AY» en el SPEC.
// Permiso CALCULAR_LIQUIDACION (ADMIN, JEFE_RRHH, RRHH). El rol privado y el acceso por centro filtran solos.
const { Op } = require("sequelize")
const { PeriodoRemuneracion, ResumenAsistencia, Trabajador, Persona, CentroCosto, CentroCostoTrabajador } = require("../shared/associations.js")
const { NotFoundError, ValidationError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { esFechaValida } = require("../shared/fechas.js")
const { crearXlsx } = require("../shared/xlsx_minimo.js")
const { centrosDelPeriodo } = require("../empresas/centro_costo.service.js")
const { centroEnFecha } = require("../empresas/centros_costo.js")
const { mesesDelRango } = require("../remuneraciones/informe_costo.js")
const { diasConRelacion, armarAusentismo, filaSaldoVacaciones } = require("./informes.js")
const { compararPeriodos } = require("./comparacion.js")

const claveMes = (anio, mes) => `${anio}-${String(mes).padStart(2, "0")}`
const nombreDe = (p) => (p ? `${p.nombres} ${p.apellido_paterno} ${p.apellido_materno ?? ""}`.trim() : "")
const rutDe = (p) => (p ? `${p.rut}-${p.dv}` : "")
const nombreCentro = (c) => (c ? `${c.codigo} · ${c.nombre}` : "Sin centro de costo")
const hoyChile = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())

async function exigirEmpresaInforme(empresa_id, empresasPermitidas, usuarioId) {
    const empresaId = Number(empresa_id)
    if (!Number.isInteger(empresaId) || !empresasPermitidas.includes(empresaId)) {
        throw new NotFoundError("Empresa no encontrada")
    }
    await exigirRol(usuarioId, empresaId, PERMISOS.CALCULAR_LIQUIDACION)
    return empresaId
}

// ---------- Ausentismo ----------

async function informeAusentismo({ empresa_id, desde, hasta }, empresasPermitidas, usuarioId) {
    const empresaId = await exigirEmpresaInforme(empresa_id, empresasPermitidas, usuarioId)
    const { meses, error } = mesesDelRango(desde, hasta)
    if (error) {
        throw new ValidationError(error)
    }
    const periodos = (await PeriodoRemuneracion.findAll({ where: { empresa_id: empresaId } })).filter((p) => meses.includes(claveMes(p.anio, p.mes)))
    const resumenes = periodos.length === 0 ? [] : await ResumenAsistencia.findAll({
        where: { periodo_id: { [Op.in]: periodos.map((p) => p.id) } },
        include: [{ model: Trabajador, attributes: ["id", "fecha_ingreso", "fecha_termino"], include: [{ model: Persona, attributes: ["nombres", "apellido_paterno", "apellido_materno", "rut", "dv"] }] }]
    })
    const filas = []
    let sinAprobar = 0
    for (const periodo of periodos) {
        const delPeriodo = resumenes.filter((r) => r.periodo_id === periodo.id)
        const centros = await centrosDelPeriodo(periodo, delPeriodo.map((r) => r.trabajador_id))
        for (const r of delPeriodo) {
            if (r.estado !== "aprobado") sinAprobar += 1
            filas.push({
                mes: claveMes(periodo.anio, periodo.mes),
                trabajador_id: r.trabajador_id,
                rut: rutDe(r.Trabajador?.Persona),
                nombre: nombreDe(r.Trabajador?.Persona),
                centro: centros.get(r.trabajador_id) ?? null,
                dias: diasConRelacion(periodo.anio, periodo.mes, r.Trabajador?.fecha_ingreso, r.Trabajador?.fecha_termino),
                inasistencia: Number(r.dias_inasistencia ?? 0),
                licencia: Number(r.dias_licencia_medica ?? 0),
                permiso: Number(r.dias_permiso_sin_goce ?? 0),
                vacaciones: Number(r.dias_vacaciones ?? 0),
                minutosAtraso: Number(r.minutos_atraso ?? 0),
                estado: r.estado
            })
        }
    }
    const avisos = []
    const faltan = meses.filter((m) => !periodos.some((p) => claveMes(p.anio, p.mes) === m))
    if (faltan.length > 0) avisos.push(`Sin periodo abierto: ${faltan.join(", ")}`)
    if (sinAprobar > 0) avisos.push(`Incluye ${sinAprobar} resumen(es) de asistencia sin aprobar: pueden cambiar`)
    return { ...armarAusentismo({ meses, filas }), detalle: filas.sort((a, b) => a.mes.localeCompare(b.mes) || a.nombre.localeCompare(b.nombre)), avisos }
}

async function excelAusentismo(consulta, empresasPermitidas, usuarioId) {
    const informe = await informeAusentismo(consulta, empresasPermitidas, usuarioId)
    const encabezado = ["Días con relación", "Inasistencias", "Licencias", "Permisos sin goce", "Días perdidos", "Tasa %", "Vacaciones", "Minutos de atraso"]
    const valores = (c) => [c.dias, c.inasistencia, c.licencia, c.permiso, c.perdidos, c.tasa, c.vacaciones, c.minutosAtraso]
    const porCentro = [["Centro de costo", "Mes", ...encabezado]]
    for (const c of informe.centros) {
        for (const m of informe.meses) porCentro.push([c.codigo ? `${c.codigo} · ${c.nombre}` : c.nombre, m, ...valores(c.porMes[m])])
        porCentro.push([c.codigo ? `${c.codigo} · ${c.nombre}` : c.nombre, "Total", ...valores(c.total)])
    }
    porCentro.push(["Total", "Rango", ...valores(informe.total)])
    const detalle = [["Mes", "Centro de costo", "RUT", "Nombre", ...encabezado, "Resumen"]]
    for (const f of informe.detalle) {
        const perdidos = f.inasistencia + f.licencia + f.permiso
        detalle.push([f.mes, nombreCentro(f.centro), f.rut, f.nombre, f.dias, f.inasistencia, f.licencia, f.permiso, perdidos, f.dias ? Math.round(perdidos / f.dias * 1000) / 10 : 0, f.vacaciones, f.minutosAtraso, f.estado === "aprobado" ? "Aprobado" : "Sin aprobar"])
    }
    const hojas = [
        { nombre: "Por centro y mes", filas: porCentro, anchos: [30, 9, 10, 11, 9, 11, 10, 8, 10, 10] },
        { nombre: "Detalle por trabajador", filas: detalle, anchos: [9, 30, 13, 30, 10, 11, 9, 11, 10, 8, 10, 10, 12] }
    ]
    if (informe.avisos.length) hojas.push({ nombre: "Avisos", filas: [["Aviso"], ...informe.avisos.map((a) => [a])], anchos: [90] })
    return { archivo: await crearXlsx(hojas), nombre: `ausentismo-${informe.meses[0]}-a-${informe.meses[informe.meses.length - 1]}.xlsx` }
}

// ---------- Saldos de vacaciones ----------

// A una fecha (por defecto hoy): trabajadores con relación vigente en esa fecha.
async function informeVacaciones({ empresa_id, fecha }, empresasPermitidas, usuarioId) {
    const empresaId = await exigirEmpresaInforme(empresa_id, empresasPermitidas, usuarioId)
    const aFecha = fecha ? String(fecha) : hoyChile()
    if (!esFechaValida(aFecha)) {
        throw new ValidationError("Fecha inválida (AAAA-MM-DD)")
    }
    const { saldoDe, saldoAdicionalesDe } = require("../asistencia/vacacion.service.js")
    const { saldoCompensacionDe } = require("../asistencia/compensacion_he.service.js")
    const trabajadores = await Trabajador.findAll({
        where: {
            empresa_id: empresaId,
            estado: { [Op.ne]: "postulante" },
            fecha_ingreso: { [Op.lte]: aFecha },
            [Op.or]: [{ fecha_termino: null }, { fecha_termino: { [Op.gte]: aFecha } }]
        },
        include: [{ model: Persona, attributes: ["nombres", "apellido_paterno", "apellido_materno", "rut", "dv"] }]
    })
    const historial = trabajadores.length === 0 ? [] : await CentroCostoTrabajador.findAll({ where: { trabajador_id: { [Op.in]: trabajadores.map((t) => t.id) } } })
    const centros = new Map((await CentroCosto.findAll({ where: { empresa_id: empresaId } })).map((c) => [c.id, { id: c.id, codigo: c.codigo, nombre: c.nombre }]))
    const filas = []
    for (const t of trabajadores) {
        const feriado = await saldoDe(t, { aFecha })
        const adicionales = await saldoAdicionalesDe(t, { aFecha })
        const compensacion = await saldoCompensacionDe(t, aFecha)
        const centroId = centroEnFecha(historial.filter((h) => h.trabajador_id === t.id), aFecha)
        filas.push({
            trabajador_id: t.id,
            rut: rutDe(t.Persona),
            nombre: nombreDe(t.Persona),
            fecha_ingreso: t.fecha_ingreso,
            centro: centroId === null ? null : centros.get(centroId) ?? null,
            ...filaSaldoVacaciones({ feriado, adicionales, compensacion })
        })
    }
    filas.sort((a, b) => a.nombre.localeCompare(b.nombre))
    const totales = {
        trabajadores: filas.length,
        disponible: Math.round(filas.reduce((s, f) => s + f.disponible, 0) * 100) / 100,
        proporcional: Math.round(filas.reduce((s, f) => s + f.proporcional, 0) * 100) / 100,
        adicionales: Math.round(filas.reduce((s, f) => s + (f.adicionales ?? 0), 0) * 100) / 100,
        conAvisos: filas.filter((f) => f.avisos.length > 0).length
    }
    return { fecha: aFecha, filas, totales }
}

async function excelVacaciones(consulta, empresasPermitidas, usuarioId) {
    const informe = await informeVacaciones(consulta, empresasPermitidas, usuarioId)
    const filas = [["RUT", "Nombre", "Centro de costo", "Ingreso", "Días ganados (períodos cumplidos)", "Días tomados", "Disponibles", "Proporcional en curso", "Anticipados", "Períodos con saldo", "Adicionales D.S. 48 disponibles", "Horas por compensación de horas extra", "Avisos"]]
    for (const f of informe.filas) {
        filas.push([f.rut, f.nombre, nombreCentro(f.centro), String(f.fecha_ingreso ?? ""), f.ganados, f.tomados, f.disponible, f.proporcional, f.anticipados, f.periodosConSaldo,
            f.adicionales ?? "", Math.round(f.compensacionMinutos / 60 * 100) / 100, f.avisos.join(" | ")])
    }
    return { archivo: await crearXlsx([{ nombre: "Saldos de vacaciones", filas, anchos: [13, 30, 28, 11, 12, 10, 10, 12, 10, 10, 12, 12, 70] }]), nombre: `saldos-vacaciones-${informe.fecha}.xlsx` }
}

// ---------- Paquete AZ: comparación entre periodos ----------

async function liquidacionesParaComparar(periodo) {
    const { Liquidacion, LiquidacionLinea } = require("../shared/associations.js")
    const liquidaciones = await Liquidacion.findAll({
        where: { periodo_id: periodo.id, vigente: true },
        include: [{ model: Trabajador, attributes: ["id"], include: [{ model: Persona, attributes: ["nombres", "apellido_paterno", "apellido_materno", "rut", "dv"] }] }]
    })
    const lineas = liquidaciones.length === 0 ? [] : await LiquidacionLinea.findAll({
        where: { liquidacion_id: { [Op.in]: liquidaciones.map((l) => l.id) } },
        attributes: ["liquidacion_id", "codigo", "nombre", "tipo", "monto"]
    })
    const centros = await centrosDelPeriodo(periodo, liquidaciones.map((l) => l.trabajador_id))
    return liquidaciones.map((l) => {
        const propias = lineas.filter((x) => x.liquidacion_id === l.id).map((x) => ({ codigo: x.codigo, nombre: x.nombre, tipo: x.tipo, monto: Number(x.monto ?? 0) }))
        return {
            trabajador_id: l.trabajador_id,
            rut: rutDe(l.Trabajador?.Persona),
            nombre: nombreDe(l.Trabajador?.Persona),
            centro: centros.get(l.trabajador_id) ?? null,
            haberes: Number(l.total_haberes ?? 0),
            descuentos: Number(l.total_descuentos ?? 0),
            liquido: Number(l.liquido_a_pagar ?? 0),
            aportes: propias.filter((x) => x.tipo === "aporte_empleador").reduce((s, x) => s + x.monto, 0),
            estado: l.estado,
            lineas: propias
        }
    })
}

// actual_id: periodo a revisar; anterior_id: con qué se compara (por defecto, el mes anterior de la misma empresa).
async function informeComparacion({ actual_id, anterior_id }, empresasPermitidas, usuarioId) {
    const actual = /^[1-9]\d*$/.test(String(actual_id)) ? await PeriodoRemuneracion.findByPk(actual_id) : null
    if (actual === null || !empresasPermitidas.includes(actual.empresa_id)) {
        throw new NotFoundError("Periodo no encontrado")
    }
    await exigirEmpresaInforme(actual.empresa_id, empresasPermitidas, usuarioId)
    let anterior
    if (anterior_id) {
        anterior = /^[1-9]\d*$/.test(String(anterior_id)) ? await PeriodoRemuneracion.findByPk(anterior_id) : null
        if (anterior === null || anterior.empresa_id !== actual.empresa_id) {
            throw new NotFoundError("Periodo anterior no encontrado")
        }
    } else {
        const mes = actual.mes === 1 ? 12 : actual.mes - 1
        const anio = actual.mes === 1 ? actual.anio - 1 : actual.anio
        anterior = await PeriodoRemuneracion.findOne({ where: { empresa_id: actual.empresa_id, anio, mes } })
        if (anterior === null) {
            throw new NotFoundError(`No existe el periodo ${String(mes).padStart(2, "0")}-${anio} para comparar`)
        }
    }
    const [deAnterior, deActual] = await Promise.all([liquidacionesParaComparar(anterior), liquidacionesParaComparar(actual)])
    const avisos = []
    const sinEmitir = [...deAnterior, ...deActual].filter((l) => l.estado !== "emitida").length
    if (sinEmitir > 0) avisos.push(`Incluye ${sinEmitir} liquidación(es) calculada(s) sin emitir: pueden cambiar`)
    const periodo = (p) => ({ id: p.id, anio: p.anio, mes: p.mes, estado: p.estado })
    return { anterior: periodo(anterior), actual: periodo(actual), ...compararPeriodos({ anterior: deAnterior, actual: deActual }), avisos }
}

async function excelComparacion(consulta, empresasPermitidas, usuarioId) {
    const r = await informeComparacion(consulta, empresasPermitidas, usuarioId)
    const mes = (p) => `${String(p.mes).padStart(2, "0")}-${p.anio}`
    const A = mes(r.anterior)
    const B = mes(r.actual)
    const trabajadores = [["RUT", "Nombre", "Centro de costo", `Haberes ${A}`, `Haberes ${B}`, "Dif. haberes", `Líquido ${A}`, `Líquido ${B}`, "Dif. líquido", `Costo ${A}`, `Costo ${B}`, "Dif. costo", "Motivos"]]
    for (const t of r.trabajadores) {
        trabajadores.push([t.rut, t.nombre, nombreCentro(t.centro), t.anterior.haberes, t.actual.haberes, t.diferencia.haberes, t.anterior.liquido, t.actual.liquido, t.diferencia.liquido, t.anterior.costo, t.actual.costo, t.diferencia.costo, t.motivos.join(" | ")])
    }
    const TIPOS = { haber: "Haber", descuento: "Descuento", aporte_empleador: "Aporte del empleador" }
    const conceptos = [["Tipo", "Código", "Concepto", A, B, "Diferencia"]]
    for (const c of r.conceptos) conceptos.push([TIPOS[c.tipo] ?? c.tipo, c.codigo, c.nombre, c.anterior, c.actual, c.diferencia])
    const hojas = [
        { nombre: "Por trabajador", filas: trabajadores, anchos: [13, 30, 26, 12, 12, 12, 12, 12, 12, 12, 12, 12, 70] },
        { nombre: "Por concepto", filas: conceptos, anchos: [20, 18, 36, 14, 14, 14] }
    ]
    if (r.avisos.length) hojas.push({ nombre: "Avisos", filas: [["Aviso"], ...r.avisos.map((a) => [a])], anchos: [90] })
    return { archivo: await crearXlsx(hojas), nombre: `comparacion-${r.anterior.anio}-${String(r.anterior.mes).padStart(2, "0")}-vs-${r.actual.anio}-${String(r.actual.mes).padStart(2, "0")}.xlsx` }
}

// ---------- Paquete BA: auditoría ----------
// Registro de auditoría (desde que existe) + historial anterior que ya guardaba el sistema: liquidaciones y finiquitos
// eliminados, reaperturas de periodo y firmas y anulaciones de anexos. El historial anterior solo se agrega hasta el
// primer registro de auditoría de la empresa (después, esas acciones ya están en el registro).

const MAXIMO_AUDITORIA = 3000

async function informeAuditoria({ empresa_id, desde, hasta, usuario_id, trabajador_id, texto }, empresasPermitidas, usuarioId) {
    const empresaId = Number(empresa_id)
    if (!Number.isInteger(empresaId) || !empresasPermitidas.includes(empresaId)) {
        throw new NotFoundError("Empresa no encontrada")
    }
    await exigirRol(usuarioId, empresaId, PERMISOS.VER_AUDITORIA)
    for (const fecha of [desde, hasta]) {
        if (fecha && !esFechaValida(String(fecha))) throw new ValidationError("Fechas inválidas (AAAA-MM-DD)")
    }
    const { Auditoria, Usuario, LiquidacionEliminada, FiniquitoEliminado, PeriodoReapertura, ContratoAnexo, ContratoTrabajo } = require("../shared/associations.js")
    const inicio = desde ? new Date(`${desde}T00:00:00-03:00`) : new Date("2000-01-01T00:00:00Z")
    const fin = hasta ? new Date(`${hasta}T23:59:59.999-03:00`) : new Date("2999-01-01T00:00:00Z")
    const enRango = { [Op.between]: [inicio, fin] }

    const registros = await Auditoria.findAll({ where: { empresa_id: empresaId, createdAt: enRango }, order: [["createdAt", "DESC"]], limit: MAXIMO_AUDITORIA + 1 })
    const primero = await Auditoria.min("createdAt", { where: { empresa_id: empresaId } })
    const corte = primero ? new Date(primero) : null
    const antesDelRegistro = (fecha) => fecha && (!corte || new Date(fecha) < corte) && new Date(fecha) >= inicio && new Date(fecha) <= fin

    const eventos = registros.map((r) => ({ fecha: r.createdAt, usuario_id: r.usuario_id, accion: r.accion, entidad: r.entidad, entidad_id: r.entidad_id, trabajador_id: r.trabajador_id, motivo: r.motivo, ruta: `${r.metodo} ${r.ruta}`, origen: "registro" }))

    // Historial anterior.
    const trabajadoresEmpresa = await Trabajador.findAll({ where: { empresa_id: empresaId }, attributes: ["id"] })
    const idsTrabajadores = trabajadoresEmpresa.map((t) => t.id)
    if (idsTrabajadores.length > 0) {
        for (const l of await LiquidacionEliminada.findAll({ where: { trabajador_id: { [Op.in]: idsTrabajadores } } })) {
            if (antesDelRegistro(l.createdAt)) eventos.push({ fecha: l.createdAt, usuario_id: l.usuario_id, accion: "Eliminar: liquidación", entidad: "Liquidación", entidad_id: null, trabajador_id: l.trabajador_id, motivo: l.motivo, ruta: "", origen: "historial" })
        }
        for (const f of await FiniquitoEliminado.findAll({ where: { trabajador_id: { [Op.in]: idsTrabajadores } } })) {
            if (antesDelRegistro(f.createdAt)) eventos.push({ fecha: f.createdAt, usuario_id: f.usuario_id, accion: f.quito_termino ? "Quitar el término: finiquito" : "Eliminar: finiquito", entidad: "Finiquito", entidad_id: f.finiquito_id, trabajador_id: f.trabajador_id, motivo: f.motivo, ruta: "", origen: "historial" })
        }
        const contratos = await ContratoTrabajo.findAll({ where: { trabajador_id: { [Op.in]: idsTrabajadores } }, attributes: ["id", "trabajador_id"] })
        const trabajadorDelContrato = new Map(contratos.map((c) => [c.id, c.trabajador_id]))
        if (contratos.length > 0) {
            for (const a of await ContratoAnexo.unscoped().findAll({ where: { contrato_id: { [Op.in]: contratos.map((c) => c.id) } } })) {
                const trabajador = trabajadorDelContrato.get(a.contrato_id)
                if (a.estado_firma === "firmado" && a.usuario_firmo_id && antesDelRegistro(a.updatedAt) && !a.fecha_anulacion) {
                    eventos.push({ fecha: a.updatedAt, usuario_id: a.usuario_firmo_id, accion: "Firmar: anexo", entidad: "Anexo", entidad_id: a.id, trabajador_id: trabajador, motivo: null, ruta: "", origen: "historial" })
                }
                if (a.fecha_anulacion && antesDelRegistro(`${a.fecha_anulacion}T12:00:00-03:00`)) {
                    eventos.push({ fecha: new Date(`${a.fecha_anulacion}T12:00:00-03:00`), usuario_id: a.usuario_anulo_id, accion: "Anular: anexo", entidad: "Anexo", entidad_id: a.id, trabajador_id: trabajador, motivo: a.motivo_anulacion, ruta: "", origen: "historial" })
                }
            }
        }
    }
    const periodos = await PeriodoRemuneracion.findAll({ where: { empresa_id: empresaId }, attributes: ["id"] })
    if (periodos.length > 0) {
        for (const r of await PeriodoReapertura.findAll({ where: { periodo_id: { [Op.in]: periodos.map((p) => p.id) } } })) {
            if (antesDelRegistro(r.createdAt)) eventos.push({ fecha: r.createdAt, usuario_id: r.usuario_id, accion: "Reabrir: periodo", entidad: "Periodo", entidad_id: r.periodo_id, trabajador_id: null, motivo: r.motivo, ruta: "", origen: "historial" })
        }
    }

    // Nombres de usuarios y trabajadores.
    const usuarios = new Map((await Usuario.findAll({ where: { id: { [Op.in]: [...new Set(eventos.map((e) => e.usuario_id).filter(Boolean))] } }, attributes: ["id", "nombre", "email"] })).map((u) => [u.id, u]))
    const conTrabajador = [...new Set(eventos.map((e) => e.trabajador_id).filter(Boolean))]
    const personas = new Map((conTrabajador.length ? await Trabajador.findAll({ where: { id: { [Op.in]: conTrabajador } }, include: [{ model: Persona, attributes: ["nombres", "apellido_paterno", "apellido_materno", "rut", "dv"] }] }) : []).map((t) => [t.id, t.Persona]))
    // Trabajadores ocultos para quien consulta (rol privado): sus eventos no se muestran.
    const visibles = new Set(personas.keys())

    const buscado = String(texto ?? "").trim().toLowerCase()
    let lista = eventos
        .filter((e) => !e.trabajador_id || visibles.has(e.trabajador_id))
        .map((e) => ({
            ...e,
            usuario: usuarios.get(e.usuario_id)?.nombre ?? (e.usuario_id ? `Usuario ${e.usuario_id}` : "—"),
            correo: usuarios.get(e.usuario_id)?.email ?? "",
            trabajador: e.trabajador_id ? nombreDe(personas.get(e.trabajador_id)) : "",
            rut: e.trabajador_id ? rutDe(personas.get(e.trabajador_id)) : ""
        }))
        .filter((e) => !usuario_id || String(e.usuario_id) === String(usuario_id))
        .filter((e) => !trabajador_id || String(e.trabajador_id) === String(trabajador_id))
        .filter((e) => !buscado || `${e.accion} ${e.usuario} ${e.trabajador} ${e.rut} ${e.motivo ?? ""}`.toLowerCase().includes(buscado))
        .sort((a, b) => new Date(b.fecha) - new Date(a.fecha))
    const truncado = lista.length > MAXIMO_AUDITORIA
    lista = lista.slice(0, MAXIMO_AUDITORIA)
    const usuariosLista = [...new Map(lista.filter((e) => e.usuario_id).map((e) => [e.usuario_id, { id: e.usuario_id, nombre: e.usuario }])).values()]
    return {
        eventos: lista,
        usuarios: usuariosLista,
        desdeRegistro: corte,
        avisos: [
            ...(truncado ? [`Se muestran los ${MAXIMO_AUDITORIA} más recientes: acota las fechas o los filtros`] : []),
            ...(corte ? [] : ["El registro de auditoría empieza con esta versión: antes solo hay historial de eliminaciones, reaperturas y anexos"])
        ]
    }
}

async function excelAuditoria(consulta, empresasPermitidas, usuarioId) {
    const r = await informeAuditoria(consulta, empresasPermitidas, usuarioId)
    const fecha = (f) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "short", timeStyle: "medium" }).format(new Date(f))
    const filas = [["Fecha y hora", "Usuario", "Correo", "Acción", "Referencia", "Trabajador", "RUT", "Motivo", "Origen", "Ruta"]]
    for (const e of r.eventos) {
        filas.push([fecha(e.fecha), e.usuario, e.correo, e.accion, e.entidad_id ? `${e.entidad} #${e.entidad_id}` : e.entidad, e.trabajador, e.rut, e.motivo ?? "", e.origen === "registro" ? "Registro" : "Historial anterior", e.ruta])
    }
    const hojas = [{ nombre: "Auditoría", filas, anchos: [19, 24, 26, 36, 22, 28, 13, 40, 16, 40] }]
    if (r.avisos.length) hojas.push({ nombre: "Avisos", filas: [["Aviso"], ...r.avisos.map((a) => [a])], anchos: [90] })
    return { archivo: await crearXlsx(hojas), nombre: `auditoria-${consulta.desde || "inicio"}-a-${consulta.hasta || "hoy"}.xlsx` }
}

module.exports = { informeAusentismo, excelAusentismo, informeVacaciones, excelVacaciones, informeComparacion, excelComparacion, informeAuditoria, excelAuditoria }
