// Paquete BR: descansos del ciclo no gozados al término (sistema excepcional, art. 38 inc. 7). El derecho al descanso se
// gana día a día con los días trabajados del ciclo (Ord. DT 2316/39 de 2011); al terminar la relación a mitad de ciclo,
// lo ganado y no gozado se paga al valor del día ordinario. Es proporcional al ciclo: descansos / días de trabajo
// (7x7 → 1 por día trabajado; 14x7 → 0,5; 4x3 → 0,75), menos los descansos del ciclo ya gozados hasta el término.
const { numeroDelCiclo, diaDelCiclo } = require("../contratos/jornada_legal.js")

// No cuentan como trabajados: inasistencia, permiso sin goce, vacaciones y licencia (un permiso con goce sí).
const NO_TRABAJADO = ["inasistencia", "permiso_sin_goce", "vacaciones", "licencia_medica"]

const sumar = (fecha, dias) => {
    const d = new Date(`${fecha}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + dias)
    return d.toISOString().slice(0, 10)
}

// ¿Se trabajó el día? Una fila del libro (calcularLibro).
function diaTrabajado(fila) {
    if (fila?.esperado?.tipo !== "laboral") return false
    const marca = fila.marca
    return !(marca && marca.estado_aprobacion === "aprobada" && NO_TRABAJADO.includes(marca.tipo))
}

// jornada: tramo vigente al término (dias, ciclo_dias, inicio_ciclo, tipo, desde). filas: días del libro desde el inicio
// del ciclo hasta el término. desde: inicio del contrato. Devuelve null si no aplica.
function descansosPendientes({ jornada, termino, desde, filas }) {
    if (jornada?.tipo !== "excepcional" || !Array.isArray(jornada.dias) || !jornada.inicio_ciclo) return null
    const ciclo = Number(jornada.ciclo_dias)
    const trabajo = jornada.dias.filter((d) => d.trabaja).length
    const descanso = ciclo - trabajo
    if (trabajo === 0 || descanso <= 0) return null
    const numero = numeroDelCiclo(jornada, termino)
    const inicioCiclo = sumar(termino, -(numero - 1))
    // Desde el inicio del ciclo en curso, salvo que el contrato o la jornada empiecen después.
    const desdeEfectivo = [inicioCiclo, String(desde).slice(0, 10), String(jornada.desde ?? "0000-01-01").slice(0, 10)].sort().pop()
    const porFecha = new Map((filas ?? []).map((f) => [f.fecha, f]))
    let trabajados = 0
    let gozados = 0
    for (let fecha = desdeEfectivo; fecha <= termino; fecha = sumar(fecha, 1)) {
        if (diaDelCiclo(jornada, fecha)?.trabaja) {
            if (diaTrabajado(porFecha.get(fecha))) trabajados++
        } else {
            gozados++
        }
    }
    const factor = descanso / trabajo
    const ganados = Math.round(trabajados * factor * 100) / 100
    const pendientes = Math.max(0, Math.round((ganados - gozados) * 100) / 100)
    return { inicioCiclo, desde: desdeEfectivo, diaDelCiclo: numero, ciclo, diasTrabajo: trabajo, diasDescanso: descanso, factor: Math.round(factor * 10000) / 10000, trabajados, ganados, gozados, pendientes }
}

module.exports = { NO_TRABAJADO, diaTrabajado, descansosPendientes }
