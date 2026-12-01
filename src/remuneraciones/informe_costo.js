// Paquete AX: informe de costo empresa por centro de costo y mes (funciones puras). Ver «Paquete AX» en el SPEC.
// Costo empresa = total de haberes (imponibles y no imponibles) + aportes del empleador (SIS, seguro de cesantía,
// mutual, Ley SANNA, etc.) de las liquidaciones vigentes. Los finiquitos van aparte (total de haberes del finiquito).

const SIN_CENTRO = "sin"

// "AAAA-MM" válido, desde ≤ hasta y a lo más 24 meses. Devuelve la lista de meses o un error.
function mesesDelRango(desde, hasta) {
    const formato = /^(\d{4})-(0[1-9]|1[0-2])$/
    if (!formato.test(String(desde)) || !formato.test(String(hasta))) {
        return { error: "Indique los meses desde y hasta (AAAA-MM)" }
    }
    if (desde > hasta) {
        return { error: "El mes desde no puede ser posterior al mes hasta" }
    }
    const meses = []
    let [anio, mes] = desde.split("-").map(Number)
    while (`${anio}-${String(mes).padStart(2, "0")}` <= hasta) {
        meses.push(`${anio}-${String(mes).padStart(2, "0")}`)
        mes += 1
        if (mes === 13) {
            mes = 1
            anio += 1
        }
        if (meses.length > 24) {
            return { error: "El rango no puede superar 24 meses" }
        }
    }
    return { meses }
}

const claveCentro = (centro) => (centro ? String(centro.id) : SIN_CENTRO)
const vacio = () => ({ trabajadores: 0, haberes: 0, aportes: 0, costo: 0 })

// filas: [{ mes: "AAAA-MM", trabajador_id, centro: { id, codigo, nombre } | null, haberes, aportes }]
// → { meses, centros: [{ clave, codigo, nombre, porMes: { mes: {...} }, total }], totalPorMes, total }
function armarInformeCosto({ meses, filas }) {
    const centros = new Map()
    const totalPorMes = Object.fromEntries(meses.map((m) => [m, vacio()]))
    const total = vacio()
    const trabajadoresPorCelda = new Map()
    for (const f of filas) {
        const clave = claveCentro(f.centro)
        if (!centros.has(clave)) {
            centros.set(clave, {
                clave,
                codigo: f.centro?.codigo ?? "",
                nombre: f.centro?.nombre ?? "Sin centro de costo",
                porMes: Object.fromEntries(meses.map((m) => [m, vacio()])),
                total: vacio()
            })
        }
        const centro = centros.get(clave)
        const haberes = Number(f.haberes ?? 0)
        const aportes = Number(f.aportes ?? 0)
        for (const celda of [centro.porMes[f.mes], centro.total, totalPorMes[f.mes], total]) {
            if (!celda) continue
            celda.haberes += haberes
            celda.aportes += aportes
            celda.costo += haberes + aportes
        }
        // Trabajadores distintos por celda (en el total del rango, distintos en todo el rango).
        for (const [id, celda] of [[`${clave}|${f.mes}`, centro.porMes[f.mes]], [`${clave}|total`, centro.total], [`*|${f.mes}`, totalPorMes[f.mes]], ["*|total", total]]) {
            const vistos = trabajadoresPorCelda.get(id) ?? new Set()
            if (!vistos.has(f.trabajador_id) && celda) {
                vistos.add(f.trabajador_id)
                celda.trabajadores += 1
            }
            trabajadoresPorCelda.set(id, vistos)
        }
    }
    // Centros por código; «sin centro» al final.
    const lista = [...centros.values()].sort((a, b) => (a.clave === SIN_CENTRO) - (b.clave === SIN_CENTRO) || a.codigo.localeCompare(b.codigo))
    return { meses, centros: lista, totalPorMes, total }
}

module.exports = { SIN_CENTRO, mesesDelRango, armarInformeCosto }
