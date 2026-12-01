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

module.exports = { informeAusentismo, excelAusentismo, informeVacaciones, excelVacaciones }
