// Paquete CI: «Asistencia del mes» — grilla de trabajadores × días, armada desde el libro de asistencia de cada uno.
// Solo lee: para registrar usa las mismas rutas de siempre (marcas, rango, programación de días del art. 25), así que no
// cambia ningún cálculo (anticipos, resúmenes, liquidaciones siguen leyendo el libro).
const { Op } = require("sequelize")
const { Trabajador, Persona, Cargo, PeriodoRemuneracion, ResumenAsistencia } = require("../shared/associations.js")
const { NotFoundError, ValidationError } = require("../shared/errors.js")

const LETRAS = { inasistencia: "F", permiso_con_goce: "P", permiso_sin_goce: "S", vacaciones: "V", licencia_medica: "L", atraso: "A" }

function exigirMes(anio, mes) {
    const a = Number(anio), m = Number(mes)
    if (!Number.isInteger(a) || a < 2000 || a > 2100 || !Number.isInteger(m) || m < 1 || m > 12) throw new ValidationError("Indica el año y el mes")
    return { anio: a, mes: m }
}

const nombreDe = (p) => [p.nombres, p.apellido_paterno, p.apellido_materno].filter(Boolean).join(" ")

// Celda de un día del libro: lo esperado, la marca (si no está rechazada), el atraso y los avisos.
function celdaDelDia(dia) {
    const marca = dia.marca && dia.marca.estado_aprobacion !== "rechazada" ? dia.marca : null
    const tipoEsperado = dia.esperado?.tipo ?? "laboral"
    let letra = null
    if (tipoEsperado === "licencia") letra = "L"
    else if (marca && LETRAS[marca.tipo]) letra = LETRAS[marca.tipo]
    else if (marca && marca.tipo === "normal" && dia.minutosDescuento > 0) letra = "A"
    return {
        fecha: dia.fecha,
        esperado: tipoEsperado,
        programado: dia.esperado?.programado ?? undefined,
        letra,
        marca: marca ? { id: marca.id, tipo: marca.tipo, estado: marca.estado_aprobacion, hora_entrada: marca.hora_entrada ?? null, vacaciones: Boolean(marca.vacacion_id) } : null,
        atraso: dia.minutosDescuento > 0 ? dia.minutosDescuento : 0,
        // Paquete CM: nombre del feriado (también el que se trabaja por turno), para marcarlo en la grilla.
        feriado: tipoEsperado === "feriado" || dia.esperado?.festivo ? (dia.esperado?.nombre ?? "Feriado") : null,
        avisos: dia.advertencias?.length ? dia.advertencias : undefined
    }
}

function totalesDe(celdas) {
    const contar = (letra) => celdas.filter((c) => c.letra === letra && c.esperado !== "fuera_contrato").length
    return {
        fallas: contar("F"),
        permisos: contar("P"),
        sin_goce: contar("S"),
        vacaciones: contar("V"),
        licencias: contar("L"),
        minutos_atraso: celdas.reduce((s, c) => s + c.atraso, 0),
        pendientes: celdas.filter((c) => c.marca?.estado === "pendiente").length,
        avisos: celdas.filter((c) => c.avisos).length
    }
}

// Paquete CS: con ?trabajador_id= devuelve solo esa fila (la pantalla la usa para refrescar tras un movimiento).
async function mesAsistencia({ empresa_id, anio, mes, trabajador_id }, empresasPermitidas) {
    const empresaId = Number(empresa_id)
    if (!Number.isInteger(empresaId) || !empresasPermitidas.includes(empresaId)) throw new NotFoundError("Empresa no encontrada")
    const m = exigirMes(anio, mes)
    const mm = String(m.mes).padStart(2, "0")
    const ultimo = new Date(Date.UTC(m.anio, m.mes, 0)).getUTCDate()
    const primerDia = `${m.anio}-${mm}-01`
    const ultimoDia = `${m.anio}-${mm}-${String(ultimo).padStart(2, "0")}`

    const { libroDelTrabajador } = require("./libro_asistencia.service.js")
    const { diasArt25DelMes } = require("./programacion_dias.service.js")
    const { centrosDelPeriodo } = require("../empresas/centro_costo.service.js")

    const trabajadores = await Trabajador.findAll({
        where: {
            empresa_id: empresaId,
            estado: { [Op.ne]: "postulante" },
            fecha_ingreso: { [Op.lte]: ultimoDia },
            [Op.or]: [{ fecha_termino: null }, { fecha_termino: { [Op.gte]: primerDia } }],
            ...(trabajador_id !== undefined && trabajador_id !== "" ? { id: Number(trabajador_id) || 0 } : {})
        },
        include: [Persona]
    })
    // Paquete CS: las consultas generales del mes van en paralelo (en serie se suma la demora de cada viaje a la base).
    const ids = trabajadores.map((t) => t.id)
    const [centros, listaCargos, periodo] = await Promise.all([
        centrosDelPeriodo({ empresa_id: empresaId, anio: m.anio, mes: m.mes }, ids),
        Cargo.findAll({ where: { empresa_id: empresaId }, attributes: ["id", "nombre"] }),
        PeriodoRemuneracion.findOne({ where: { empresa_id: empresaId, anio: m.anio, mes: m.mes } })
    ])
    const cargos = new Map(listaCargos.map((c) => [c.id, c.nombre]))
    // Paquete CK: el cierre del mes de cada trabajador es su resumen aprobado del periodo.
    // Paquete CP: horas extra del mes en Variables (pendientes de aprobar y aprobadas), para el panel del cierre.
    const [listaResumenes, horasExtra] = periodo === null ? [[], null] : await Promise.all([
        ResumenAsistencia.findAll({ where: { periodo_id: periodo.id, trabajador_id: ids }, attributes: ["trabajador_id", "estado", "fecha_aprobacion"] }),
        require("../remuneraciones/variable_periodo.service.js").horasExtraDelPeriodo(periodo.id, ids)
    ])
    const resumenes = new Map(listaResumenes.map((r) => [r.trabajador_id, r]))

    // Paquete CS: hasta 8 trabajadores a la vez (cada libro son ~10 consultas; en serie se suma la demora de cada una).
    const { enParalelo } = require("../shared/en_paralelo.js")
    const filas = await enParalelo(trabajadores, 8, async (t) => {
        const libro = await libroDelTrabajador(t, m.anio, m.mes, undefined, { conSemanas: false })
        const celdas = libro.dias.map(celdaDelDia)
        // Art. 25: los días que se pueden programar como trabajo o descanso (también los feriados).
        if (libro.tramos?.some((tr) => tr.tipo === "art25")) {
            const aplica = await diasArt25DelMes(t, m.anio, m.mes)
            for (const c of celdas) if (aplica.has(c.fecha)) c.art25 = true
        }
        const jornadas = [...new Set((libro.tramos ?? []).map((tr) => tr.nombre).filter(Boolean))]
        const centro = centros.get(t.id)
        return {
            trabajador_id: t.id,
            nombre: nombreDe(t.Persona),
            rut: `${t.Persona.rut}-${t.Persona.dv}`,
            cargo: libro.contrato?.cargo_id ? cargos.get(libro.contrato.cargo_id) ?? null : null,
            centro: centro ? { id: centro.id, nombre: centro.nombre } : null,
            jornada: jornadas.join(" / ") || null,
            sin_contrato: libro.contrato === null,
            dias: celdas,
            totales: totalesDe(celdas),
            cerrado: resumenes.get(t.id)?.estado === "aprobado",
            fecha_cierre: resumenes.get(t.id)?.estado === "aprobado" ? resumenes.get(t.id).fecha_aprobacion : null
        }
    })
    filas.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
    const DIAS_CORTOS = ["", "lu", "ma", "mi", "ju", "vi", "sá", "do"]
    const dias = Array.from({ length: ultimo }, (_, i) => {
        const fecha = `${m.anio}-${mm}-${String(i + 1).padStart(2, "0")}`
        const diaSemana = new Date(`${fecha}T00:00:00Z`).getUTCDay() || 7
        return { fecha, dia: i + 1, diaSemana, corto: DIAS_CORTOS[diaSemana] }
    })
    return { empresa_id: empresaId, anio: m.anio, mes: m.mes, periodo: periodo ? { id: periodo.id, estado: periodo.estado } : null, horas_extra: horasExtra, dias, trabajadores: filas }
}

module.exports = { LETRAS, celdaDelDia, totalesDe, mesAsistencia }
