// Paquete CQ: importar los turnos de conducción desde el informe del GPS (.xls masivo con una hoja por conductor
// «RUT_MM-AAAA», o el individual «Asistencia_RUT_desde_hasta.xls»). Primero se revisa (vista previa) y después se
// importa. Ver gps_turnos.js para cómo se arman los turnos.
// - El RUT (sin dígito verificador) identifica al trabajador de la empresa; debe tener jornada del art. 25 en el mes.
// - Reimportar el mes reemplaza los turnos del GPS que siguen pendientes; los aprobados se conservan y lo repetido se
//   salta.
// - Aprobación (decisión de Daniel): como la asistencia, si importa la jefatura (ADMIN, JEFE_RRHH) quedan aprobados,
//   salvo los que tienen alertas (conducción continua de más de 5 h, poco descanso, etc.), que quedan pendientes. Si
//   importa RRHH o el digitador, todos pendientes.
const { Op } = require("sequelize")
const { Trabajador, Persona, TurnoConduccion, PeriodoRemuneracion } = require("../shared/associations.js")
const { NotFoundError, ConflictError, ValidationError } = require("../shared/errors.js")
const { exigirRol, tieneRol, PERMISOS } = require("../shared/permisos.js")
const { leerPlanilla, ErrorDeArchivo } = require("../shared/xls_lector.js")
const { turnosDelGps, rutYMes } = require("./gps_turnos.js")
const { calcularTurno } = require("./calculo_turnos.js")
const { rangoDelMes } = require("./libro_asistencia.service.js")

const TAMANO_MAXIMO = 8 * 1024 * 1024
const NOMBRE_PAUSA = "Espera dentro del servicio (a disposición)"
const nombreDe = (p) => [p?.nombres, p?.apellido_paterno, p?.apellido_materno].filter(Boolean).join(" ")
const textoMes = (mes) => `${mes.slice(5, 7)}-${mes.slice(0, 4)}`

function leerArchivo(datos) {
    if (typeof datos.contenido !== "string" || datos.contenido.length === 0) {
        throw new ValidationError("Sube el archivo del GPS")
    }
    const buffer = Buffer.from(datos.contenido, "base64")
    if (buffer.length > TAMANO_MAXIMO) {
        throw new ValidationError("El archivo es demasiado grande (máximo 8 MB)")
    }
    try {
        return leerPlanilla(buffer)
    } catch (error) {
        if (error instanceof ErrorDeArchivo) throw new ValidationError(error.message)
        throw new ValidationError("No se pudo leer el archivo: sube el .xls tal como lo descarga la plataforma del GPS")
    }
}

// La relación de esa persona que está vigente en el mes (o la más reciente).
function trabajadorDelMes(lista, primerDia, ultimoDia) {
    const vigentes = lista.filter((t) => t.estado !== "postulante" && String(t.fecha_ingreso) <= ultimoDia && (!t.fecha_termino || String(t.fecha_termino) >= primerDia))
    return (vigentes.length ? vigentes : lista).sort((a, b) => String(b.fecha_ingreso).localeCompare(String(a.fecha_ingreso)))[0] ?? null
}

async function importarGps(datos, empresasPermitidas, usuarioId) {
    const empresaId = Number(datos?.empresa_id)
    if (!Number.isInteger(empresaId) || !empresasPermitidas.includes(empresaId)) {
        throw new NotFoundError("Empresa no encontrada")
    }
    await exigirRol(usuarioId, empresaId, PERMISOS.REGISTRAR_ASISTENCIA)
    const confirmar = datos.confirmar === true
    const nombreArchivo = String(datos.nombre ?? "").slice(0, 200)

    // Hojas con RUT y mes (las que no lo tienen se ignoran; si ninguna lo tiene, el archivo no es el informe).
    const hojas = leerArchivo(datos)
        .map((hoja) => ({ hoja, id: rutYMes(hoja.nombre, nombreArchivo) }))
        .filter((h) => h.id !== null)
    if (hojas.length === 0) {
        throw new ValidationError("No encuentro el RUT del conductor: en el informe masivo cada hoja se llama «RUT_MM-AAAA»; en el individual, el archivo «Asistencia_RUT_desde_hasta.xls» (no le cambies el nombre)")
    }
    const meses = [...new Set(hojas.map((h) => h.id.mes))]
    if (meses.length > 1) {
        throw new ValidationError(`El archivo trae más de un mes (${meses.map(textoMes).join(", ")}): descarga un mes por archivo`)
    }
    const mes = meses[0]
    const anio = Number(mes.slice(0, 4))
    const numeroMes = Number(mes.slice(5, 7))
    const { primerDia, ultimoDia } = rangoDelMes(anio, numeroMes)
    const periodo = await PeriodoRemuneracion.findOne({ where: { empresa_id: empresaId, anio, mes: numeroMes } })
    if (periodo !== null && periodo.estado !== "abierto") {
        throw new ConflictError(`El periodo de remuneraciones de ${textoMes(mes)} está cerrado`)
    }

    const turnosServicio = require("./turno_conduccion.service.js")
    const tiposLista = await turnosServicio.listarTiposEspera(empresaId, empresasPermitidas)
    const tipos = new Map(tiposLista.map((t) => [t.id, t.toJSON()]))
    const tipoPausa = tiposLista.find((t) => t.activo !== false && t.nombre === NOMBRE_PAUSA)
        ?? tiposLista.find((t) => t.activo !== false && t.imputable === true && t.clase === "otro")
        ?? null
    const jefatura = await tieneRol(usuarioId, empresaId, PERMISOS.APROBAR_ASISTENCIA)

    const ruts = [...new Set(hojas.map((h) => h.id.rut))]
    const personas = await Persona.findAll({ where: { empresa_id: empresaId, rut: ruts } })
    const trabajadores = personas.length === 0 ? [] : await Trabajador.findAll({ where: { empresa_id: empresaId, persona_id: personas.map((p) => p.id) }, include: [Persona] })

    const conductores = []
    for (const { hoja, id } of hojas) {
        const gps = turnosDelGps(hoja.filas, mes, { unirPausas: tipoPausa !== null })
        const persona = personas.find((p) => String(p.rut) === id.rut)
        const trabajador = persona ? trabajadorDelMes(trabajadores.filter((t) => t.persona_id === persona.id), primerDia, ultimoDia) : null
        const fila = {
            rut: id.rut,
            hoja: hoja.nombre,
            trabajador_id: trabajador?.id ?? null,
            nombre: persona ? nombreDe(persona) : null,
            turnos: gps.turnos.length,
            horas: Math.round(gps.turnos.reduce((s, t) => s + t.minutos, 0) / 60 * 10) / 10,
            otros_meses: gps.otrosMeses,
            avisos: gps.avisos,
            alertas: 0,
            estado: "listo"
        }
        conductores.push(fila)
        if (gps.eventos === 0 || gps.turnos.length === 0) {
            fila.estado = "sin_registros"
            continue
        }
        if (!trabajador) {
            fila.estado = "no_encontrado"
            fila.motivo = "El RUT no está entre los trabajadores de la empresa"
            continue
        }
        const contexto = await turnosServicio.contextoDelMes(trabajador, anio, numeroMes)
        if (contexto.jornada === null) {
            fila.estado = "sin_art25"
            fila.motivo = "No tiene jornada del art. 25 en el mes"
            continue
        }

        const armados = gps.turnos.map((t) => turnosServicio.datosDelTurno({
            fecha: t.fecha,
            hora_inicio: t.hora_inicio,
            hora_fin: t.hora_fin,
            servicio: `GPS ${t.patentes.join(", ")}`.trim(),
            observaciones: `Importado del GPS (${t.conducciones} conducción${t.conducciones > 1 ? "es" : ""})`,
            pausas: tipoPausa === null ? [] : t.pausas.map((p) => ({ tipo_espera_id: tipoPausa.id, inicio: p.inicio, fin: p.fin, causa: "Pausa entre conducciones (GPS)" }))
        }))
        fila.alertas = armados.filter((d) => calcularTurno(d, tipos, { conduce: contexto.conduce }).alertas.length > 0).length
        // Vista previa: los días que el libro no permite (fuera de contrato, licencia, falta, vacaciones...).
        const noPermitidos = armados
            .map((d) => ({ fecha: d.fecha, hora_inicio: d.hora_inicio, hora_fin: d.hora_fin, motivo: turnosServicio.motivoParaNoRegistrar(contexto.libro, contexto.jornada, d.fecha) }))
            .filter((d) => d.motivo)
        fila.no_permitidos = noPermitidos.length
        if (!confirmar) {
            fila.omitidos = noPermitidos
        }

        const existentes = await TurnoConduccion.findAll({ where: { trabajador_id: trabajador.id, fecha: { [Op.between]: [primerDia, ultimoDia] } } })
        fila.ya_importados = existentes.filter((t) => t.fuente === "gps").length
        if (!confirmar) {
            continue
        }

        // Importar: primero se quitan los del GPS pendientes del mes (se vuelven a crear desde el archivo).
        fila.reemplazados = await TurnoConduccion.destroy({ where: { trabajador_id: trabajador.id, fuente: "gps", estado_aprobacion: "pendiente", fecha: { [Op.between]: [primerDia, ultimoDia] } } })
        const aprobadosGps = new Set(existentes.filter((t) => t.fuente === "gps" && t.estado_aprobacion === "aprobado").map((t) => `${t.fecha}|${t.hora_inicio}|${t.hora_fin}`))
        fila.aprobados = 0
        fila.pendientes = 0
        fila.repetidos = 0
        fila.omitidos = []
        for (const turno of armados) {
            if (aprobadosGps.has(`${turno.fecha}|${turno.hora_inicio}|${turno.hora_fin}`)) {
                fila.repetidos++
                continue
            }
            try {
                const calculo = await turnosServicio.validarTurno(trabajador, turno, null, { ...contexto, tipos })
                const aprobado = jefatura && calculo.alertas.length === 0
                await TurnoConduccion.create({
                    ...turno,
                    trabajador_id: trabajador.id,
                    fuente: "gps",
                    estado_aprobacion: aprobado ? "aprobado" : "pendiente",
                    aprobado_por_id: aprobado ? usuarioId : null,
                    usuario_registro_id: usuarioId
                })
                if (aprobado) fila.aprobados++
                else fila.pendientes++
            } catch (error) {
                if (!(error instanceof ValidationError || error instanceof ConflictError)) throw error
                fila.omitidos.push({ fecha: turno.fecha, hora_inicio: turno.hora_inicio, hora_fin: turno.hora_fin, motivo: error.message })
            }
        }
        fila.estado = "importado"
    }

    // Primero lo que necesita atención (RUT no encontrado, sin art. 25), al final las hojas sin registros.
    const orden = { no_encontrado: 0, sin_art25: 1, listo: 2, importado: 2, sin_registros: 3 }
    conductores.sort((a, b) => orden[a.estado] - orden[b.estado] || (a.nombre ?? "").localeCompare(b.nombre ?? "", "es") || a.rut.localeCompare(b.rut))
    const suma = (campo, lista = conductores) => lista.reduce((s, c) => s + (c[campo] ?? 0), 0)
    const listos = conductores.filter((c) => ["listo", "importado"].includes(c.estado))
    return {
        mes,
        confirmado: confirmar,
        pausas_unidas: tipoPausa !== null,
        aprueba_jefatura: jefatura,
        totales: {
            conductores: listos.length,
            turnos: suma("turnos", listos),
            horas: Math.round(suma("horas", listos) * 10) / 10,
            alertas: suma("alertas", listos),
            no_permitidos: suma("no_permitidos", listos),
            no_encontrados: conductores.filter((c) => c.estado === "no_encontrado").length,
            sin_art25: conductores.filter((c) => c.estado === "sin_art25").length,
            sin_registros: conductores.filter((c) => c.estado === "sin_registros").length,
            ...(confirmar ? { aprobados: suma("aprobados"), pendientes: suma("pendientes"), repetidos: suma("repetidos"), omitidos: conductores.reduce((s, c) => s + (c.omitidos?.length ?? 0), 0) } : {})
        },
        conductores
    }
}

module.exports = { importarGps }
