requiereLogin()

// Paquete AZ: comparación entre periodos.
const selectorActual = document.getElementById("periodo")
const selectorAnterior = document.getElementById("anterior")
let periodosEmpresa = []
let comparacion = null

const conSigno = (n) => (n > 0 ? `+${pesos(n)}` : n < 0 ? `−${pesos(Math.abs(n))}` : "—")
const nombreMes = (p) => `${String(p.mes).padStart(2, "0")}-${p.anio}`
const TIPOS = { haber: "Haberes", descuento: "Descuentos", aporte_empleador: "Aportes del empleador" }

const tabla = crearTabla({
    contenedor: "tablaTrabajadores",
    textoBuscar: "Buscar por nombre, RUT, centro o motivo…",
    vacio: "No hay diferencias entre los periodos.",
    columnas: [
        { titulo: "Nombre", valor: (t) => t.nombre },
        { titulo: "RUT", valor: (t) => t.rut },
        { titulo: "Centro", valor: (t) => (t.centro ? t.centro.codigo : "") },
        { titulo: "Líquido antes", valor: (t) => t.anterior.liquido, numero: true, html: (t) => (t.tieneAnterior ? escaparHtml(pesos(t.anterior.liquido)) : "—") },
        { titulo: "Líquido ahora", valor: (t) => t.actual.liquido, numero: true, html: (t) => (t.tieneActual ? escaparHtml(pesos(t.actual.liquido)) : "—") },
        { titulo: "Dif. líquido", valor: (t) => t.diferencia.liquido, numero: true, html: (t) => escaparHtml(conSigno(t.diferencia.liquido)) },
        { titulo: "Dif. costo", valor: (t) => t.diferencia.costo, numero: true, html: (t) => `<strong>${escaparHtml(conSigno(t.diferencia.costo))}</strong>` },
        { titulo: "Motivos", orden: false, valor: (t) => t.motivos.join(" "), html: (t) => t.motivos.map((m) => `<div>${escaparHtml(m)}</div>`).join("") }
    ]
})

async function prepararPeriodos() {
    await llenarSelectorPeriodos(selectorActual)
    const resultado = await llamarApi("/api/periodos-remuneracion")
    periodosEmpresa = resultado.status === 200 ? deEmpresaActual(resultado.datos).sort((a, b) => b.anio - a.anio || b.mes - a.mes) : []
    selectorAnterior.innerHTML = `<option value="">Mes anterior</option>` + periodosEmpresa.map((p) => `<option value="${p.id}">${escaparHtml(nombrePeriodo(p))}</option>`).join("")
}

function consulta() {
    return `actual_id=${selectorActual.value}${selectorAnterior.value ? `&anterior_id=${selectorAnterior.value}` : ""}`
}

async function cargarComparacion() {
    limpiarMensajes()
    for (const id of ["seccionTotales", "seccionConceptos"]) document.getElementById(id).hidden = true
    if (!selectorActual.value) {
        tabla.mostrar([])
        return
    }
    const resultado = await llamarApi(`/api/informes/comparacion?${consulta()}`)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo comparar")
        tabla.mostrar([])
        return
    }
    comparacion = resultado.datos
    if (comparacion.avisos.length) mensaje("info", comparacion.avisos.join(". ") + ".")
    const { totales, anterior, actual } = comparacion
    const fila = (titulo, clave) => `<tr><td>${titulo}</td><td class="numero">${escaparHtml(pesos(totales.anterior[clave]))}</td><td class="numero">${escaparHtml(pesos(totales.actual[clave]))}</td><td class="numero"><strong>${escaparHtml(conSigno(totales.diferencia[clave]))}</strong></td></tr>`
    document.getElementById("tablaTotales").innerHTML = `<table>
        <thead><tr><th></th><th class="numero">${escaparHtml(nombreMes(anterior))}</th><th class="numero">${escaparHtml(nombreMes(actual))}</th><th class="numero">Diferencia</th></tr></thead>
        <tbody><tr><td>Trabajadores</td><td class="numero">${totales.anterior.trabajadores}</td><td class="numero">${totales.actual.trabajadores}</td><td class="numero">${totales.ingresos} ingreso(s) · ${totales.salidas} sin liquidación</td></tr>
        ${fila("Haberes", "haberes")}${fila("Descuentos", "descuentos")}${fila("Líquido", "liquido")}${fila("Aportes del empleador", "aportes")}${fila("<strong>Costo empresa</strong>", "costo")}</tbody></table>`
    document.getElementById("seccionTotales").hidden = false
    document.getElementById("tablaConceptos").innerHTML = `<table>
        <thead><tr><th>Tipo</th><th>Concepto</th><th class="numero">${escaparHtml(nombreMes(anterior))}</th><th class="numero">${escaparHtml(nombreMes(actual))}</th><th class="numero">Diferencia</th></tr></thead>
        <tbody>${comparacion.conceptos.map((c) => `<tr><td>${escaparHtml(TIPOS[c.tipo] ?? c.tipo)}</td><td>${escaparHtml(c.nombre)}</td><td class="numero">${escaparHtml(pesos(c.anterior))}</td><td class="numero">${escaparHtml(pesos(c.actual))}</td><td class="numero">${escaparHtml(conSigno(c.diferencia))}</td></tr>`).join("")}</tbody></table>`
    document.getElementById("seccionConceptos").hidden = false
    mostrarTrabajadores()
}

function mostrarTrabajadores() {
    const soloCambios = document.getElementById("soloCambios").checked
    tabla.mostrar(comparacion.trabajadores.filter((t) => !soloCambios || t.diferencia.costo !== 0 || t.diferencia.liquido !== 0 || !t.tieneAnterior || !t.tieneActual))
}

selectorActual.addEventListener("change", cargarComparacion)
selectorAnterior.addEventListener("change", cargarComparacion)
document.getElementById("soloCambios").addEventListener("change", () => { if (comparacion) mostrarTrabajadores() })
document.getElementById("btnExcel").addEventListener("click", async () => {
    limpiarMensajes()
    const resultado = await descargarArchivo(`/api/informes/comparacion/excel?${consulta()}`)
    if (resultado.status !== 200) mensaje("error", resultado.datos?.error ?? "No se pudo descargar el Excel")
})

document.addEventListener("empresa-lista", async () => { await prepararPeriodos(); cargarComparacion() })
