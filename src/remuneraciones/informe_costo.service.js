// Paquete AX: informe de costo empresa por centro de costo y mes. Ver «Paquete AX» en el SPEC y informe_costo.js.
const { Op, fn, col } = require("sequelize")
const { PeriodoRemuneracion, Liquidacion, LiquidacionLinea, Trabajador, Persona, Finiquito, CentroCosto, CentroCostoTrabajador } = require("../shared/associations.js")
const { NotFoundError, ValidationError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { crearXlsx } = require("../shared/xlsx_minimo.js")
const { centrosDelPeriodo } = require("../empresas/centro_costo.service.js")
const { centroEnFecha, ultimoDiaDelMes } = require("../empresas/centros_costo.js")
const { mesesDelRango, armarInformeCosto } = require("./informe_costo.js")

const claveMes = (anio, mes) => `${anio}-${String(mes).padStart(2, "0")}`
const nombreDe = (p) => (p ? `${p.nombres} ${p.apellido_paterno} ${p.apellido_materno ?? ""}`.trim() : "")
const rutDe = (p) => (p ? `${p.rut}-${p.dv}` : "")

async function informeCosto({ empresa_id, desde, hasta }, empresasPermitidas, usuarioId) {
    const empresaId = Number(empresa_id)
    if (!Number.isInteger(empresaId) || !empresasPermitidas.includes(empresaId)) {
        throw new NotFoundError("Empresa no encontrada")
    }
    await exigirRol(usuarioId, empresaId, PERMISOS.CALCULAR_LIQUIDACION)
    const { meses, error } = mesesDelRango(desde, hasta)
    if (error) {
        throw new ValidationError(error)
    }

    const periodos = (await PeriodoRemuneracion.findAll({ where: { empresa_id: empresaId } }))
        .filter((p) => meses.includes(claveMes(p.anio, p.mes)))
    const liquidaciones = periodos.length === 0 ? [] : await Liquidacion.findAll({
        where: { periodo_id: { [Op.in]: periodos.map((p) => p.id) }, vigente: true },
        include: [{ model: Trabajador, attributes: ["id"], include: [{ model: Persona, attributes: ["nombres", "apellido_paterno", "apellido_materno", "rut", "dv"] }] }]
    })
    const aportes = new Map(liquidaciones.length === 0 ? [] : (await LiquidacionLinea.findAll({
        attributes: ["liquidacion_id", [fn("SUM", col("monto")), "total"]],
        where: { liquidacion_id: { [Op.in]: liquidaciones.map((l) => l.id) }, tipo: "aporte_empleador" },
        group: ["liquidacion_id"],
        raw: true
    })).map((a) => [a.liquidacion_id, Number(a.total)]))

    const filas = []
    let sinEmitir = 0
    for (const periodo of periodos) {
        const delPeriodo = liquidaciones.filter((l) => l.periodo_id === periodo.id)
        const centros = await centrosDelPeriodo(periodo, delPeriodo.map((l) => l.trabajador_id))
        for (const l of delPeriodo) {
            if (l.estado !== "emitida") sinEmitir += 1
            filas.push({
                mes: claveMes(periodo.anio, periodo.mes),
                trabajador_id: l.trabajador_id,
                rut: rutDe(l.Trabajador?.Persona),
                nombre: nombreDe(l.Trabajador?.Persona),
                centro: centros.get(l.trabajador_id) ?? null,
                haberes: Number(l.total_haberes ?? 0),
                aportes: aportes.get(l.id) ?? 0,
                estado: l.estado
            })
        }
    }

    // Finiquitos con término en el rango (aparte): total de haberes = a pagar + descuentos; centro al término.
    const finiquitos = []
    const conTermino = await Finiquito.findAll({
        include: [{
            model: Trabajador,
            attributes: ["id", "fecha_termino"],
            where: { empresa_id: empresaId, fecha_termino: { [Op.between]: [`${meses[0]}-01`, ultimoDiaDelMes(...meses[meses.length - 1].split("-").map(Number))] } },
            required: true,
            include: [{ model: Persona, attributes: ["nombres", "apellido_paterno", "apellido_materno", "rut", "dv"] }]
        }]
    })
    if (conTermino.length > 0) {
        const historial = await CentroCostoTrabajador.findAll({ where: { trabajador_id: { [Op.in]: conTermino.map((f) => f.trabajador_id) } } })
        const centros = new Map((await CentroCosto.findAll({ where: { empresa_id: empresaId } })).map((c) => [c.id, { id: c.id, codigo: c.codigo, nombre: c.nombre }]))
        for (const f of conTermino) {
            const termino = String(f.Trabajador.fecha_termino).slice(0, 10)
            const centroId = centroEnFecha(historial.filter((h) => h.trabajador_id === f.trabajador_id), termino)
            finiquitos.push({
                mes: termino.slice(0, 7),
                fecha_termino: termino,
                trabajador_id: f.trabajador_id,
                rut: rutDe(f.Trabajador.Persona),
                nombre: nombreDe(f.Trabajador.Persona),
                centro: centroId === null ? null : centros.get(centroId) ?? null,
                total: Number(f.total_a_pagar) + Number(f.total_descuentos),
                estado: f.estado
            })
        }
    }

    const avisos = []
    const faltan = meses.filter((m) => !periodos.some((p) => claveMes(p.anio, p.mes) === m))
    if (faltan.length > 0) avisos.push(`Sin periodo abierto: ${faltan.join(", ")}`)
    if (sinEmitir > 0) avisos.push(`Incluye ${sinEmitir} liquidación(es) calculada(s) sin emitir: el costo puede cambiar`)

    return {
        ...armarInformeCosto({ meses, filas }),
        detalle: filas.sort((a, b) => a.mes.localeCompare(b.mes) || a.nombre.localeCompare(b.nombre)),
        finiquitos: finiquitos.sort((a, b) => a.fecha_termino.localeCompare(b.fecha_termino)),
        avisos
    }
}

async function excelInformeCosto(consulta, empresasPermitidas, usuarioId) {
    const informe = await informeCosto(consulta, empresasPermitidas, usuarioId)
    const nombreCentro = (c) => (c.codigo ? `${c.codigo} · ${c.nombre}` : c.nombre)
    const resumen = [["Centro de costo", ...informe.meses.map((m) => `Costo ${m}`), "Haberes del rango", "Aportes del rango", "Costo del rango", "Trabajadores"]]
    for (const c of informe.centros) {
        resumen.push([nombreCentro(c), ...informe.meses.map((m) => c.porMes[m].costo), c.total.haberes, c.total.aportes, c.total.costo, c.total.trabajadores])
    }
    resumen.push(["Total", ...informe.meses.map((m) => informe.totalPorMes[m].costo), informe.total.haberes, informe.total.aportes, informe.total.costo, informe.total.trabajadores])
    const detalle = [["Mes", "Centro de costo", "RUT", "Nombre", "Haberes", "Aportes del empleador", "Costo empresa", "Estado"]]
    for (const f of informe.detalle) {
        detalle.push([f.mes, f.centro ? `${f.centro.codigo} · ${f.centro.nombre}` : "Sin centro de costo", f.rut, f.nombre, f.haberes, f.aportes, f.haberes + f.aportes, f.estado === "emitida" ? "Emitida" : "Calculada (sin emitir)"])
    }
    const finiquitos = [["Mes de término", "Fecha de término", "Centro de costo", "RUT", "Nombre", "Total haberes del finiquito", "Estado"]]
    for (const f of informe.finiquitos) {
        finiquitos.push([f.mes, f.fecha_termino, f.centro ? `${f.centro.codigo} · ${f.centro.nombre}` : "Sin centro de costo", f.rut, f.nombre, f.total, f.estado])
    }
    const hojas = [
        { nombre: "Por centro y mes", filas: resumen, anchos: [34, ...informe.meses.map(() => 14), 16, 16, 16, 12] },
        { nombre: "Detalle por trabajador", filas: detalle, anchos: [9, 30, 13, 30, 13, 13, 13, 20] },
        { nombre: "Finiquitos", filas: finiquitos, anchos: [10, 12, 30, 13, 30, 16, 12] }
    ]
    if (informe.avisos.length > 0) {
        hojas.push({ nombre: "Avisos", filas: [["Aviso"], ...informe.avisos.map((a) => [a])], anchos: [90] })
    }
    return { archivo: await crearXlsx(hojas), nombre: `costo-por-centro-${informe.meses[0]}-a-${informe.meses[informe.meses.length - 1]}.xlsx` }
}

module.exports = { informeCosto, excelInformeCosto }
