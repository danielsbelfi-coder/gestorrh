const { Jornada, ContratoTrabajo } = require("../shared/associations.js")
const { NotFoundError, ConflictError, ValidationError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { validarJornada } = require("./jornada_legal.js")

function hoyChile() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
}

function validarNombre(nombre) {
    const texto = String(nombre ?? "").trim()
    if (texto === "" || texto.length > 80) {
        throw new ValidationError("El nombre de la jornada es obligatorio y no puede superar los 80 caracteres")
    }
    return texto
}

const CAMPOS_CICLO = ["colacion_imputable", "tipo", "ciclo_dias", "inicio_ciclo", "resolucion_numero", "resolucion_fecha", "resolucion_vigencia_hasta", "horas_mensuales", "dias_trabajados", "festivos", "festivo_compensacion"]

// Paquete AD: festivos que caen en un día de trabajo. «turno»: se trabajan según la jornada (art. 38: exceptuados del
// descanso o sistemas de turnos) y cada uno se compensa con un día de descanso o se paga con recargo (art. 38 inc. 5°).
// Por defecto se trabajan en el sistema excepcional y el bisemanal; en las demás, se descansan.
const FESTIVOS = ["descanso", "turno"]
const COMPENSACIONES_FESTIVO = ["descanso", "pago"]

function camposFestivos(datos, tipo) {
    if (tipo === "art25") {
        return { festivos: "descanso", festivo_compensacion: "descanso" }
    }
    const festivos = datos.festivos ?? (["excepcional", "bisemanal"].includes(tipo) ? "turno" : "descanso")
    const compensacion = datos.festivo_compensacion ?? "descanso"
    if (!FESTIVOS.includes(festivos)) {
        throw new ValidationError("Indica si los festivos en día de trabajo se descansan o se trabajan según el turno")
    }
    if (!COMPENSACIONES_FESTIVO.includes(compensacion)) {
        throw new ValidationError("El festivo trabajado se compensa con un día de descanso o se paga con recargo")
    }
    return { festivos, festivo_compensacion: compensacion }
}

// Paquete AL: días adicionales de descanso al año de la resolución del sistema excepcional (D.S. 48). Vacío = sin días.
function diasAdicionales(valor, tipo) {
    if (tipo !== "excepcional" || valor === undefined || valor === null || String(valor).trim() === "") {
        return null
    }
    const dias = Number(String(valor).replace(",", "."))
    if (!Number.isFinite(dias) || dias < 0 || dias > 30) {
        throw new ValidationError("Los días adicionales de descanso deben ser un número entre 0 y 30")
    }
    return dias > 0 ? Math.round(dias * 100) / 100 : null
}

// Valida la distribución (días, tipo legal y ciclo) contra el máximo legal de hoy; devuelve los campos calculados
// y las advertencias. La jornada semanal no guarda inicio de ciclo ni resolución.
function camposDeDias(datos) {
    const tipo = datos.tipo ?? "semanal"
    const opciones = { ...datos, tipo }
    const resultado = validarJornada(datos.dias, hoyChile(), opciones)
    if (resultado.errores.length > 0) {
        throw new ValidationError(resultado.errores.join(". "))
    }
    const excepcional = tipo === "excepcional"
    const sinCiclo = tipo === "semanal" || tipo === "art25"
    return {
        campos: {
            tipo,
            dias: resultado.dias,
            ciclo_dias: resultado.cicloDias,
            inicio_ciclo: sinCiclo || !String(datos.inicio_ciclo ?? "").trim() ? null : String(datos.inicio_ciclo).slice(0, 10),
            horas_mensuales: tipo === "art25" ? resultado.horasMensuales : null,
            resolucion_numero: excepcional ? String(datos.resolucion_numero).trim() : null,
            resolucion_fecha: excepcional ? String(datos.resolucion_fecha).slice(0, 10) : null,
            resolucion_vigencia_hasta: excepcional ? String(datos.resolucion_vigencia_hasta).slice(0, 10) : null,
            dias_adicionales_feriado: diasAdicionales(datos.dias_adicionales_feriado, tipo),
            horas_semanales: resultado.horasSemanales,
            dias_trabajados: resultado.diasTrabajados,
            ...camposFestivos(datos, tipo)
        },
        advertencias: resultado.advertencias
    }
}

async function listarJornadas(empresaId, empresasPermitidas) {
    if (!empresasPermitidas.includes(empresaId)) {
        throw new NotFoundError("Empresa no encontrada")
    }
    return await Jornada.findAll({ where: { empresa_id: empresaId }, order: [["nombre", "ASC"]] })
}

async function obtenerJornadaPermitida(id, empresasPermitidas) {
    const jornada = await Jornada.findByPk(id)
    if (jornada === null || !empresasPermitidas.includes(jornada.empresa_id)) {
        throw new NotFoundError("Jornada no encontrada")
    }
    return jornada
}

async function crearJornada(datos, empresasPermitidas, usuarioId) {
    const empresaId = Number(datos?.empresa_id)
    if (!empresasPermitidas.includes(empresaId)) {
        throw new NotFoundError("Empresa no encontrada")
    }
    await exigirRol(usuarioId, empresaId, PERMISOS.GESTIONAR_JORNADAS)

    const nombre = validarNombre(datos.nombre)
    const { campos, advertencias } = camposDeDias(datos)

    try {
        const jornada = await Jornada.create({ empresa_id: empresaId, nombre, ...campos })
        return { jornada, advertencias }
    } catch (error) {
        if (error.name === "SequelizeUniqueConstraintError") {
            throw new ConflictError("Ya existe una jornada con ese nombre en la empresa")
        }
        throw error
    }
}

// Paquete BU: campos que definen la distribución (los de la resolución no: se renuevan sin cambiar el horario).
const CAMPOS_DISTRIBUCION = ["tipo", "ciclo_dias", "inicio_ciclo", "horas_mensuales", "festivos", "festivo_compensacion"]
const normalizarDias = (dias) => JSON.stringify((dias ?? []).map((d) => ({
    dia: Number(d.dia), trabaja: Boolean(d.trabaja), entrada: d.trabaja ? String(d.entrada ?? "").slice(0, 5) : null, salida: d.trabaja ? String(d.salida ?? "").slice(0, 5) : null,
    colacion: d.trabaja ? Number(d.colacion ?? 0) : 0, colacion_imputable: d.trabaja ? d.colacion_imputable === true : false
})))
const valorCampo = (v) => (v === null || v === undefined || v === "" ? null : String(v).slice(0, 10))
function cambiaDistribucion(actual, nuevos) {
    if ("dias" in nuevos && normalizarDias(actual.dias) !== normalizarDias(nuevos.dias)) return true
    return CAMPOS_DISTRIBUCION.some((campo) => campo in nuevos && (campo === "horas_mensuales" ? Number(actual[campo] ?? 0) !== Number(nuevos[campo] ?? 0) : valorCampo(actual[campo]) !== valorCampo(nuevos[campo])))
}

// Contratos vigentes o terminados (no anulados) que tienen la jornada: como principal, alternativa, por anexo (firmado o
// pendiente) o en la programación de turnos. Devuelve los nombres de los trabajadores.
async function usosDeJornada(jornadaId) {
    const { Op } = require("sequelize")
    const { ContratoAnexo, ProgramacionTurno, Trabajador, Persona } = require("../shared/associations.js")
    const id = Number(jornadaId)
    const porAnexo = (await ContratoAnexo.findAll({ where: { campo_modificado: ["jornada_id", "jornada_alternativa"], valor_nuevo: String(id), estado_firma: { [Op.ne]: "rechazado" } }, attributes: ["contrato_id"] })).map((a) => a.contrato_id)
    const contratos = await ContratoTrabajo.findAll({
        where: { estado: { [Op.ne]: "anulado" }, [Op.or]: [{ jornada_id: id }, { jornadas_alternativas: { [Op.contains]: [id] } }, { id: porAnexo }] },
        attributes: ["id", "trabajador_id"]
    })
    // Programaciones de trabajadores con algún contrato no anulado.
    const conProgramacion = (await ProgramacionTurno.findAll({ where: { jornada_id: id }, attributes: ["trabajador_id"] })).map((p) => p.trabajador_id)
    const programados = conProgramacion.length === 0 ? [] : (await ContratoTrabajo.findAll({ where: { trabajador_id: conProgramacion, estado: { [Op.ne]: "anulado" } }, attributes: ["trabajador_id"] })).map((c) => c.trabajador_id)
    const ids = [...new Set([...contratos.map((c) => c.trabajador_id), ...programados])]
    if (ids.length === 0) return []
    const trabajadores = await Trabajador.findAll({ where: { id: ids }, include: [Persona] })
    return trabajadores.map((t) => [t.Persona.nombres, t.Persona.apellido_paterno].filter(Boolean).join(" "))
}

// Si la jornada ya está asignada a contratos, sus días no se cambian: cambiar el horario de un contrato
// requiere un anexo, así que se crea otra jornada y se asigna con anexo. El nombre sí se puede cambiar.
async function actualizarJornada(id, datos, empresasPermitidas, usuarioId) {
    const jornada = await obtenerJornadaPermitida(id, empresasPermitidas)
    await exigirRol(usuarioId, jornada.empresa_id, PERMISOS.GESTIONAR_JORNADAS)

    const cambios = {}
    let advertencias = []

    if (datos?.nombre !== undefined) {
        cambios.nombre = validarNombre(datos.nombre)
    }
    // Los días adicionales (D.S. 48) se pueden corregir aunque la jornada esté asignada: vienen de la resolución.
    if (datos?.dias_adicionales_feriado !== undefined) {
        cambios.dias_adicionales_feriado = diasAdicionales(datos.dias_adicionales_feriado, datos.tipo ?? jornada.tipo)
    }
    // Cambiar los días o cualquier dato del ciclo cambia la distribución: se valida todo junto, completando con lo
    // que ya tiene la jornada.
    if (datos?.dias !== undefined || CAMPOS_CICLO.some((campo) => datos?.[campo] !== undefined)) {
        const actual = jornada.toJSON()
        const completos = { dias: actual.dias }
        for (const campo of CAMPOS_CICLO) {
            completos[campo] = actual[campo]
        }
        const resultado = camposDeDias({ ...completos, ...datos })
        // Paquete BU: solo se bloquea si cambia la distribución (la pantalla siempre reenvía los días) y la usan contratos
        // vigentes o terminados (no los anulados). Los datos de la resolución (número, fechas) se pueden actualizar.
        if (cambiaDistribucion(actual, resultado.campos)) {
            const usos = await usosDeJornada(jornada.id)
            if (usos.length > 0) {
                const nombres = usos.slice(0, 3).join(", ") + (usos.length > 3 ? ` y ${usos.length - 3} más` : "")
                throw new ConflictError(`La jornada está en contratos vigentes o terminados de ${nombres}: su horario no se puede cambiar (los contratos anulados no cuentan). Crea una jornada nueva y asígnala con un anexo. El nombre y los datos de la resolución sí se pueden cambiar.`)
            }
        }
        Object.assign(cambios, resultado.campos)
        advertencias = resultado.advertencias
    }

    try {
        return { jornada: await jornada.update(cambios), advertencias }
    } catch (error) {
        if (error.name === "SequelizeUniqueConstraintError") {
            throw new ConflictError("Ya existe una jornada con ese nombre en la empresa")
        }
        throw error
    }
}

async function cambiarEstadoJornada(id, activo, empresasPermitidas, usuarioId) {
    const jornada = await obtenerJornadaPermitida(id, empresasPermitidas)
    await exigirRol(usuarioId, jornada.empresa_id, PERMISOS.GESTIONAR_JORNADAS)
    if (jornada.activo === activo) {
        throw new ConflictError(activo ? "La jornada ya está activa" : "La jornada ya está inactiva")
    }
    return await jornada.update({ activo })
}

module.exports = {
    cambiaDistribucion,
    listarJornadas,
    obtenerJornadaPermitida,
    crearJornada,
    actualizarJornada,
    cambiarEstadoJornada
}
