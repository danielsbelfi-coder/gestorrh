// Paquete AZ: comparación entre dos periodos (función pura). Ver «Paquete AZ» en el SPEC.
// Por trabajador: haberes, descuentos, líquido, aportes y costo en cada periodo, la diferencia y los motivos
// (ingreso, término o los conceptos que más cambiaron). Por concepto: total en cada periodo y diferencia.

// liquidaciones: [{ trabajador_id, rut, nombre, centro, haberes, descuentos, liquido, aportes, lineas: [{ codigo, nombre, tipo, monto }] }]
function compararPeriodos({ anterior, actual, maximoMotivos = 3 }) {
    const porTrabajador = new Map()
    for (const [lado, lista] of [["a", anterior], ["b", actual]]) {
        for (const l of lista) {
            const fila = porTrabajador.get(l.trabajador_id) ?? { trabajador_id: l.trabajador_id, rut: l.rut, nombre: l.nombre, centro: null, a: null, b: null }
            fila[lado] = l
            if (lado === "b" || !fila.centro) fila.centro = l.centro ?? fila.centro
            fila.rut = l.rut || fila.rut
            fila.nombre = l.nombre || fila.nombre
            porTrabajador.set(l.trabajador_id, fila)
        }
    }
    const montos = (l) => ({ haberes: l?.haberes ?? 0, descuentos: l?.descuentos ?? 0, liquido: l?.liquido ?? 0, aportes: l?.aportes ?? 0, costo: (l?.haberes ?? 0) + (l?.aportes ?? 0) })
    const trabajadores = [...porTrabajador.values()].map((f) => {
        const a = montos(f.a)
        const b = montos(f.b)
        const diferencia = Object.fromEntries(Object.keys(a).map((k) => [k, b[k] - a[k]]))
        const motivos = []
        if (!f.a) motivos.push("Ingreso (sin liquidación en el periodo anterior)")
        else if (!f.b) motivos.push("Sin liquidación en el periodo actual (término u otro)")
        else {
            // Haberes y descuentos por concepto: los de mayor cambio absoluto.
            const conceptos = new Map()
            for (const [lado, l] of [["a", f.a], ["b", f.b]]) {
                for (const x of l.lineas ?? []) {
                    if (x.tipo === "aporte_empleador") continue
                    const c = conceptos.get(x.codigo) ?? { nombre: x.nombre, tipo: x.tipo, a: 0, b: 0 }
                    c[lado] += Number(x.monto ?? 0)
                    conceptos.set(x.codigo, c)
                }
            }
            const cambios = [...conceptos.values()].map((c) => ({ ...c, diferencia: c.b - c.a })).filter((c) => c.diferencia !== 0)
                .sort((x, y) => Math.abs(y.diferencia) - Math.abs(x.diferencia))
            for (const c of cambios.slice(0, maximoMotivos)) {
                const signo = c.diferencia > 0 ? "+" : "−"
                motivos.push(`${c.nombre}${c.tipo === "descuento" ? " (descuento)" : ""}: ${signo}$${Math.abs(c.diferencia).toLocaleString("es-CL")}${c.a === 0 ? " (nuevo)" : c.b === 0 ? " (no está)" : ""}`)
            }
            if (cambios.length > maximoMotivos) motivos.push(`y ${cambios.length - maximoMotivos} concepto(s) más`)
        }
        return { trabajador_id: f.trabajador_id, rut: f.rut, nombre: f.nombre, centro: f.centro, anterior: a, actual: b, diferencia, motivos, tieneAnterior: Boolean(f.a), tieneActual: Boolean(f.b) }
    }).sort((x, y) => Math.abs(y.diferencia.costo) - Math.abs(x.diferencia.costo) || x.nombre.localeCompare(y.nombre))

    // Conceptos del periodo (todos los trabajadores).
    const conceptos = new Map()
    for (const [lado, lista] of [["a", anterior], ["b", actual]]) {
        for (const l of lista) {
            for (const x of l.lineas ?? []) {
                const c = conceptos.get(`${x.tipo}|${x.codigo}`) ?? { codigo: x.codigo, nombre: x.nombre, tipo: x.tipo, anterior: 0, actual: 0 }
                c[lado === "a" ? "anterior" : "actual"] += Number(x.monto ?? 0)
                conceptos.set(`${x.tipo}|${x.codigo}`, c)
            }
        }
    }
    const ORDEN = { haber: 0, descuento: 1, aporte_empleador: 2 }
    const listaConceptos = [...conceptos.values()].map((c) => ({ ...c, diferencia: c.actual - c.anterior }))
        .sort((x, y) => ORDEN[x.tipo] - ORDEN[y.tipo] || Math.abs(y.diferencia) - Math.abs(x.diferencia))

    const suma = (lado) => trabajadores.reduce((t, f) => Object.fromEntries(Object.keys(t).map((k) => [k, t[k] + f[lado][k]])), { haberes: 0, descuentos: 0, liquido: 0, aportes: 0, costo: 0 })
    const totalAnterior = suma("anterior")
    const totalActual = suma("actual")
    return {
        trabajadores,
        conceptos: listaConceptos,
        totales: {
            anterior: { ...totalAnterior, trabajadores: trabajadores.filter((t) => t.tieneAnterior).length },
            actual: { ...totalActual, trabajadores: trabajadores.filter((t) => t.tieneActual).length },
            diferencia: Object.fromEntries(Object.keys(totalActual).map((k) => [k, totalActual[k] - totalAnterior[k]])),
            ingresos: trabajadores.filter((t) => !t.tieneAnterior).length,
            salidas: trabajadores.filter((t) => !t.tieneActual).length
        }
    }
}

module.exports = { compararPeriodos }
