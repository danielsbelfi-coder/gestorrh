// Paquete CQ: del informe del GPS (eventos con fecha y hora) a turnos de conducción. Funciones puras.
// Decisiones de Daniel:
// - Solo cuentan las conducciones. «Inicio/Término Operación» se toma igual que una conducción; el inicio y término de
//   jornada no se usan (cada conductor los marca distinto: por día o por el turno completo).
// - Una pausa de hasta 30 minutos entre dos conducciones queda dentro del mismo turno como espera a disposición.
// - El turno se asigna al día en que empieza; solo se importan los del mes elegido.

const PAUSA_MAXIMA_UNIDA = 30
const MINUTOS_DIA = 1440

const normalizar = (texto) => String(texto ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim()

// «25/11/2026 21:47:15» o «25-11-2026 21:47:15» → minutos desde 1970 (hora local, sin zona) y la fecha ISO.
function leerFechaHora(texto) {
    const m = String(texto ?? "").trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/)
    if (!m) return null
    const [, d, mes, a, h, min, s] = m.map(Number)
    if (mes < 1 || mes > 12 || d < 1 || d > 31 || h > 23 || min > 59) return null
    const ms = Date.UTC(a, mes - 1, d, h, min, s || 0)
    return Math.round(ms / 60000)
}

const fechaDe = (minutos) => new Date(minutos * 60000).toISOString().slice(0, 10)
const horaDe = (minutos) => new Date(minutos * 60000).toISOString().slice(11, 16)

// Tipo de evento a partir del texto: { clase: "conduccion" | "jornada", borde: "inicio" | "termino" } o null.
function tipoDeEvento(texto) {
    const t = normalizar(texto)
    const borde = t.startsWith("inicio") ? "inicio" : t.startsWith("termino") ? "termino" : null
    if (!borde) return null
    if (t.includes("conduccion") || t.includes("operacion")) return { clase: "conduccion", borde }
    if (t.includes("jornada")) return { clase: "jornada", borde }
    return null
}

// Eventos de una hoja: recorre cada fila y toma cada celda que nombra un evento, con la fecha de la celda siguiente
// y la patente de la que sigue (sirve para el formato masivo, de 3 columnas, y para el individual, de 4 por evento).
function eventosDeFilas(filas) {
    const eventos = []
    for (const fila of filas ?? []) {
        for (let c = 0; c < fila.length; c++) {
            const tipo = tipoDeEvento(fila[c])
            if (!tipo) continue
            const minutos = leerFechaHora(fila[c + 1])
            if (minutos === null) continue
            eventos.push({ ...tipo, minutos, patente: String(fila[c + 2] ?? "").trim() || null })
        }
    }
    // El informe individual repite un evento en filas distintas solo si es otro; se ordena por hora por si acaso.
    return eventos.sort((a, b) => a.minutos - b.minutos)
}

// Conducciones (inicio-término) y avisos de las que quedaron sin pareja.
function conducciones(eventos) {
    const lista = []
    const avisos = []
    let abierta = null
    for (const e of eventos) {
        if (e.clase !== "conduccion") continue
        if (e.borde === "inicio") {
            if (abierta) avisos.push(`Conducción iniciada el ${fechaCorta(abierta.minutos)} a las ${horaDe(abierta.minutos)} sin término: no se importa`)
            abierta = e
        } else if (abierta) {
            lista.push({ inicio: abierta.minutos, fin: e.minutos, patentes: [...new Set([abierta.patente, e.patente].filter(Boolean))] })
            abierta = null
        } else {
            avisos.push(`Término de conducción el ${fechaCorta(e.minutos)} a las ${horaDe(e.minutos)} sin inicio: no se importa`)
        }
    }
    if (abierta) avisos.push(`Conducción iniciada el ${fechaCorta(abierta.minutos)} a las ${horaDe(abierta.minutos)} sin término: no se importa`)
    return { lista, avisos }
}

function fechaCorta(minutos) {
    const iso = fechaDe(minutos)
    return `${iso.slice(8, 10)}-${iso.slice(5, 7)}`
}

// Une las conducciones separadas por pausas cortas en turnos. Los tiempos se llevan al minuto (redondeo).
function armarTurnos(lista, { unirPausas = true } = {}) {
    const avisos = []
    const turnos = []
    for (const c of lista) {
        const inicio = Math.round(c.inicio)
        const fin = Math.round(c.fin)
        const previo = turnos[turnos.length - 1]
        const pausa = previo ? inicio - previo.fin : null
        if (previo && unirPausas && pausa >= 0 && pausa <= PAUSA_MAXIMA_UNIDA && fin - previo.inicio < MINUTOS_DIA) {
            if (pausa > 0) previo.pausas.push({ inicio: previo.fin, fin: inicio })
            previo.fin = Math.max(previo.fin, fin)
            previo.conducciones++
            previo.patentes = [...new Set([...previo.patentes, ...c.patentes])]
            continue
        }
        if (fin - inicio >= MINUTOS_DIA) {
            avisos.push(`Conducción de 24 horas o más desde el ${fechaCorta(inicio)} a las ${horaDe(inicio)}: no se importa (revisa el GPS)`)
            continue
        }
        turnos.push({ inicio, fin, pausas: [], conducciones: 1, patentes: [...c.patentes] })
    }
    // Una conducción de segundos queda como turno provisorio (puede unirse a la siguiente); si quedó sola, se descarta.
    const validos = turnos.filter((t) => {
        if (t.fin - t.inicio > 0) return true
        avisos.push(`Conducción de menos de un minuto el ${fechaCorta(t.inicio)} a las ${horaDe(t.inicio)}: no se importa`)
        return false
    })
    return {
        avisos,
        turnos: validos.map((t) => ({
            fecha: fechaDe(t.inicio),
            hora_inicio: horaDe(t.inicio),
            hora_fin: horaDe(t.fin),
            minutos: t.fin - t.inicio,
            pausas: t.pausas.map((p) => ({ inicio: horaDe(p.inicio), fin: horaDe(p.fin), minutos: p.fin - p.inicio })),
            conducciones: t.conducciones,
            patentes: t.patentes
        }))
    }
}

// Todo junto: de las filas de una hoja a los turnos del mes (AAAA-MM) y los avisos.
function turnosDelGps(filas, mes, opciones) {
    const eventos = eventosDeFilas(filas)
    const { lista, avisos: avisosConduccion } = conducciones(eventos)
    const { turnos, avisos } = armarTurnos(lista, opciones)
    const delMes = turnos.filter((t) => t.fecha.slice(0, 7) === mes)
    return {
        eventos: eventos.length,
        turnos: delMes,
        otrosMeses: turnos.length - delMes.length,
        // Avisos solo de lo que toca el mes elegido (lo de otros meses no se importa de todas formas).
        avisos: [...avisosConduccion, ...avisos].filter((a) => a.includes(`-${mes.slice(5, 7)} a las`))
    }
}

// RUT (sin dígito verificador) y mes del nombre de una hoja del informe masivo («15360809_12-2026») o del nombre del
// archivo del informe individual («Asistencia_15360809_2026-12-01_2026-12-31.xls»).
function rutYMes(nombreHoja, nombreArchivo) {
    const hoja = String(nombreHoja ?? "").trim().match(/^(\d{6,9})_(\d{1,2})-(\d{4})$/)
    if (hoja) return { rut: hoja[1], mes: `${hoja[3]}-${hoja[2].padStart(2, "0")}` }
    const archivo = String(nombreArchivo ?? "").match(/(\d{6,9})_(\d{4})-(\d{2})-\d{2}_\d{4}-\d{2}-\d{2}/)
    if (archivo) return { rut: archivo[1], mes: `${archivo[2]}-${archivo[3]}` }
    return null
}

module.exports = { leerFechaHora, tipoDeEvento, eventosDeFilas, conducciones, armarTurnos, turnosDelGps, rutYMes, PAUSA_MAXIMA_UNIDA }
