// Paquete BG: libro de remuneraciones detallado (como el LRE, pero para revisar): una fila por trabajador y mes con los
// días, cada concepto de la liquidación en su propia columna (y su cantidad: días, horas), los totales, el líquido y los
// aportes del empleador. Función pura: recibe las liquidaciones ya leídas.

const GRUPOS = [
    { clave: "haber_imponible", titulo: "Haberes imponibles" },
    { clave: "haber_no_imponible", titulo: "Haberes no imponibles" },
    { clave: "descuento", titulo: "Descuentos" },
    { clave: "aporte_empleador", titulo: "Aportes del empleador" }
]

const DIAS = [
    ["diasPagados", "Días pagados"],
    ["diasNoContratado", "Días sin contrato"],
    ["inasistencia", "Días de inasistencia"],
    ["licenciaMedica", "Días de licencia"],
    ["permisoSinGoce", "Días de permiso sin goce"],
    ["vacaciones", "Días de vacaciones"],
    ["minutosAtraso", "Minutos de atraso"]
]

// Un descuento imponible (atrasos) rebaja la remuneración imponible: va entre los haberes imponibles, en negativo,
// igual que en el total de haberes de la liquidación.
const grupoDe = (linea) => linea.tipo === "haber" || (linea.tipo === "descuento" && linea.imponible)
    ? (linea.imponible ? "haber_imponible" : "haber_no_imponible")
    : linea.tipo
const signo = (linea) => (linea.tipo === "descuento" && linea.imponible ? -1 : 1)
const numero = (v) => (v === null || v === undefined || v === "" ? 0 : Number(v))

/**
 * filas: [{ mes, trabajador_id, rut, nombre, cargo, centro, tipo_contrato, estado, dias: {diasPagados…},
 *           lineas: [{ codigo, nombre, tipo, imponible, cantidad, monto, orden }],
 *           total_haberes, total_descuentos, liquido, total_aportes }]
 * Devuelve { conceptos, filas, totales, porTrabajador }.
 * conceptos: columnas de conceptos en orden (por grupo y por el orden de la liquidación), con conCantidad si
 * alguna línea trae cantidad (días del sueldo base, horas extra…).
 */
function armarLibro(filas) {
    const conceptos = new Map()
    for (const fila of filas) {
        for (const linea of fila.lineas) {
            const clave = `${grupoDe(linea)}|${linea.codigo}`
            const actual = conceptos.get(clave)
            const conCantidad = linea.cantidad !== null && linea.cantidad !== undefined && Number(linea.cantidad) !== 0
            if (!actual) {
                conceptos.set(clave, { clave, codigo: linea.codigo, nombre: linea.nombre, grupo: grupoDe(linea), orden: numero(linea.orden), conCantidad })
            } else {
                actual.orden = Math.min(actual.orden, numero(linea.orden))
                actual.conCantidad = actual.conCantidad || conCantidad
            }
        }
    }
    const ordenGrupo = (g) => GRUPOS.findIndex((x) => x.clave === g)
    const lista = [...conceptos.values()].sort((a, b) => ordenGrupo(a.grupo) - ordenGrupo(b.grupo) || a.orden - b.orden || a.nombre.localeCompare(b.nombre))

    const salida = filas.map((fila) => {
        const montos = {}
        const cantidades = {}
        for (const linea of fila.lineas) {
            const clave = `${grupoDe(linea)}|${linea.codigo}`
            montos[clave] = (montos[clave] ?? 0) + signo(linea) * numero(linea.monto)
            if (linea.cantidad !== null && linea.cantidad !== undefined) cantidades[clave] = (cantidades[clave] ?? 0) + numero(linea.cantidad)
        }
        const sumaGrupo = (g) => lista.filter((c) => c.grupo === g).reduce((s, c) => s + (montos[c.clave] ?? 0), 0)
        const imponible = sumaGrupo("haber_imponible")
        const noImponible = sumaGrupo("haber_no_imponible")
        const aportes = sumaGrupo("aporte_empleador")
        return {
            ...fila,
            montos,
            cantidades,
            totales: {
                imponible,
                no_imponible: noImponible,
                haberes: numero(fila.total_haberes ?? imponible + noImponible),
                descuentos: numero(fila.total_descuentos ?? sumaGrupo("descuento")),
                liquido: numero(fila.liquido),
                aportes,
                costo: numero(fila.total_haberes ?? imponible + noImponible) + aportes
            }
        }
    })

    const sumar = (grupo) => {
        const total = { montos: {}, cantidades: {}, dias: {}, totales: {} }
        for (const f of grupo) {
            for (const [k, v] of Object.entries(f.montos)) total.montos[k] = (total.montos[k] ?? 0) + v
            for (const [k, v] of Object.entries(f.cantidades)) total.cantidades[k] = (total.cantidades[k] ?? 0) + v
            for (const [k] of DIAS) total.dias[k] = (total.dias[k] ?? 0) + numero(f.dias?.[k])
            for (const [k, v] of Object.entries(f.totales)) total.totales[k] = (total.totales[k] ?? 0) + v
        }
        return total
    }

    // Por trabajador: suma de sus meses (la persona puede tener más de una relación; se agrupa por RUT).
    const porRut = new Map()
    for (const f of salida) {
        if (!porRut.has(f.rut)) porRut.set(f.rut, [])
        porRut.get(f.rut).push(f)
    }
    const porTrabajador = [...porRut.values()].map((grupo) => ({
        rut: grupo[0].rut, nombre: grupo[0].nombre, cargo: grupo[grupo.length - 1].cargo, centro: grupo[grupo.length - 1].centro,
        meses: grupo.length, ...sumar(grupo)
    })).sort((a, b) => a.nombre.localeCompare(b.nombre))

    return { conceptos: lista, filas: salida, totales: sumar(salida), porTrabajador }
}

// Filas de la hoja de cálculo: encabezado + una fila por elemento + total. «elementos» son las filas del libro o el
// resumen por trabajador (sin mes).
function filasHoja(libro, elementos, { conMes, total }) {
    const { conceptos } = libro
    const titulo = (c) => `${c.nombre} (${c.codigo})`
    const encabezado = [
        ...(conMes ? ["Mes"] : []), "RUT", "Nombre", "Cargo", "Centro de costo", ...(conMes ? ["Tipo de contrato", "Estado"] : ["Meses"]),
        ...DIAS.map(([, t]) => t)
    ]
    for (const g of GRUPOS) {
        for (const c of conceptos.filter((x) => x.grupo === g.clave)) {
            if (c.conCantidad) encabezado.push(`${titulo(c)} - cantidad`)
            encabezado.push(titulo(c))
        }
        if (g.clave === "haber_imponible") encabezado.push("TOTAL IMPONIBLE")
        if (g.clave === "haber_no_imponible") encabezado.push("TOTAL NO IMPONIBLE", "TOTAL HABERES")
        if (g.clave === "descuento") encabezado.push("TOTAL DESCUENTOS", "LÍQUIDO A PAGAR")
        if (g.clave === "aporte_empleador") encabezado.push("TOTAL APORTES EMPLEADOR", "COSTO EMPRESA")
    }
    const fila = (e, esTotal) => {
        const valores = [
            ...(conMes ? [esTotal ? "TOTAL" : e.mes] : []), esTotal ? (conMes ? "" : "TOTAL") : e.rut, esTotal ? "" : e.nombre,
            esTotal ? "" : e.cargo ?? "", esTotal ? "" : e.centro ?? "",
            ...(conMes ? [esTotal ? "" : e.tipo_contrato ?? "", esTotal ? "" : e.estado ?? ""] : [esTotal ? "" : e.meses]),
            ...DIAS.map(([k]) => numero(e.dias?.[k]))
        ]
        for (const g of GRUPOS) {
            for (const c of conceptos.filter((x) => x.grupo === g.clave)) {
                if (c.conCantidad) valores.push(e.cantidades[c.clave] ?? 0)
                valores.push(e.montos[c.clave] ?? 0)
            }
            if (g.clave === "haber_imponible") valores.push(e.totales.imponible)
            if (g.clave === "haber_no_imponible") valores.push(e.totales.no_imponible, e.totales.haberes)
            if (g.clave === "descuento") valores.push(e.totales.descuentos, e.totales.liquido)
            if (g.clave === "aporte_empleador") valores.push(e.totales.aportes, e.totales.costo)
        }
        return valores
    }
    return [encabezado, ...elementos.map((e) => fila(e, false)), ...(total ? [fila(total, true)] : [])]
}

module.exports = { GRUPOS, DIAS, armarLibro, filasHoja }
