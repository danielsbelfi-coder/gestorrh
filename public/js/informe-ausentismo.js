requiereLogin()

// Paquete AY: informe de ausentismo por centro de costo y mes.
let informe = null
const mesCorto = (m) => `${m.slice(5, 7)}-${m.slice(0, 4)}`
const nombreCentro = (c) => (c.codigo ? `${c.codigo} · ${c.nombre}` : c.nombre)
const tasa = (x) => `${String(x.tasa).replace(".", ",")} %`

function rangoInicial() {
    const hoy = new Date()
    document.getElementById("hasta").value = new Date(Date.UTC(hoy.getFullYear(), hoy.getMonth(), 1)).toISOString().slice(0, 7)
    document.getElementById("desde").value = new Date(Date.UTC(hoy.getFullYear(), hoy.getMonth() - 2, 1)).toISOString().slice(0, 7)
}

const consulta = () => `empresa_id=${empresaActual()}&desde=${document.getElementById("desde").value}&hasta=${document.getElementById("hasta").value}`

async function cargarInforme() {
    limpiarMensajes()
    document.getElementById("seccionResumen").hidden = true
    document.getElementById("seccionDetalle").hidden = true
    if (!empresaActual()) return
    const resultado = await llamarApi(`/api/informes/ausentismo?${consulta()}`)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo cargar el informe")
        return
    }
    informe = resultado.datos
    if (informe.avisos.length) mensaje("info", informe.avisos.join(". ") + ".")
    const { meses, centros, porMes, total } = informe
    document.getElementById("tablaResumen").innerHTML = centros.length === 0 ? `<p class="texto-suave">No hay resúmenes de asistencia en el rango.</p>` : `<table>
        <thead><tr><th>Centro de costo</th>${meses.map((m) => `<th class="numero">${escaparHtml(mesCorto(m))}</th>`).join("")}<th class="numero">Rango</th><th class="numero">Días perdidos</th><th class="numero">Vacaciones</th><th class="numero">Atrasos (min)</th></tr></thead>
        <tbody>${centros.map((c) => `<tr><td><button type="button" class="enlace" data-centro="${escaparHtml(c.clave)}">${escaparHtml(nombreCentro(c))}</button></td>
            ${meses.map((m) => `<td class="numero">${c.porMes[m].dias ? escaparHtml(tasa(c.porMes[m])) : "—"}</td>`).join("")}
            <td class="numero"><strong>${escaparHtml(tasa(c.total))}</strong></td><td class="numero">${c.total.perdidos}</td><td class="numero">${c.total.vacaciones}</td><td class="numero">${c.total.minutosAtraso}</td></tr>`).join("")}
        <tr class="total"><td><strong>Total</strong></td>${meses.map((m) => `<td class="numero"><strong>${porMes[m].dias ? escaparHtml(tasa(porMes[m])) : "—"}</strong></td>`).join("")}
            <td class="numero"><strong>${escaparHtml(tasa(total))}</strong></td><td class="numero"><strong>${total.perdidos}</strong></td><td class="numero"><strong>${total.vacaciones}</strong></td><td class="numero"><strong>${total.minutosAtraso}</strong></td></tr>
        </tbody></table>`
    document.getElementById("seccionResumen").hidden = false
}

function dibujarDetalle(clave) {
    const centro = informe.centros.find((c) => c.clave === clave)
    const filas = informe.detalle.filter((f) => (f.centro ? String(f.centro.id) : "sin") === clave)
    document.getElementById("tituloDetalle").textContent = `Detalle: ${nombreCentro(centro)}`
    document.getElementById("tablaDetalle").innerHTML = `<table>
        <thead><tr><th>Mes</th><th>RUT</th><th>Nombre</th><th class="numero">Días con relación</th><th class="numero">Inasistencias</th><th class="numero">Licencias</th><th class="numero">Permisos sin goce</th><th class="numero">Tasa</th><th class="numero">Vacaciones</th><th class="numero">Atrasos (min)</th><th>Resumen</th></tr></thead>
        <tbody>${filas.map((f) => { const perdidos = f.inasistencia + f.licencia + f.permiso; return `<tr><td>${escaparHtml(mesCorto(f.mes))}</td><td>${escaparHtml(f.rut)}</td><td>${escaparHtml(f.nombre)}</td><td class="numero">${f.dias}</td><td class="numero">${f.inasistencia}</td><td class="numero">${f.licencia}</td><td class="numero">${f.permiso}</td><td class="numero">${escaparHtml(tasa({ tasa: f.dias ? Math.round(perdidos / f.dias * 1000) / 10 : 0 }))}</td><td class="numero">${f.vacaciones}</td><td class="numero">${f.minutosAtraso}</td><td>${f.estado === "aprobado" ? "Aprobado" : "Sin aprobar"}</td></tr>` }).join("")}</tbody></table>`
    const seccion = document.getElementById("seccionDetalle")
    seccion.hidden = false
    seccion.scrollIntoView({ behavior: "smooth", block: "start" })
}

document.getElementById("tablaResumen").addEventListener("click", (evento) => {
    const clave = evento.target.closest("[data-centro]")?.dataset.centro
    if (clave) dibujarDetalle(clave)
})
document.getElementById("btnVer").addEventListener("click", cargarInforme)
document.getElementById("btnExcel").addEventListener("click", async () => {
    limpiarMensajes()
    const resultado = await descargarArchivo(`/api/informes/ausentismo/excel?${consulta()}`)
    if (resultado.status !== 200) mensaje("error", resultado.datos?.error ?? "No se pudo descargar el Excel")
})

rangoInicial()
document.addEventListener("empresa-lista", cargarInforme)
