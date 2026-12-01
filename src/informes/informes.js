// Paquete AY: informes de ausentismo y de saldos de vacaciones (funciones puras). Ver «Paquete AY» en el SPEC.

// Días calendario del mes en que el trabajador tuvo relación (ingreso y término recortan el mes).
function diasConRelacion(anio, mes, fechaIngreso, fechaTermino) {
    const primero = `${anio}-${String(mes).padStart(2, "0")}-01`
    const ultimoDia = new Date(Date.UTC(anio, mes, 0)).getUTCDate()
    const ultimo = `${anio}-${String(mes).padStart(2, "0")}-${String(ultimoDia).padStart(2, "0")}`
    const desde = fechaIngreso && String(fechaIngreso).slice(0, 10) > primero ? String(fechaIngreso).slice(0, 10) : primero
    const hasta = fechaTermino && String(fechaTermino).slice(0, 10) < ultimo ? String(fechaTermino).slice(0, 10) : ultimo
    if (desde > hasta) {
        return 0
    }
    return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86400000) + 1
}

const redondear1 = (n) => Math.round(n * 10) / 10

// Tasa de ausentismo (%): días perdidos (inasistencias + licencias + permisos sin goce) sobre los días calendario
// con relación. Las vacaciones no son ausentismo (se informan aparte).
function tasaAusentismo(perdidos, dias) {
    return dias > 0 ? redondear1(perdidos / dias * 100) : 0
}

// filas: [{ mes, trabajador_id, centro (o null), inasistencia, licencia, permiso, vacaciones, minutosAtraso, dias }]
// → totales por centro y por mes, y del rango, con su tasa.
function armarAusentismo({ meses, filas }) {
    const vacio = () => ({ dias: 0, inasistencia: 0, licencia: 0, permiso: 0, vacaciones: 0, minutosAtraso: 0, perdidos: 0, tasa: 0 })
    const sumar = (celda, f) => {
        for (const k of ["dias", "inasistencia", "licencia", "permiso", "vacaciones", "minutosAtraso"]) celda[k] += Number(f[k] ?? 0)
        celda.perdidos = celda.inasistencia + celda.licencia + celda.permiso
        celda.tasa = tasaAusentismo(celda.perdidos, celda.dias)
    }
    const centros = new Map()
    const porMes = Object.fromEntries(meses.map((m) => [m, vacio()]))
    const total = vacio()
    for (const f of filas) {
        const clave = f.centro ? String(f.centro.id) : "sin"
        if (!centros.has(clave)) {
            centros.set(clave, { clave, codigo: f.centro?.codigo ?? "", nombre: f.centro?.nombre ?? "Sin centro de costo", porMes: Object.fromEntries(meses.map((m) => [m, vacio()])), total: vacio() })
        }
        const c = centros.get(clave)
        for (const celda of [c.porMes[f.mes], c.total, porMes[f.mes], total]) {
            if (celda) sumar(celda, f)
        }
    }
    const lista = [...centros.values()].sort((a, b) => (a.clave === "sin") - (b.clave === "sin") || a.codigo.localeCompare(b.codigo))
    return { meses, centros: lista, porMes, total }
}

// Fila del informe de saldos de vacaciones a partir de los saldos ya calculados.
function filaSaldoVacaciones({ feriado, adicionales, compensacion }) {
    return {
        ganados: feriado?.ganados ?? 0,
        tomados: feriado?.tomados ?? 0,
        disponible: feriado?.disponible ?? 0,
        proporcional: feriado?.enCurso?.proporcional ?? feriado?.proporcional ?? 0,
        anticipados: feriado?.anticipados ?? 0,
        periodosConSaldo: (feriado?.periodos ?? []).filter((p) => p.cumplido && p.pendientes > 0).length,
        adicionales: adicionales ? adicionales.disponible ?? 0 : null,
        compensacionMinutos: compensacion ? compensacion.disponible ?? 0 : 0,
        avisos: [...(feriado?.avisos ?? []), ...(adicionales?.avisos ?? []), ...(compensacion?.avisos ?? [])]
    }
}

module.exports = { diasConRelacion, tasaAusentismo, armarAusentismo, filaSaldoVacaciones }
