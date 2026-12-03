requiereLogin()

// Paquete BG: libro de remuneraciones detallado (pantalla: lo principal; el Excel trae cada concepto).
let libroDatos = null

function rangoDelLibro() {
    const hoy = new Date()
    const mes = (d) => d.toISOString().slice(0, 7)
    document.getElementById("desde").value = mes(new Date(Date.UTC(hoy.getFullYear(), hoy.getMonth(), 1)))
    document.getElementById("hasta").value = mes(new Date(Date.UTC(hoy.getFullYear(), hoy.getMonth(), 1)))
}

function consultaLibro() {
    const p = new URLSearchParams({ empresa_id: empresaActual(), desde: document.getElementById("desde").value, hasta: document.getElementById("hasta").value })
    if (document.getElementById("centro").value) p.set("centro", document.getElementById("centro").value)
    if (document.getElementById("buscar").value.trim()) p.set("buscar", document.getElementById("buscar").value.trim())
    return p.toString()
}

async function cargarCentrosLibro() {
    const select = document.getElementById("centro")
    select.innerHTML = '<option value="">Todos</option><option value="sin">Sin centro de costo</option>'
    const resultado = await llamarApi(`/api/centros-costo?empresa_id=${empresaActual()}`)
    if (resultado.status === 200) {
        for (const c of resultado.datos) select.insertAdjacentHTML("beforeend", `<option value="${c.id}">${escaparHtml(c.codigo ? `${c.codigo} · ${c.nombre}` : c.nombre)}</option>`)
    }
}

async function cargarLibro() {
    limpiarMensajes()
    document.getElementById("seccionLibro").hidden = true
    if (!empresaActual()) return
    const resultado = await llamarApi(`/api/informes/libro-remuneraciones?${consultaLibro()}`)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo cargar el libro")
        return
    }
    libroDatos = resultado.datos
    if (libroDatos.avisos.length) mensaje("info", libroDatos.avisos.join(". ") + ".")
    dibujarLibro()
}

const columnasMonto = [["dias_pagados", "Días pagados", false], ["imponible", "Imponible", true], ["no_imponible", "No imponible", true], ["haberes", "Total haberes", true], ["descuentos", "Descuentos", true], ["liquido", "Líquido", true], ["aportes", "Aportes empleador", true], ["costo", "Costo empresa", true]]

function dibujarLibro() {
    const porMes = document.getElementById("porMes").checked
    const filas = porMes ? libroDatos.filas : libroDatos.por_trabajador
    document.getElementById("tituloLibro").textContent = porMes ? "Detalle mes a mes" : "Total por trabajador"
    document.getElementById("textoConceptos").textContent = `${libroDatos.conceptos.length} concepto(s) distintos en el rango; descarga el Excel para verlos en columnas, con cantidades.`
    const celda = (valor, monto) => `<td class="numero">${monto ? escaparHtml(pesos(valor)) : escaparHtml(String(valor))}</td>`
    document.getElementById("tablaLibro").innerHTML = filas.length === 0 ? '<p class="texto-suave">No hay liquidaciones con esos filtros.</p>' : `<table>
        <thead><tr>${porMes ? "<th>Mes</th>" : ""}<th>RUT</th><th>Nombre</th><th>Centro de costo</th>${porMes ? "<th>Estado</th>" : '<th class="numero">Meses</th>'}${columnasMonto.map(([, t]) => `<th class="numero">${t}</th>`).join("")}</tr></thead>
        <tbody>${filas.map((f) => `<tr>${porMes ? `<td>${escaparHtml(f.mes.slice(5, 7) + "-" + f.mes.slice(0, 4))}</td>` : ""}<td>${escaparHtml(f.rut)}</td><td>${escaparHtml(f.nombre)}</td><td>${escaparHtml(f.centro ?? "")}</td>${porMes ? `<td>${escaparHtml(f.estado)}</td>` : `<td class="numero">${f.meses}</td>`}${columnasMonto.map(([k, , m]) => celda(f[k], m)).join("")}</tr>`).join("")}
        <tr class="total"><td colspan="${porMes ? 5 : 4}"><strong>Total</strong></td>${columnasMonto.map(([k, , m]) => `<td class="numero"><strong>${m ? escaparHtml(pesos(libroDatos.total[k])) : libroDatos.total[k]}</strong></td>`).join("")}</tr>
        </tbody></table>`
    document.getElementById("seccionLibro").hidden = false
}

document.getElementById("btnVer").addEventListener("click", cargarLibro)
document.getElementById("porMes").addEventListener("change", () => libroDatos && dibujarLibro())
document.getElementById("buscar").addEventListener("keydown", (e) => { if (e.key === "Enter") cargarLibro() })
document.getElementById("btnExcel").addEventListener("click", async () => {
    limpiarMensajes()
    if (exigirEmpresaActual() === null) return
    const resultado = await descargarArchivo(`/api/informes/libro-remuneraciones/excel?${consultaLibro()}`)
    if (resultado.status !== 200) mensaje("error", resultado.datos?.error ?? "No se pudo descargar el Excel")
})

rangoDelLibro()
document.addEventListener("empresa-lista", async () => { await cargarCentrosLibro(); cargarLibro() })
