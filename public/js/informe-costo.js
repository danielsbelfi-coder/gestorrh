requiereLogin()

// Paquete AX: informe de costo empresa por centro de costo y mes.
let informe = null

function mesIso(fecha) {
    return fecha.toISOString().slice(0, 7)
}

function rangoInicial() {
    const hoy = new Date()
    const hasta = new Date(Date.UTC(hoy.getFullYear(), hoy.getMonth(), 1))
    const desde = new Date(Date.UTC(hoy.getFullYear(), hoy.getMonth() - 2, 1))
    document.getElementById("desde").value = mesIso(desde)
    document.getElementById("hasta").value = mesIso(hasta)
}

function consulta() {
    return `empresa_id=${empresaActual()}&desde=${document.getElementById("desde").value}&hasta=${document.getElementById("hasta").value}`
}

const nombreCentro = (c) => (c.codigo ? `${c.codigo} · ${c.nombre}` : c.nombre)
const mesCorto = (m) => `${m.slice(5, 7)}-${m.slice(0, 4)}`

async function cargarInforme() {
    limpiarMensajes()
    for (const id of ["seccionResumen", "seccionDetalle", "seccionFiniquitos"]) document.getElementById(id).hidden = true
    if (!empresaActual()) {
        return
    }
    const resultado = await llamarApi(`/api/informes-costo?${consulta()}`)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo cargar el informe")
        return
    }
    informe = resultado.datos
    if (informe.avisos.length) {
        mensaje("info", informe.avisos.join(". ") + ".")
    }
    dibujarResumen()
    dibujarFiniquitos()
}

function dibujarResumen() {
    const { meses, centros, totalPorMes, total } = informe
    if (centros.length === 0) {
        document.getElementById("tablaResumen").innerHTML = `<p class="texto-suave">No hay liquidaciones en el rango.</p>`
        document.getElementById("seccionResumen").hidden = false
        return
    }
    document.getElementById("tablaResumen").innerHTML = `<table>
        <thead><tr><th>Centro de costo</th>${meses.map((m) => `<th class="numero">${escaparHtml(mesCorto(m))}</th>`).join("")}<th class="numero">Total</th><th class="numero">Trabajadores</th></tr></thead>
        <tbody>${centros.map((c) => `<tr>
            <td><button type="button" class="enlace" data-centro="${escaparHtml(c.clave)}">${escaparHtml(nombreCentro(c))}</button></td>
            ${meses.map((m) => `<td class="numero">${c.porMes[m].costo ? escaparHtml(pesos(c.porMes[m].costo)) : "—"}</td>`).join("")}
            <td class="numero"><strong>${escaparHtml(pesos(c.total.costo))}</strong></td><td class="numero">${c.total.trabajadores}</td></tr>`).join("")}
        <tr class="total"><td><strong>Total</strong></td>${meses.map((m) => `<td class="numero"><strong>${escaparHtml(pesos(totalPorMes[m].costo))}</strong></td>`).join("")}
            <td class="numero"><strong>${escaparHtml(pesos(total.costo))}</strong></td><td class="numero"><strong>${total.trabajadores}</strong></td></tr>
        </tbody></table>`
    document.getElementById("seccionResumen").hidden = false
}

function dibujarDetalle(clave) {
    const centro = informe.centros.find((c) => c.clave === clave)
    if (!centro) {
        return
    }
    const filas = informe.detalle.filter((f) => (f.centro ? String(f.centro.id) : "sin") === clave)
    document.getElementById("tituloDetalle").textContent = `Detalle: ${nombreCentro(centro)}`
    document.getElementById("tablaDetalle").innerHTML = `<table>
        <thead><tr><th>Mes</th><th class="numero">Trabajadores</th><th class="numero">Haberes</th><th class="numero">Aportes del empleador</th><th class="numero">Costo empresa</th></tr></thead>
        <tbody>${informe.meses.map((m) => { const x = centro.porMes[m]; return `<tr><td>${escaparHtml(mesCorto(m))}</td><td class="numero">${x.trabajadores}</td><td class="numero">${escaparHtml(pesos(x.haberes))}</td><td class="numero">${escaparHtml(pesos(x.aportes))}</td><td class="numero">${escaparHtml(pesos(x.costo))}</td></tr>` }).join("")}
        <tr class="total"><td><strong>Total</strong></td><td class="numero"><strong>${centro.total.trabajadores}</strong></td><td class="numero"><strong>${escaparHtml(pesos(centro.total.haberes))}</strong></td><td class="numero"><strong>${escaparHtml(pesos(centro.total.aportes))}</strong></td><td class="numero"><strong>${escaparHtml(pesos(centro.total.costo))}</strong></td></tr>
        </tbody></table>
        <table>
        <thead><tr><th>Mes</th><th>RUT</th><th>Nombre</th><th class="numero">Haberes</th><th class="numero">Aportes</th><th class="numero">Costo</th><th>Estado</th></tr></thead>
        <tbody>${filas.map((f) => `<tr><td>${escaparHtml(mesCorto(f.mes))}</td><td>${escaparHtml(f.rut)}</td><td>${escaparHtml(f.nombre)}</td><td class="numero">${escaparHtml(pesos(f.haberes))}</td><td class="numero">${escaparHtml(pesos(f.aportes))}</td><td class="numero">${escaparHtml(pesos(f.haberes + f.aportes))}</td><td>${f.estado === "emitida" ? "Emitida" : "Sin emitir"}</td></tr>`).join("")}</tbody></table>`
    const seccion = document.getElementById("seccionDetalle")
    seccion.hidden = false
    seccion.scrollIntoView({ behavior: "smooth", block: "start" })
}

function dibujarFiniquitos() {
    const seccion = document.getElementById("seccionFiniquitos")
    if (informe.finiquitos.length === 0) {
        seccion.hidden = true
        return
    }
    document.getElementById("tablaFiniquitos").innerHTML = `<table>
        <thead><tr><th>Término</th><th>Centro de costo</th><th>RUT</th><th>Nombre</th><th class="numero">Total haberes</th><th>Estado</th></tr></thead>
        <tbody>${informe.finiquitos.map((f) => `<tr><td>${escaparHtml(fechaCorta(f.fecha_termino))}</td><td>${escaparHtml(f.centro ? nombreCentro(f.centro) : "Sin centro de costo")}</td><td>${escaparHtml(f.rut)}</td><td>${escaparHtml(f.nombre)}</td><td class="numero">${escaparHtml(pesos(f.total))}</td><td>${escaparHtml(f.estado)}</td></tr>`).join("")}</tbody></table>`
    seccion.hidden = false
}

document.getElementById("tablaResumen").addEventListener("click", (evento) => {
    const clave = evento.target.closest("[data-centro]")?.dataset.centro
    if (clave) dibujarDetalle(clave)
})
document.getElementById("btnVer").addEventListener("click", cargarInforme)
document.getElementById("btnExcel").addEventListener("click", async () => {
    limpiarMensajes()
    const resultado = await descargarArchivo(`/api/informes-costo/excel?${consulta()}`)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo descargar el Excel")
    }
})

rangoInicial()
document.addEventListener("empresa-lista", cargarInforme)
