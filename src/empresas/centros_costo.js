// Paquete AR: centros de costo (funciones puras). Ver «Paquete AR» en el SPEC.
// Cada trabajador tiene a lo más un centro a la vez, con historial por fecha de vigencia. Un mes cuenta para el
// centro vigente al cierre del mes, o a la fecha de término si el trabajador terminó antes.

const texto = (valor) => (typeof valor === "string" ? valor.trim() : "")

// Valida código y nombre (solo los campos que vienen, salvo al crear) y el estado.
function validarCentro(entrada, { crear = false } = {}) {
    const datos = {}
    const errores = []
    if (crear || "codigo" in entrada) {
        datos.codigo = texto(entrada.codigo).toUpperCase()
        if (!/^[A-Z0-9][A-Z0-9._-]{0,19}$/.test(datos.codigo)) {
            errores.push("El código del centro de costo debe tener entre 1 y 20 caracteres: letras, números, punto, guion o guion bajo")
        }
    }
    if (crear || "nombre" in entrada) {
        datos.nombre = texto(entrada.nombre)
        if (datos.nombre.length < 2 || datos.nombre.length > 100) {
            errores.push("El nombre del centro de costo debe tener entre 2 y 100 caracteres")
        }
    }
    if ("activo" in entrada) {
        if (typeof entrada.activo !== "boolean") {
            errores.push("El estado del centro de costo debe ser activo o inactivo")
        }
        datos.activo = entrada.activo
    }
    return { datos, errores }
}

// Centro vigente en una fecha (AAAA-MM-DD): la asignación más reciente con vigente_desde ≤ fecha.
// historial: [{ vigente_desde, centro_costo_id }]. null si no hay ninguna o si la vigente es «sin centro».
function centroEnFecha(historial, fecha) {
    let vigente = null
    for (const fila of historial) {
        const desde = String(fila.vigente_desde).slice(0, 10)
        if (desde <= fecha && (vigente === null || desde > String(vigente.vigente_desde).slice(0, 10))) {
            vigente = fila
        }
    }
    return vigente?.centro_costo_id ?? null
}

function ultimoDiaDelMes(anio, mes) {
    const dia = new Date(Date.UTC(anio, mes, 0)).getUTCDate()
    return `${anio}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`
}

// Centro con que cuenta el mes: el vigente al último día, o al término si el trabajador terminó dentro del mes.
function centroDelMes(historial, anio, mes, fechaTermino = null) {
    const fin = ultimoDiaDelMes(anio, mes)
    const termino = fechaTermino ? String(fechaTermino).slice(0, 10) : null
    return centroEnFecha(historial, termino && termino < fin ? termino : fin)
}

// Totales por centro de las liquidaciones: [{ centro_costo_id, trabajadores, haberes, descuentos, liquido }].
// liquidaciones: [{ centro_costo_id, trabajador_id, total_haberes, total_descuentos, liquido_a_pagar }].
function totalesPorCentro(liquidaciones) {
    const porCentro = new Map()
    for (const l of liquidaciones) {
        const clave = l.centro_costo_id ?? null
        const fila = porCentro.get(clave) ?? { centro_costo_id: clave, trabajadores: new Set(), haberes: 0, descuentos: 0, liquido: 0 }
        fila.trabajadores.add(l.trabajador_id)
        fila.haberes += Number(l.total_haberes ?? 0)
        fila.descuentos += Number(l.total_descuentos ?? 0)
        fila.liquido += Number(l.liquido_a_pagar ?? 0)
        porCentro.set(clave, fila)
    }
    return [...porCentro.values()].map((f) => ({ ...f, trabajadores: f.trabajadores.size }))
}

// Filtro de las descargas: ?centro_costo_id=<id> o =sin (sin centro). undefined = todos.
function leerFiltroCentro(valor) {
    if (valor === undefined || valor === null || valor === "") {
        return undefined
    }
    if (valor === "sin") {
        return null
    }
    if (!/^[1-9]\d*$/.test(String(valor))) {
        return "invalido"
    }
    return Number(valor)
}

module.exports = { validarCentro, centroEnFecha, ultimoDiaDelMes, centroDelMes, totalesPorCentro, leerFiltroCentro }
