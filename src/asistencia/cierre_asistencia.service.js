// Paquete CK: cierre mensual de la asistencia (etapa 3). Reemplaza «generar» y «aprobar» resúmenes: cerrar a un
// trabajador genera su resumen y sus horas extra desde el libro (como antes) y deja el resumen aprobado en un paso.
// - No se cierra a quien tiene marcas pendientes de aprobación en el mes (decisión de Daniel: obliga a revisarlas).
// - Cerrado, las marcas de ese mes no se tocan hasta reabrir (exigirAsistenciaAbierta en asistencia.service).
// - Solo ADMIN y JEFE_RRHH (APROBAR_ASISTENCIA) cierran y reabren.
// Las vacaciones y licencias del mes siguen pudiendo cambiar y, como antes, devuelven el resumen a pendiente: el
// trabajador queda abierto y se vuelve a cerrar.
const { Trabajador, Persona, PeriodoRemuneracion, ResumenAsistencia } = require("../shared/associations.js")
const { NotFoundError, ConflictError, ValidationError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { sequelize } = require("../shared/database.js")

const NOMBRES_MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]
const nombreDe = (p) => [p.nombres, p.apellido_paterno, p.apellido_materno].filter(Boolean).join(" ")

class Bloqueo extends Error {}

async function periodoAbiertoDelMes(datos, empresasPermitidas, usuarioId) {
    const empresaId = Number(datos.empresa_id)
    if (!Number.isInteger(empresaId) || !empresasPermitidas.includes(empresaId)) {
        throw new NotFoundError("Empresa no encontrada")
    }
    const anio = Number(datos.anio), mes = Number(datos.mes)
    if (!Number.isInteger(anio) || !Number.isInteger(mes) || mes < 1 || mes > 12) {
        throw new ValidationError("Indica el año y el mes")
    }
    await exigirRol(usuarioId, empresaId, PERMISOS.APROBAR_ASISTENCIA)
    const periodo = await PeriodoRemuneracion.findOne({ where: { empresa_id: empresaId, anio, mes } })
    if (periodo === null) {
        throw new ConflictError(`No hay periodo de remuneraciones de ${NOMBRES_MES[mes - 1]} ${anio}: ábrelo primero en Periodo`)
    }
    if (periodo.estado !== "abierto") {
        throw new ConflictError("El periodo de remuneraciones de ese mes está cerrado")
    }
    return periodo
}

async function cerrarMes(datos, empresasPermitidas, usuarioId) {
    const periodo = await periodoAbiertoDelMes(datos, empresasPermitidas, usuarioId)
    const { trabajadoresDelPeriodo } = require("../remuneraciones/periodo_remuneracion.service.js")
    const { generarParaTrabajador, conceptosDeHoras } = require("./resumen_asistencia.service.js")

    let trabajadores = await trabajadoresDelPeriodo(periodo)
    if (Array.isArray(datos.trabajadores)) {
        const pedidos = new Set(datos.trabajadores.map(Number))
        trabajadores = trabajadores.filter((t) => pedidos.has(t.id))
        if (trabajadores.length === 0) {
            throw new NotFoundError("Ninguno de esos trabajadores está en el periodo")
        }
    }
    const personas = new Map((await Persona.findAll({ where: { id: trabajadores.map((t) => t.persona_id) } })).map((p) => [p.id, p]))
    const conceptos = await conceptosDeHoras()

    const resultados = []
    for (const trabajador of trabajadores) {
        const fila = { trabajador_id: trabajador.id, nombre: nombreDe(personas.get(trabajador.persona_id) ?? {}) }
        try {
            await sequelize.transaction(async (transaction) => {
                const resumen = await ResumenAsistencia.findOne({ where: { periodo_id: periodo.id, trabajador_id: trabajador.id }, transaction })
                if (resumen?.estado === "aprobado") {
                    fila.estado = "ya_cerrado"
                    return
                }
                const generado = await generarParaTrabajador(trabajador, periodo, conceptos, usuarioId, transaction)
                if (generado.marcas_pendientes > 0) {
                    throw new Bloqueo(`tiene ${generado.marcas_pendientes} marca(s) pendiente(s) de aprobación`)
                }
                await ResumenAsistencia.update(
                    { estado: "aprobado", aprobado_por_id: usuarioId, fecha_aprobacion: new Date(), diferencias_libro: null },
                    { where: { periodo_id: periodo.id, trabajador_id: trabajador.id }, transaction }
                )
                fila.estado = "cerrado"
                const avisos = []
                if (generado.dias_con_advertencias > 0) avisos.push(`${generado.dias_con_advertencias} día(s) con avisos en el libro`)
                if (generado.turnos?.pendientes > 0) avisos.push(`${generado.turnos.pendientes} turno(s) de conducción pendiente(s): no cuentan en las horas extra`)
                if (avisos.length) fila.avisos = avisos
            })
        } catch (error) {
            fila.estado = "bloqueado"
            fila.motivo = error instanceof Bloqueo || error.statusCode ? error.message : "no se pudo cerrar"
            if (!(error instanceof Bloqueo) && !error.statusCode) console.error("cierre de asistencia:", error)
        }
        resultados.push(fila)
    }

    // Desde Pendientes se cierra a un solo trabajador: si no se pudo, que la acción falle con el motivo.
    if (Array.isArray(datos.trabajadores) && resultados.length === 1 && resultados[0].estado === "bloqueado") {
        throw new ConflictError(`No se cerró: ${resultados[0].motivo}`)
    }

    const contar = (estado) => resultados.filter((r) => r.estado === estado).length
    return { periodo_id: periodo.id, cerrados: contar("cerrado"), ya_cerrados: contar("ya_cerrado"), bloqueados: contar("bloqueado"), resultados }
}

async function reabrirMes(datos, empresasPermitidas, usuarioId) {
    const periodo = await periodoAbiertoDelMes(datos, empresasPermitidas, usuarioId)
    const trabajador = await Trabajador.findByPk(datos.trabajador_id)
    if (trabajador === null || trabajador.empresa_id !== periodo.empresa_id) {
        throw new NotFoundError("Trabajador no encontrado")
    }
    const resumen = await ResumenAsistencia.findOne({ where: { periodo_id: periodo.id, trabajador_id: trabajador.id } })
    if (resumen === null || resumen.estado !== "aprobado") {
        throw new ConflictError("La asistencia de ese trabajador no está cerrada")
    }
    await resumen.update({ estado: "pendiente", aprobado_por_id: null, fecha_aprobacion: null })
    return { trabajador_id: trabajador.id, estado: "abierto" }
}

module.exports = { cerrarMes, reabrirMes }
