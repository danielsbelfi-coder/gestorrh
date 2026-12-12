// Paquete BV: anticipos de remuneración (ver anticipo.js). La empresa fija su día de corte; cada trabajador puede tener
// un monto mensual fijo. Se proponen los anticipos del mes con los días trabajados hasta el corte; se pueden cambiar a
// mano; lo registrado se descuenta solo en la liquidación del mes (concepto ANTICIPO) y sale en la nómina bancaria y en
// el informe.
const { Op } = require("sequelize")
const { sequelize } = require("../shared/database.js")
const { Anticipo, Empresa, Trabajador, Persona, PeriodoRemuneracion, ConceptoRemuneracion } = require("../shared/associations.js")
const { NotFoundError, ValidationError, ConflictError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { crearXlsx } = require("../shared/xlsx_minimo.js")
const { diasAlCorte, montoProporcional, fechaCorte, textoDescuentos } = require("./anticipo.js")
const { armarNomina } = require("./nomina_bancaria.js")

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]
const nombreDe = (p) => [p.nombres, p.apellido_paterno, p.apellido_materno].filter(Boolean).join(" ")
const rutDe = (p) => `${p.rut}-${String(p.dv).toUpperCase()}`
const MAXIMO = 100000000

async function contexto({ empresa_id, anio, mes }, empresasPermitidas, usuarioId) {
    const empresaId = Number(empresa_id)
    if (!Number.isInteger(empresaId) || !empresasPermitidas.includes(empresaId)) throw new NotFoundError("Empresa no encontrada")
    await exigirRol(usuarioId, empresaId, PERMISOS.REGISTRAR_VARIABLES)
    const a = Number(anio)
    const m = Number(mes)
    if (!Number.isInteger(a) || a < 2000 || a > 2100 || !Number.isInteger(m) || m < 1 || m > 12) throw new ValidationError("Indica el año y el mes")
    const empresa = await Empresa.findByPk(empresaId)
    if (!empresa.dia_corte_anticipo) throw new ConflictError("La empresa no tiene día de corte de anticipos: configúralo en los datos de la empresa")
    const corte = fechaCorte(a, m, empresa.dia_corte_anticipo)
    const periodo = await PeriodoRemuneracion.findOne({ where: { empresa_id: empresaId, anio: a, mes: m } })
    return { empresa, empresaId, anio: a, mes: m, corte, periodo }
}

function exigirAbierto(periodo) {
    if (periodo?.estado === "cerrado") throw new ConflictError("El periodo de remuneraciones de ese mes está cerrado: los anticipos ya no se pueden cambiar")
}

// Trabajadores con relación en el mes hasta el corte (sin postulantes). Paquete BX: los que terminan hasta el día del
// corte no llevan anticipo (se les paga todo en la última liquidación o el finiquito); con conTerminados se incluyen,
// para poder quitar un anticipo registrado antes de anotar el término.
async function trabajadoresDelMes(empresaId, anio, mes, fechaCorteMes, ids = null, { conTerminados = false } = {}) {
    const primerDia = `${anio}-${String(mes).padStart(2, "0")}-01`
    return await Trabajador.findAll({
        where: {
            empresa_id: empresaId,
            estado: { [Op.ne]: "postulante" },
            fecha_ingreso: { [Op.lte]: fechaCorteMes },
            [Op.or]: [{ fecha_termino: null }, { fecha_termino: { [conTerminados ? Op.gte : Op.gt]: conTerminados ? primerDia : fechaCorteMes } }],
            ...(ids ? { id: ids } : {})
        },
        include: [Persona]
    })
}

const terminaAntesDelCorte = (trabajador, fechaCorteMes) => Boolean(trabajador.fecha_termino) && String(trabajador.fecha_termino).slice(0, 10) <= fechaCorteMes

async function calcularFila(trabajador, ctx) {
    const { libroDelTrabajador } = require("../asistencia/libro_asistencia.service.js")
    const libro = await libroDelTrabajador(trabajador, ctx.anio, ctx.mes, undefined, { conSemanas: false })
    const dias = diasAlCorte({ filas: libro.dias, anio: ctx.anio, mes: ctx.mes, diaCorte: ctx.corte.dia })
    const mensual = trabajador.anticipo_mensual ?? null
    return { dias, mensual, calculado: montoProporcional(mensual, dias.diasTrabajados, dias.diasCorte) }
}

// Propuesta del mes: cada trabajador con su monto fijo, días al corte, monto calculado y lo ya registrado.
async function anticiposDelMes(consulta, empresasPermitidas, usuarioId) {
    const ctx = await contexto(consulta, empresasPermitidas, usuarioId)
    const registrados = await Anticipo.findAll({ where: { empresa_id: ctx.empresaId, anio: ctx.anio, mes: ctx.mes } })
    // Los que terminan hasta el corte solo aparecen si ya tienen un anticipo registrado (para quitarlo).
    const vigentes = await trabajadoresDelMes(ctx.empresaId, ctx.anio, ctx.mes, ctx.corte.fecha)
    const faltantes = registrados.map((r) => r.trabajador_id).filter((id) => !vigentes.some((t) => t.id === id))
    const terminados = faltantes.length ? await Trabajador.findAll({ where: { id: faltantes }, include: [Persona] }) : []
    const trabajadores = [...vigentes, ...terminados]
    const { centrosDelPeriodo } = require("../empresas/centro_costo.service.js")
    const centros = await centrosDelPeriodo({ empresa_id: ctx.empresaId, anio: ctx.anio, mes: ctx.mes }, trabajadores.map((t) => t.id))
    const filas = []
    for (const t of trabajadores) {
        const { dias, mensual, calculado: calculo } = await calcularFila(t, ctx)
        const registrado = registrados.find((r) => r.trabajador_id === t.id) ?? null
        const centro = centros.get(t.id)
        const terminado = terminaAntesDelCorte(t, ctx.corte.fecha)
        const calculado = terminado ? 0 : calculo
        filas.push({
            termino: terminado ? String(t.fecha_termino).slice(0, 10) : null,
            trabajador_id: t.id, nombre: nombreDe(t.Persona), rut: rutDe(t.Persona),
            centro: centro ? (centro.codigo ? `${centro.codigo} · ${centro.nombre}` : centro.nombre) : "",
            monto_mensual: mensual, dias_corte: dias.diasCorte, dias_trabajados: dias.diasTrabajados, dias_descontados: dias.diasDescontados,
            descuentos: textoDescuentos(dias.detalle), monto_calculado: calculado,
            registrado: registrado ? { id: registrado.id, monto: registrado.monto, manual: registrado.manual } : null
        })
    }
    filas.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
    return {
        anio: ctx.anio, mes: ctx.mes, fecha_corte: ctx.corte.fecha, dia_corte: ctx.corte.dia, periodo_cerrado: ctx.periodo?.estado === "cerrado",
        filas, total_registrado: registrados.reduce((s, r) => s + r.monto, 0)
    }
}

// Registra los anticipos del mes. filas: [{ trabajador_id, monto_mensual?, monto? }]: monto_mensual (si viene) guarda el
// fijo del trabajador (null lo quita); monto (si viene) es el anticipo a pagar a mano; si no viene, el calculado. Un
// monto final 0 quita el anticipo registrado del mes.
async function registrarAnticipos(entrada, empresasPermitidas, usuarioId) {
    const ctx = await contexto(entrada ?? {}, empresasPermitidas, usuarioId)
    exigirAbierto(ctx.periodo)
    const pedidas = Array.isArray(entrada?.filas) ? entrada.filas : []
    if (pedidas.length === 0) throw new ValidationError("No hay trabajadores para registrar")
    const leerMonto = (valor, campo, nombre) => {
        if (valor === undefined) return undefined
        if (valor === null || valor === "") return null
        const n = Number(valor)
        if (!Number.isInteger(n) || n < 0 || n > MAXIMO) throw new ValidationError(`${nombre}: el ${campo} debe ser un monto entero en pesos`)
        return n
    }
    const ids = [...new Set(pedidas.map((f) => Number(f.trabajador_id)))]
    const trabajadores = await trabajadoresDelMes(ctx.empresaId, ctx.anio, ctx.mes, ctx.corte.fecha, ids, { conTerminados: true })
    if (trabajadores.length !== ids.length) throw new NotFoundError("Uno o más trabajadores no tienen relación en el mes hasta el corte")
    const resumen = { registrados: 0, quitados: 0, total: 0 }
    await sequelize.transaction(async (transaction) => {
        for (const pedida of pedidas) {
            const t = trabajadores.find((x) => x.id === Number(pedida.trabajador_id))
            const nombre = nombreDe(t.Persona)
            const mensual = leerMonto(pedida.monto_mensual, "monto mensual", nombre)
            if (mensual !== undefined && mensual !== (t.anticipo_mensual ?? null)) {
                await t.update({ anticipo_mensual: mensual || null }, { transaction })
            }
            const { dias, calculado: calculo } = await calcularFila(t, ctx)
            const terminado = terminaAntesDelCorte(t, ctx.corte.fecha)
            const calculado = terminado ? 0 : calculo
            const manual = leerMonto(pedida.monto, "anticipo", nombre)
            const monto = manual ?? calculado
            if (terminado && monto) {
                throw new ConflictError(`${nombre}: su relación termina el ${String(t.fecha_termino).slice(0, 10).split("-").reverse().join("-")}, antes del corte o ese mismo día: no lleva anticipo (se le paga todo en la última liquidación o el finiquito)`)
            }
            const existente = await Anticipo.findOne({ where: { trabajador_id: t.id, anio: ctx.anio, mes: ctx.mes }, transaction })
            if (!monto) {
                if (existente) {
                    await existente.destroy({ transaction })
                    resumen.quitados++
                }
                continue
            }
            const datos = {
                empresa_id: ctx.empresaId, trabajador_id: t.id, anio: ctx.anio, mes: ctx.mes, fecha_corte: ctx.corte.fecha, dias_corte: dias.diasCorte,
                dias_descontados: dias.diasDescontados, dias_trabajados: dias.diasTrabajados, detalle_descuentos: dias.detalle,
                monto_mensual: t.anticipo_mensual ?? null, monto_calculado: calculado, monto, manual: manual !== null && manual !== undefined && manual !== calculado,
                usuario_registro_id: usuarioId
            }
            if (existente) await existente.update(datos, { transaction })
            else await Anticipo.create(datos, { transaction })
            resumen.registrados++
            resumen.total += monto
        }
    })
    return resumen
}

async function eliminarAnticipo(id, empresasPermitidas, usuarioId) {
    const anticipo = await Anticipo.findByPk(id)
    if (anticipo === null || !empresasPermitidas.includes(anticipo.empresa_id)) throw new NotFoundError("Anticipo no encontrado")
    await exigirRol(usuarioId, anticipo.empresa_id, PERMISOS.REGISTRAR_VARIABLES)
    exigirAbierto(await PeriodoRemuneracion.findOne({ where: { empresa_id: anticipo.empresa_id, anio: anticipo.anio, mes: anticipo.mes } }))
    await anticipo.destroy()
    return { id: Number(id) }
}

async function registradosConPersona(ctx) {
    return await Anticipo.findAll({ where: { empresa_id: ctx.empresaId, anio: ctx.anio, mes: ctx.mes }, include: [{ model: Trabajador, include: [Persona] }] })
}

// Nómina bancaria de los anticipos registrados (mismo formato que la de remuneraciones).
async function nominaAnticipos(consulta, empresasPermitidas, usuarioId) {
    const ctx = await contexto(consulta, empresasPermitidas, usuarioId)
    const registrados = await registradosConPersona(ctx)
    const glosa = `Anticipo ${MESES[ctx.mes - 1]} ${ctx.anio}`
    return { periodo: { anio: ctx.anio, mes: ctx.mes }, ...armarNomina(registrados.map((a) => ({ trabajador_id: a.trabajador_id, persona: a.Trabajador.Persona, monto: a.monto, glosa }))) }
}

// Informe Excel: detalle por trabajador y totales por centro de costo.
async function excelAnticipos(consulta, empresasPermitidas, usuarioId) {
    const datos = await anticiposDelMes(consulta, empresasPermitidas, usuarioId)
    const conAnticipo = datos.filas.filter((f) => f.registrado)
    const detalle = [["RUT", "Nombre", "Centro de costo", "Monto mensual", "Días al corte", "Días descontados", "Detalle descuentos", "Días trabajados", "Calculado", "Anticipo", "Ingresado a mano"]]
    for (const f of conAnticipo) {
        detalle.push([f.rut, f.nombre, f.centro || "Sin centro de costo", f.monto_mensual ?? "", f.dias_corte, f.dias_descontados, f.descuentos, f.dias_trabajados, f.monto_calculado, f.registrado.monto, f.registrado.manual ? "Sí" : "No"])
    }
    detalle.push(["", "TOTAL", "", "", "", "", "", "", "", conAnticipo.reduce((s, f) => s + f.registrado.monto, 0), ""])
    const porCentro = new Map()
    for (const f of conAnticipo) {
        const clave = f.centro || "Sin centro de costo"
        const actual = porCentro.get(clave) ?? { trabajadores: 0, total: 0 }
        porCentro.set(clave, { trabajadores: actual.trabajadores + 1, total: actual.total + f.registrado.monto })
    }
    const centros = [["Centro de costo", "Trabajadores", "Total anticipos"], ...[...porCentro.entries()].sort((a, b) => a[0].localeCompare(b[0], "es")).map(([c, v]) => [c, v.trabajadores, v.total])]
    const mesTexto = `${datos.anio}-${String(datos.mes).padStart(2, "0")}`
    return {
        archivo: await crearXlsx([
            { nombre: "Anticipos", filas: detalle, anchos: [13, 32, 26, 14, 12, 14, 34, 14, 12, 12, 14] },
            { nombre: "Por centro de costo", filas: centros, anchos: [32, 14, 16] }
        ]),
        nombre: `anticipos-${mesTexto}.xlsx`
    }
}

// Para la liquidación: el anticipo registrado del mes como variable (descuento ANTICIPO).
async function variableAnticipo(trabajadorId, periodo) {
    const anticipo = await Anticipo.findOne({ where: { trabajador_id: trabajadorId, anio: periodo.anio, mes: periodo.mes } })
    if (anticipo === null) return null
    const concepto = await ConceptoRemuneracion.findOne({ where: { empresa_id: null, codigo: "ANTICIPO" } })
    if (concepto === null) throw new ConflictError("Falta el concepto común ANTICIPO")
    return { variable: { concepto, cantidad: null, monto: anticipo.monto, fuente: "anticipo", mes_origen: null }, anticipo }
}

// Paquete BW: carga masiva de montos mensuales (planilla CSV). Revisa todo; con confirmar: true y sin errores, guarda.
async function importarMontos({ empresa_id, filas, confirmar }, empresasPermitidas, usuarioId) {
    const empresaId = Number(empresa_id)
    if (!Number.isInteger(empresaId) || !empresasPermitidas.includes(empresaId)) throw new NotFoundError("Empresa no encontrada")
    await exigirRol(usuarioId, empresaId, PERMISOS.REGISTRAR_VARIABLES)
    const { relacionesVigentes, exigirFilas } = require("./importacion_condiciones.service.js")
    const lista = exigirFilas(filas)
    const relaciones = await relacionesVigentes(empresaId)
    const montos = new Map((await Trabajador.findAll({ where: { id: [...relaciones.values()].map((r) => r.id) }, attributes: ["id", "anticipo_mensual"] })).map((t) => [t.id, t.anticipo_mensual]))
    for (const r of relaciones.values()) r.anticipo_mensual = montos.get(r.id) ?? null
    const { revisarMontosAnticipo } = require("./anticipo.js")
    const revision = revisarMontosAnticipo({ filas: lista, relacionesPorRut: relaciones })
    const respuesta = { confirmado: false, total: lista.length, errores: revision.errores, cambios: revision.cambios, sin_cambio: revision.sinCambio }
    if (revision.errores.length > 0 || revision.cambios.length === 0 || confirmar !== true) return respuesta
    await sequelize.transaction(async (transaction) => {
        for (const c of revision.cambios) {
            await Trabajador.update({ anticipo_mensual: c.nuevo }, { where: { id: c.trabajador_id }, transaction })
        }
    })
    return { ...respuesta, confirmado: true, registrados: revision.cambios.length }
}

module.exports = { importarMontos, anticiposDelMes, registrarAnticipos, eliminarAnticipo, nominaAnticipos, excelAnticipos, variableAnticipo }
