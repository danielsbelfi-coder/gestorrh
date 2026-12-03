// Paquete BG: libro de remuneraciones detallado. Ver libro_remuneraciones.js y «Paquete BG» en el SPEC.
const { Op } = require("sequelize")
const { PeriodoRemuneracion, Liquidacion, LiquidacionLinea, Trabajador, Persona, Cargo } = require("../shared/associations.js")
const { NotFoundError, ValidationError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { crearXlsx } = require("../shared/xlsx_minimo.js")
const { centrosDelPeriodo } = require("../empresas/centro_costo.service.js")
const { mesesDelRango } = require("../remuneraciones/informe_costo.js")
const { armarLibro, filasHoja, GRUPOS } = require("./libro_remuneraciones.js")

const MAXIMO_MESES = 24
const claveMes = (anio, mes) => `${anio}-${String(mes).padStart(2, "0")}`
const nombreDe = (p) => (p ? [p.nombres, p.apellido_paterno, p.apellido_materno].filter(Boolean).join(" ") : "")
const rutDe = (p) => (p ? `${p.rut}-${String(p.dv).toUpperCase()}` : "")
const normalizar = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
const TIPOS_CONTRATO = { indefinido: "Indefinido", plazo_fijo: "Plazo fijo", obra_faena: "Obra o faena" }

async function libroRemuneraciones({ empresa_id, desde, hasta, centro, buscar }, empresasPermitidas, usuarioId) {
    const empresaId = Number(empresa_id)
    if (!Number.isInteger(empresaId) || !empresasPermitidas.includes(empresaId)) {
        throw new NotFoundError("Empresa no encontrada")
    }
    await exigirRol(usuarioId, empresaId, PERMISOS.CALCULAR_LIQUIDACION)
    const { meses, error } = mesesDelRango(desde, hasta)
    if (error) throw new ValidationError(error)
    if (meses.length > MAXIMO_MESES) throw new ValidationError(`El rango puede tener como máximo ${MAXIMO_MESES} meses`)

    const periodos = (await PeriodoRemuneracion.findAll({ where: { empresa_id: empresaId } }))
        .filter((p) => meses.includes(claveMes(p.anio, p.mes)))
    const liquidaciones = periodos.length === 0 ? [] : await Liquidacion.findAll({
        where: { periodo_id: { [Op.in]: periodos.map((p) => p.id) }, vigente: true },
        include: [
            { model: Trabajador, attributes: ["id"], include: [{ model: Persona, attributes: ["nombres", "apellido_paterno", "apellido_materno", "rut", "dv"] }] },
            { model: LiquidacionLinea }
        ]
    })
    const cargos = new Map((await Cargo.findAll({ where: { id: [...new Set(liquidaciones.map((l) => l.snapshot_contrato?.cargo_id).filter(Boolean))] }, attributes: ["id", "nombre"] })).map((c) => [c.id, c.nombre]))

    const texto = normalizar(buscar).trim()
    const textoRut = texto.replace(/[^0-9k]/g, "")
    const coincide = (persona) => !texto || normalizar(nombreDe(persona)).includes(texto) || (textoRut.length >= 3 && `${persona?.rut}${persona?.dv}`.toLowerCase().includes(textoRut))

    const filas = []
    let sinEmitir = 0
    for (const periodo of periodos) {
        const delPeriodo = liquidaciones.filter((l) => l.periodo_id === periodo.id && coincide(l.Trabajador?.Persona))
        const centros = await centrosDelPeriodo(periodo, delPeriodo.map((l) => l.trabajador_id))
        for (const l of delPeriodo) {
            const c = centros.get(l.trabajador_id) ?? null
            if (centro && (centro === "sin" ? c !== null : String(c?.id) !== String(centro))) continue
            if (l.estado !== "emitida") sinEmitir += 1
            filas.push({
                mes: claveMes(periodo.anio, periodo.mes),
                trabajador_id: l.trabajador_id,
                rut: rutDe(l.Trabajador?.Persona),
                nombre: nombreDe(l.Trabajador?.Persona),
                cargo: cargos.get(l.snapshot_contrato?.cargo_id) ?? "",
                centro: c ? (c.codigo ? `${c.codigo} · ${c.nombre}` : c.nombre) : "Sin centro de costo",
                centro_id: c?.id ?? null,
                tipo_contrato: TIPOS_CONTRATO[l.snapshot_contrato?.tipo_contrato] ?? l.snapshot_contrato?.tipo_contrato ?? "",
                estado: l.estado === "emitida" ? "Emitida" : "Calculada (sin emitir)",
                dias: l.detalle_calculo?.diasPago ?? { diasPagados: l.dias_trabajados },
                lineas: (l.LiquidacionLineas ?? []).map((x) => ({ codigo: x.codigo, nombre: x.nombre, tipo: x.tipo, imponible: x.imponible, cantidad: x.cantidad, monto: x.monto, orden: x.orden })),
                total_haberes: l.total_haberes,
                total_descuentos: l.total_descuentos,
                liquido: l.liquido_a_pagar
            })
        }
    }
    filas.sort((a, b) => a.mes.localeCompare(b.mes) || a.nombre.localeCompare(b.nombre))

    const avisos = []
    const faltan = meses.filter((m) => !periodos.some((p) => claveMes(p.anio, p.mes) === m))
    if (faltan.length > 0) avisos.push(`Sin periodo abierto: ${faltan.join(", ")}`)
    if (sinEmitir > 0) avisos.push(`Incluye ${sinEmitir} liquidación(es) calculada(s) sin emitir: los montos pueden cambiar`)
    return { meses, libro: armarLibro(filas), avisos }
}

// Para la pantalla: lo principal de cada fila (el detalle de conceptos va en el Excel).
async function libroEnPantalla(consulta, empresasPermitidas, usuarioId) {
    const { meses, libro, avisos } = await libroRemuneraciones(consulta, empresasPermitidas, usuarioId)
    const resumen = (e) => ({ dias_pagados: Number(e.dias?.diasPagados ?? 0), ...e.totales })
    return {
        meses,
        conceptos: libro.conceptos.map(({ codigo, nombre, grupo }) => ({ codigo, nombre, grupo })),
        filas: libro.filas.map((f) => ({ mes: f.mes, rut: f.rut, nombre: f.nombre, cargo: f.cargo, centro: f.centro, estado: f.estado, ...resumen(f) })),
        por_trabajador: libro.porTrabajador.map((t) => ({ rut: t.rut, nombre: t.nombre, centro: t.centro, meses: t.meses, ...resumen(t) })),
        total: resumen(libro.totales),
        avisos
    }
}

async function excelLibro(consulta, empresasPermitidas, usuarioId) {
    const { meses, libro, avisos } = await libroRemuneraciones(consulta, empresasPermitidas, usuarioId)
    const detalle = filasHoja(libro, libro.filas, { conMes: true, total: libro.filas.length ? libro.totales : null })
    const anchos = (filas, fijos) => filas[0].map((_, i) => fijos[i] ?? 14)
    const hojas = [{ nombre: "Detalle por mes", filas: detalle, anchos: anchos(detalle, [9, 13, 30, 22, 26, 13, 20]) }]
    const resumen = filasHoja(libro, libro.porTrabajador, { conMes: false, total: libro.porTrabajador.length ? libro.totales : null })
    hojas.push({ nombre: "Total por trabajador", filas: resumen, anchos: anchos(resumen, [13, 30, 22, 26, 8]) })
    const nombreGrupo = (g) => GRUPOS.find((x) => x.clave === g)?.titulo ?? g
    hojas.push({ nombre: "Conceptos", filas: [["Código", "Concepto", "Grupo"], ...libro.conceptos.map((c) => [c.codigo, c.nombre, nombreGrupo(c.grupo)])], anchos: [28, 40, 24] })
    if (avisos.length > 0) hojas.push({ nombre: "Avisos", filas: [["Aviso"], ...avisos.map((a) => [a])], anchos: [90] })
    const rango = meses[0] === meses[meses.length - 1] ? meses[0] : `${meses[0]}-a-${meses[meses.length - 1]}`
    return { archivo: await crearXlsx(hojas), nombre: `libro-remuneraciones-${rango}.xlsx` }
}

module.exports = { libroRemuneraciones, libroEnPantalla, excelLibro }
