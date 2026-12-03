// Paquete BE: avisos de plazos por vencer. Funciones puras: fechas como texto AAAA-MM-DD.
// Los avisos son pendientes sin acción (se muestran en Pendientes y en Inicio) que aparecen unos días antes
// del plazo (dias_aviso_plazos de la empresa) y se van solos al pasar la fecha o al resolverse.

const DIAS_FINIQUITO = 10            // art. 177: 10 días hábiles desde la separación
const DIAS_ATRAS_FINIQUITO = 60       // términos más antiguos no se avisan (datos anteriores al sistema)

function sumarDias(fecha, dias) {
    const [anio, mes, dia] = fecha.split("-").map(Number)
    return new Date(Date.UTC(anio, mes - 1, dia + dias)).toISOString().slice(0, 10)
}

function diasEntre(desde, hasta) {
    return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86400000)
}

// Plazo del art. 177: 10 días hábiles contados desde el día siguiente al término. Hábiles de lunes a sábado;
// no cuentan los domingos ni los feriados (criterio de la Dirección del Trabajo).
function plazoFiniquito(fechaTermino, feriados = new Set()) {
    return diasHabilesDesde(fechaTermino, DIAS_FINIQUITO, feriados)
}

// N días hábiles contados desde el día siguiente a la fecha (lunes a sábado, sin domingos ni feriados). Paquete BF:
// también el plazo de la carta de aviso (art. 162: 3 días hábiles desde la separación, 6 en el caso fortuito).
function diasHabilesDesde(fechaInicio, cantidad, feriados = new Set()) {
    let fecha = fechaInicio
    let contados = 0
    while (contados < cantidad) {
        fecha = sumarDias(fecha, 1)
        const domingo = new Date(`${fecha}T00:00:00Z`).getUTCDay() === 0
        if (!domingo && !feriados.has(fecha)) contados++
    }
    return fecha
}

// "hoy", "mañana", "en 3 días", "hace 2 días"
function cuandoEs(hoy, fecha) {
    const dias = diasEntre(hoy, fecha)
    if (dias === 0) return "hoy"
    if (dias === 1) return "mañana"
    if (dias > 1) return `en ${dias} días`
    return dias === -1 ? "ayer" : `hace ${-dias} días`
}

// ¿La fecha cae entre hoy y hoy + días de aviso?
const dentroDelAviso = (hoy, fecha, dias) => fecha >= hoy && fecha <= sumarDias(hoy, dias)

// De varios periodos seguidos (licencias o vacaciones encadenadas) solo importa el último: quita los que
// continúan al día siguiente con otro del mismo trabajador.
function soloFinales(registros, desde = "fecha_inicio", hasta = "fecha_termino") {
    return registros.filter((r) => !registros.some((otro) => otro !== r && otro.trabajador_id === r.trabajador_id
        && String(otro[desde]).slice(0, 10) <= sumarDias(String(r[hasta]).slice(0, 10), 1)
        && String(otro[hasta]).slice(0, 10) > String(r[hasta]).slice(0, 10)))
}

const VECES = (n) => (n === 1 ? "una vez" : `${n} veces`)

function textoPlazoFijo(fechaTermino, hoy, renovaciones) {
    const base = `Vence el ${fechaCortaPlazo(fechaTermino)} (${cuandoEs(hoy, fechaTermino)}): renuévalo con un anexo de fecha de término, conviértelo a indefinido o prepara el aviso de término`
    return renovaciones > 0
        ? `${base}. Ya se renovó ${VECES(renovaciones)}: otra renovación lo convierte en indefinido (art. 159 N° 4)`
        : base
}

const ESTADO_FINIQUITO = {
    sin: "sin finiquito calculado",
    calculado: "finiquito calculado, falta emitirlo y registrar el pago",
    emitido: "finiquito emitido, falta registrar el pago"
}

function textoFiniquito(fechaTermino, plazo, hoy, estado) {
    const vencido = plazo < hoy
    return `Término el ${fechaCortaPlazo(fechaTermino)}: el plazo para otorgar el finiquito y poner su pago a disposición ` +
        `(10 días hábiles, art. 177) ${vencido ? "venció" : "vence"} el ${fechaCortaPlazo(plazo)} (${cuandoEs(hoy, plazo)}); ${ESTADO_FINIQUITO[estado] ?? estado}`
}

function fechaCortaPlazo(fecha) {
    const [anio, mes, dia] = String(fecha).slice(0, 10).split("-")
    return `${dia}-${mes}-${anio}`
}

module.exports = { DIAS_FINIQUITO, DIAS_ATRAS_FINIQUITO, sumarDias, diasHabilesDesde, diasEntre, plazoFiniquito, cuandoEs, dentroDelAviso, soloFinales, textoPlazoFijo, textoFiniquito }
