requiereLogin()

// Paquete BK: nómina de trabajadores (pantalla resumida; el Excel trae todas las columnas de la ficha).
const fechaNomina = (f) => (f ? String(f).slice(0, 10).split("-").reverse().join("-") : "")

function consultaNomina() {
    const p = new URLSearchParams({ empresa_id: empresaActual(), estado: document.getElementById("estado").value, fecha: document.getElementById("fecha").value })
    if (document.getElementById("centro").value) p.set("centro", document.getElementById("centro").value)
    if (document.getElementById("buscar").value.trim()) p.set("buscar", document.getElementById("buscar").value.trim())
    return p.toString()
}

async function cargarCentrosNomina() {
    const select = document.getElementById("centro")
    select.innerHTML = '<option value="">Todos</option><option value="sin">Sin centro de costo</option>'
    const resultado = await llamarApi(`/api/centros-costo?empresa_id=${empresaActual()}`)
    if (resultado.status === 200) {
        for (const c of resultado.datos) select.insertAdjacentHTML("beforeend", `<option value="${c.id}">${escaparHtml(c.codigo ? `${c.codigo} · ${c.nombre}` : c.nombre)}</option>`)
    }
}

async function cargarNomina() {
    limpiarMensajes()
    document.getElementById("seccionNomina").hidden = true
    if (!empresaActual()) return
    const resultado = await llamarApi(`/api/informes/trabajadores?${consultaNomina()}`)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo cargar la nómina")
        return
    }
    const { corte, columnas, filas, trabajador_ids } = resultado.datos
    document.getElementById("tituloNomina").textContent = `${filas.length} trabajador(es) al ${fechaNomina(corte)}`
    const numerica = (titulo) => /^(Sueldo base|Monto pactado|Total haberes permanentes)$/.test(titulo)
    const celda = (titulo, valor) => numerica(titulo) && valor !== "" ? `<td class="numero">${escaparHtml(pesos(valor))}</td>` : `<td>${escaparHtml(String(valor ?? ""))}</td>`
    document.getElementById("tablaNomina").innerHTML = filas.length === 0 ? '<p class="texto-suave">No hay trabajadores con esos filtros.</p>' : `<table class="tabla-ancha">
        <thead><tr><th></th>${columnas.map((c) => `<th>${escaparHtml(c)}</th>`).join("")}</tr></thead>
        <tbody>${filas.map((fila, i) => `<tr><td><a class="boton chico secundario" href="trabajador.html?id=${trabajador_ids[i]}">Ficha</a></td>${fila.map((v, j) => celda(columnas[j], v)).join("")}</tr>`).join("")}</tbody></table>`
    document.getElementById("seccionNomina").hidden = false
}

document.getElementById("btnVer").addEventListener("click", cargarNomina)
document.getElementById("estado").addEventListener("change", cargarNomina)
document.getElementById("buscar").addEventListener("keydown", (e) => { if (e.key === "Enter") cargarNomina() })
document.getElementById("btnExcel").addEventListener("click", async () => {
    limpiarMensajes()
    if (exigirEmpresaActual() === null) return
    const resultado = await descargarArchivo(`/api/informes/trabajadores/excel?${consultaNomina()}`)
    if (resultado.status !== 200) mensaje("error", resultado.datos?.error ?? "No se pudo descargar el Excel")
})

document.getElementById("fecha").value = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
document.addEventListener("empresa-lista", async () => { await cargarCentrosNomina(); cargarNomina() })
