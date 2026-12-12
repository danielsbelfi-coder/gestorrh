// Paquete CG: días de trabajo y descanso programados de los choferes del art. 25. Ver programacion_dias.js.
const { Op } = require("sequelize")
const { Trabajador, Persona, PeriodoRemuneracion, Empresa } = require("../shared/associations.js")
const { ProgramacionDia } = require("./programacion_dia.model.js")
const { TurnoConduccion } = require("../shared/associations.js")
const { NotFoundError, ValidationError, ConflictError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { sequelize } = require("../shared/database.js")
const { esFechaValida } = require("../shared/fechas.js")
const { fechaTerminoVigente } = require("../contratos/contrato_original.js")
const P = require("./programacion_dias.js")

const AVISOS = ["Programado para trabajar y sin turno de conducción registrado", "Turno de conducción registrado en un día de descanso programado"]
const DIAS_CORTOS = ["", "lu", "ma", "mi", "ju", "vi", "sá", "do"]
const nombreDe = (persona) => [persona.nombres, persona.apellido_paterno, persona.apellido_materno].filter(Boolean).join(" ")
const rutDe = (persona) => `${persona.rut}-${persona.dv}`

function exigirEmpresa(empresa_id, empresasPermitidas) {
    const id = Number(empresa_id)
    if (!Number.isInteger(id) || !empresasPermitidas.includes(id)) throw new NotFoundError("Empresa no encontrada")
    return id
}

function exigirMes(anio, mes) {
    const a = Number(anio), m = Number(mes)
    if (!Number.isInteger(a) || a < 2000 || a > 2100 || !Number.isInteger(m) || m < 1 || m > 12) throw new ValidationError("Indica el año y el mes")
    return { anio: a, mes: m }
}

function rango(anio, mes) {
    const mm = String(mes).padStart(2, "0")
    const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate()
    return { primerDia: `${anio}-${mm}-01`, ultimoDia: `${anio}-${mm}-${String(ultimo).padStart(2, "0")}`, ultimo }
}

// Días del mes en que el trabajador tiene una jornada del art. 25 dentro de su contrato.
async function diasArt25DelMes(trabajador, anio, mes) {
    const { contratoDelMes, tramosDeJornada } = require("./libro_asistencia.service.js")
    const { primerDia, ultimoDia, ultimo } = rango(anio, mes)
    const contrato = await contratoDelMes(trabajador.id, primerDia, ultimoDia)
    const dias = new Set()
    if (contrato === null) return dias
    const tramos = await tramosDeJornada(contrato)
    const desde = String(contrato.fecha_inicio).slice(0, 10)
    const termino = fechaTerminoVigente(contrato) ?? (trabajador.fecha_termino ? String(trabajador.fecha_termino).slice(0, 10) : null)
    for (let d = 1; d <= ultimo; d++) {
        const fecha = `${primerDia.slice(0, 8)}${String(d).padStart(2, "0")}`
        if (fecha < desde || (termino && fecha > termino)) continue
        const tramo = [...tramos].reverse().find((t) => String(t.desde) <= fecha)
        if (tramo?.tipo === "art25") dias.add(fecha)
    }
    return dias
}

// Trabajadores de la empresa con relación en el mes (no postulantes), con su persona.
async function trabajadoresDelMes(empresaId, anio, mes, ids = null) {
    const { primerDia, ultimoDia } = rango(anio, mes)
    return await Trabajador.findAll({
        where: {
            empresa_id: empresaId,
            estado: { [Op.ne]: "postulante" },
            fecha_ingreso: { [Op.lte]: ultimoDia },
            [Op.or]: [{ fecha_termino: null }, { fecha_termino: { [Op.gte]: primerDia } }],
            ...(ids ? { id: ids } : {})
        },
        include: [Persona]
    })
}

async function exigirPeriodoAbierto(empresaId, fechas) {
    const meses = [...new Set(fechas.map((f) => f.slice(0, 7)))]
    for (const m of meses) {
        const [anio, mes] = m.split("-").map(Number)
        const periodo = await PeriodoRemuneracion.findOne({ where: { empresa_id: empresaId, anio, mes } })
        if (periodo?.estado === "cerrado") throw new ConflictError(`El periodo ${String(mes).padStart(2, "0")}-${anio} está cerrado: su programación no se cambia`)
    }
}

// Programación del mes: choferes con algún día del art. 25, cada día con lo programado, los turnos y el aviso.
async function mesProgramacion({ empresa_id, anio, mes }, empresasPermitidas) {
    const empresaId = exigirEmpresa(empresa_id, empresasPermitidas)
    const m = exigirMes(anio, mes)
    const { primerDia, ultimoDia, ultimo } = rango(m.anio, m.mes)
    const filas = []
    for (const t of await trabajadoresDelMes(empresaId, m.anio, m.mes)) {
        const aplica = await diasArt25DelMes(t, m.anio, m.mes)
        if (aplica.size === 0) continue
        const programados = new Map((await ProgramacionDia.findAll({ where: { trabajador_id: t.id, fecha: { [Op.between]: [primerDia, ultimoDia] } } })).map((p) => [String(p.fecha).slice(0, 10), p.trabaja]))
        const turnos = new Map()
        for (const turno of await TurnoConduccion.findAll({ where: { trabajador_id: t.id, fecha: { [Op.between]: [primerDia, ultimoDia] } }, attributes: ["fecha"] })) {
            const f = String(turno.fecha).slice(0, 10)
            turnos.set(f, (turnos.get(f) ?? 0) + 1)
        }
        // Los avisos salen del libro del mes (mismos criterios: feriados, marcas de vacaciones o permisos, etc.).
        const { libroDelTrabajador } = require("./libro_asistencia.service.js")
        const libro = await libroDelTrabajador(t, m.anio, m.mes, undefined, { conSemanas: false })
        const avisos = new Map(libro.dias.map((d) => [d.fecha, d.advertencias.find((a) => AVISOS.includes(a)) ?? null]))
        const dias = []
        for (let d = 1; d <= ultimo; d++) {
            const fecha = `${primerDia.slice(0, 8)}${String(d).padStart(2, "0")}`
            const trabaja = programados.has(fecha) ? programados.get(fecha) : null
            dias.push({ fecha, aplica: aplica.has(fecha), trabaja, turnos: turnos.get(fecha) ?? 0, aviso: aplica.has(fecha) ? avisos.get(fecha) ?? null : null })
        }
        filas.push({
            trabajador_id: t.id, nombre: nombreDe(t.Persona), rut: rutDe(t.Persona), dias,
            trabaja: dias.filter((d) => d.trabaja === true).length,
            descansa: dias.filter((d) => d.trabaja === false).length,
            sin_programar: dias.filter((d) => d.aplica && d.trabaja === null).length
        })
    }
    filas.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
    const dias = Array.from({ length: ultimo }, (_, i) => {
        const fecha = `${primerDia.slice(0, 8)}${String(i + 1).padStart(2, "0")}`
        const diaSemana = new Date(`${fecha}T00:00:00Z`).getUTCDay() || 7
        return { fecha, dia: i + 1, diaSemana, corto: DIAS_CORTOS[diaSemana] }
    })
    return { empresa_id: empresaId, anio: m.anio, mes: m.mes, dias, trabajadores: filas }
}

// Guarda cambios [{ trabajador_id, fecha, trabaja: true | false | null }] (null = sin programar). Todo o nada.
async function guardarCambios(empresaId, cambios, usuarioId) {
    if (!Array.isArray(cambios) || cambios.length === 0) throw new ValidationError("No hay cambios que guardar")
    if (cambios.length > 20000) throw new ValidationError("Demasiados cambios en una sola vez")
    const porTrabajador = new Map()
    for (const c of cambios) {
        const id = Number(c?.trabajador_id)
        if (!Number.isInteger(id) || !esFechaValida(c?.fecha) || ![true, false, null].includes(c?.trabaja)) throw new ValidationError("Cada cambio debe indicar trabajador, fecha (AAAA-MM-DD) y si trabaja, descansa o queda sin programar")
        if (!porTrabajador.has(id)) porTrabajador.set(id, [])
        porTrabajador.get(id).push(c)
    }
    const trabajadores = await Trabajador.findAll({ where: { id: [...porTrabajador.keys()], empresa_id: empresaId }, include: [Persona] })
    if (trabajadores.length !== porTrabajador.size) throw new NotFoundError("Trabajador no encontrado")
    await exigirPeriodoAbierto(empresaId, cambios.map((c) => c.fecha))

    // Cada día con «trabaja» o «descansa» debe tener una jornada del art. 25.
    for (const t of trabajadores) {
        const lista = porTrabajador.get(t.id)
        const porMes = new Map()
        for (const c of lista.filter((x) => x.trabaja !== null)) {
            const clave = c.fecha.slice(0, 7)
            if (!porMes.has(clave)) { const [a, m] = clave.split("-").map(Number); porMes.set(clave, await diasArt25DelMes(t, a, m)) }
            if (!porMes.get(clave).has(c.fecha)) {
                throw new ConflictError(`${nombreDe(t.Persona)}: el ${c.fecha.split("-").reverse().join("-")} no tiene una jornada del art. 25 (o está fuera de su contrato). Los choferes con horario usan la programación de turnos`)
            }
        }
    }

    let guardados = 0, borrados = 0
    await sequelize.transaction(async (transaction) => {
        for (const [id, lista] of porTrabajador) {
            const fechas = lista.map((c) => c.fecha)
            await ProgramacionDia.destroy({ where: { trabajador_id: id, fecha: fechas }, transaction })
            const nuevos = lista.filter((c) => c.trabaja !== null).map((c) => ({ trabajador_id: id, fecha: c.fecha, trabaja: c.trabaja, usuario_registro_id: usuarioId }))
            borrados += lista.length - nuevos.length
            guardados += nuevos.length
            if (nuevos.length) await ProgramacionDia.bulkCreate(nuevos, { transaction })
        }
    })
    return { guardados, sin_programar: borrados }
}

async function guardarDias({ empresa_id, cambios }, empresasPermitidas, usuarioId) {
    const empresaId = exigirEmpresa(empresa_id, empresasPermitidas)
    await exigirRol(usuarioId, empresaId, PERMISOS.GESTIONAR_FICHAS)
    return await guardarCambios(empresaId, cambios, usuarioId)
}

// Patrón que se repite (6x1, 5x2…) para uno o varios choferes; solo los días con jornada del art. 25.
async function aplicarPatron({ empresa_id, trabajador_ids, desde, hasta, trabaja, descansa, empieza = "trabajo" }, empresasPermitidas, usuarioId) {
    const empresaId = exigirEmpresa(empresa_id, empresasPermitidas)
    await exigirRol(usuarioId, empresaId, PERMISOS.GESTIONAR_FICHAS)
    const errores = P.validarPatron({ desde, hasta, trabaja, descansa, empieza })
    if (errores.length) throw new ValidationError(errores.join(". "))
    const ids = [...new Set((Array.isArray(trabajador_ids) ? trabajador_ids : []).map(Number))]
    if (ids.length === 0 || ids.some((id) => !Number.isInteger(id))) throw new ValidationError("Elige al menos un chofer")
    const dias = P.diasDePatron({ desde, hasta, trabaja, descansa, empieza })
    const trabajadores = await Trabajador.findAll({ where: { id: ids, empresa_id: empresaId }, include: [Persona] })
    if (trabajadores.length !== ids.length) throw new NotFoundError("Trabajador no encontrado")
    const cambios = []
    let omitidos = 0
    for (const t of trabajadores) {
        const porMes = new Map()
        for (const d of dias) {
            const clave = d.fecha.slice(0, 7)
            if (!porMes.has(clave)) { const [a, m] = clave.split("-").map(Number); porMes.set(clave, await diasArt25DelMes(t, a, m)) }
            if (porMes.get(clave).has(d.fecha)) cambios.push({ trabajador_id: t.id, fecha: d.fecha, trabaja: d.trabaja })
            else omitidos++
        }
    }
    if (cambios.length === 0) throw new ConflictError("Ninguno de esos días tiene una jornada del art. 25 para los choferes elegidos")
    const resultado = await guardarCambios(empresaId, cambios, usuarioId)
    return { ...resultado, choferes: trabajadores.length, omitidos }
}

// Planilla del mes (CSV): revisar y, con confirmar, guardar todo o nada.
async function importarPlanilla({ empresa_id, anio, mes, filas, confirmar }, empresasPermitidas, usuarioId) {
    const empresaId = exigirEmpresa(empresa_id, empresasPermitidas)
    await exigirRol(usuarioId, empresaId, PERMISOS.GESTIONAR_FICHAS)
    const m = exigirMes(anio, mes)
    const { relacionesVigentes, exigirFilas } = require("../remuneraciones/importacion_condiciones.service.js")
    const lista = exigirFilas(filas)
    const relaciones = await relacionesVigentes(empresaId)
    const datos = await mesProgramacion({ empresa_id: empresaId, anio: m.anio, mes: m.mes }, empresasPermitidas)
    const actuales = new Map(datos.trabajadores.map((t) => [t.trabajador_id, new Map(t.dias.filter((d) => d.trabaja !== null).map((d) => [d.fecha, d.trabaja]))]))
    const aplicables = new Map(datos.trabajadores.map((t) => [t.trabajador_id, new Set(t.dias.filter((d) => d.aplica).map((d) => d.fecha))]))
    const revision = P.revisarPlanilla({ filas: lista, anio: m.anio, mes: m.mes, relacionesPorRut: relaciones, actuales, aplica: (id, fecha) => aplicables.get(id)?.has(fecha) ?? false })
    const respuesta = { confirmado: false, total: lista.length, errores: revision.errores, cambios: revision.cambios.map((c) => ({ ...c, dias: c.dias.length })), sin_cambio: revision.sinCambio }
    if (revision.errores.length > 0 || revision.cambios.length === 0 || confirmar !== true) return respuesta
    const cambios = revision.cambios.flatMap((c) => c.dias.map((d) => ({ trabajador_id: c.trabajador_id, ...d })))
    const resultado = await guardarCambios(empresaId, cambios, usuarioId)
    return { ...respuesta, confirmado: true, ...resultado }
}

// Excel: choferes por días del mes (T, D o vacío; «—» si ese día no es del art. 25).
async function excelMes(consulta, empresasPermitidas) {
    const datos = await mesProgramacion(consulta, empresasPermitidas)
    const { crearXlsx } = require("../shared/xlsx_minimo.js")
    const encabezado = ["RUT", "Chofer", ...datos.dias.map((d) => `${d.dia} ${d.corto}`), "Trabaja", "Descansa", "Sin programar"]
    const filas = [encabezado, ...datos.trabajadores.map((t) => [t.rut, t.nombre, ...t.dias.map((d) => !d.aplica ? "—" : d.trabaja === true ? "T" : d.trabaja === false ? "D" : ""), t.trabaja, t.descansa, t.sin_programar])]
    const mesTexto = `${datos.anio}-${String(datos.mes).padStart(2, "0")}`
    return {
        archivo: await crearXlsx([
            { nombre: "Programación", filas, anchos: [13, 30, ...datos.dias.map(() => 5), 9, 9, 13] },
            { nombre: "Claves", filas: [["Clave", "Significado"], ["T", "Trabaja"], ["D", "Descansa"], ["(vacío)", "Sin programar"], ["—", "Ese día no tiene jornada del art. 25 o está fuera de su contrato"]], anchos: [10, 60] }
        ]),
        nombre: `programacion-choferes-${mesTexto}.xlsx`
    }
}

// Datos del calendario del mes de un chofer (PDF).
async function calendarioChofer({ trabajador_id, anio, mes }, empresasPermitidas) {
    const t = await Trabajador.findByPk(Number(trabajador_id), { include: [Persona] })
    if (t === null || !empresasPermitidas.includes(t.empresa_id)) throw new NotFoundError("Trabajador no encontrado")
    const datos = await mesProgramacion({ empresa_id: t.empresa_id, anio, mes }, empresasPermitidas)
    const fila = datos.trabajadores.find((x) => x.trabajador_id === t.id)
    if (!fila) throw new ConflictError("Ese trabajador no tiene una jornada del art. 25 en el mes")
    const empresa = await Empresa.findByPk(t.empresa_id)
    return { empresa, fila, anio: datos.anio, mes: datos.mes, dias: datos.dias }
}

module.exports = { diasArt25DelMes, mesProgramacion, guardarDias, aplicarPatron, importarPlanilla, excelMes, calendarioChofer }
