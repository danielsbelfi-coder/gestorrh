requiereLogin()

// Paquete BI: carga masiva de centros de costo. Mismas columnas que src/empresas/importacion_centros.js
const COLUMNAS_CENTROS = ["rut", "dv", "centro", "desde"]
let filasCentros = []

const campoArchivo = document.getElementById("archivo")
const botonRevisar = document.getElementById("btnRevisar")
const nombreColumna = (titulo) => normalizar(titulo).trim().replace(/\s+/g, "_")

async function cargarGuiaCentros() {
    document.getElementById("tablaColumnas").innerHTML = ""
    document.getElementById("tablaValores").innerHTML = ""
    if (!empresaActual()) return
    const resultado = await llamarApi(`/api/centros-costo/importar/guia?empresa_id=${empresaActual()}`)
    if (resultado.status !== 200) return
    document.getElementById("tablaColumnas").innerHTML = `<table class="tabla-ayuda"><tbody>${resultado.datos.columnas.map((c) => `
        <tr><td><strong>${escaparHtml(c.columna)}</strong>${c.obligatoria === "sí" ? " *" : ""}</td><td>${escaparHtml(c.ayuda)}</td></tr>`).join("")}</tbody></table>`
    document.getElementById("tablaValores").innerHTML = `<table class="tabla-ayuda"><tbody>${resultado.datos.centros.map((c) => `
        <tr><td><strong>${escaparHtml(c.codigo ?? "")}</strong></td><td>${escaparHtml(c.nombre)}</td></tr>`).join("")}
        <tr><td><strong>sin centro</strong></td><td>Deja al trabajador sin centro de costo desde esa fecha</td></tr></tbody></table>`
}

function reiniciarArchivo() {
    document.getElementById("panelRevision").hidden = true
    campoArchivo.value = ""
    filasCentros = []
    document.getElementById("nombreArchivo").textContent = "Ningún archivo elegido"
    botonRevisar.disabled = true
}

async function revisarCentros(confirmar) {
    limpiarMensajes()
    const resultado = await llamarApi("/api/centros-costo/importar", { method: "POST", body: JSON.stringify({ empresa_id: empresaActual(), filas: filasCentros, confirmar }) })
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo revisar la planilla")
        return null
    }
    return resultado.datos
}

function mostrarRevisionCentros(datos) {
    const boton = document.getElementById("btnConfirmar")
    const resumen = document.getElementById("resumenRevision")
    const tabla = document.getElementById("tablaRevision")
    document.getElementById("panelRevision").hidden = false
    if (datos.errores.length > 0) {
        boton.hidden = true
        resumen.innerHTML = `<span class="insignia peligro">${datos.errores.length} fila(s) con errores</span> de ${datos.total}. Corrige la planilla y vuelve a subirla; no se cargó nada.`
        tabla.innerHTML = `<table><thead><tr><th>Fila</th><th>RUT</th><th>Errores</th></tr></thead><tbody>${datos.errores.map((e) => `
            <tr><td class="numero">${escaparHtml(e.fila)}</td><td>${escaparHtml(e.rut)}</td><td class="celda-larga">${escaparHtml(e.motivos.join("; "))}</td></tr>`).join("")}</tbody></table>`
        return
    }
    boton.hidden = false
    boton.textContent = `Asignar ${datos.cambios.length} centro(s) de costo`
    resumen.innerHTML = `<span class="insignia exito">Todo correcto</span> ${datos.cambios.length} asignación(es). Revisa y presiona "Asignar".`
    tabla.innerHTML = `<table><thead><tr><th>Fila</th><th>RUT</th><th>Nombre</th><th>Centro de costo</th><th>Desde</th></tr></thead><tbody>${datos.cambios.map((c) => `
        <tr><td class="numero">${escaparHtml(c.fila)}</td><td>${escaparHtml(c.rut)}</td><td>${escaparHtml(c.nombre)}</td><td>${escaparHtml(c.centro)}</td><td>${escaparHtml(c.vigente_desde.split("-").reverse().join("-"))}</td></tr>`).join("")}</tbody></table>`
}

document.getElementById("btnPlantilla").addEventListener("click", async () => {
    limpiarMensajes()
    if (exigirEmpresaActual() === null) return
    const resultado = await descargarArchivo(`/api/centros-costo/importar/plantilla.xlsx?empresa_id=${empresaActual()}`)
    if (resultado.status !== 200) mensaje("error", resultado.datos?.error ?? "No se pudo descargar la plantilla")
})

document.getElementById("btnPlantillaCsv").addEventListener("click", () => {
    descargarCsv("plantilla-centros-de-costo.csv", COLUMNAS_CENTROS.map((columna) => [columna, () => ""]), [])
})

campoArchivo.addEventListener("change", function () {
    limpiarMensajes()
    document.getElementById("panelRevision").hidden = true
    const archivo = this.files[0]
    document.getElementById("nombreArchivo").textContent = archivo ? archivo.name : "Ningún archivo elegido"
    botonRevisar.disabled = !archivo
})

botonRevisar.addEventListener("click", async () => {
    limpiarMensajes()
    document.getElementById("panelRevision").hidden = true
    const archivo = campoArchivo.files[0]
    if (!archivo) {
        mensaje("error", "Primero elige la planilla.")
        return
    }
    if (exigirEmpresaActual() === null) return
    const matriz = leerCsv(await leerArchivo(archivo))
    if (matriz.length < 2) {
        mensaje("error", "La planilla no tiene filas con datos.")
        return
    }
    const encabezado = matriz[0].map(nombreColumna)
    const faltantes = COLUMNAS_CENTROS.filter((c) => !encabezado.includes(c))
    if (faltantes.length > 0) {
        mensaje("error", `A la planilla le faltan columnas: ${faltantes.join(", ")}. Usa la plantilla sin cambiar los títulos.`)
        return
    }
    filasCentros = matriz.slice(1)
        .map((valores) => Object.fromEntries(encabezado.map((c, i) => [c, (valores[i] ?? "").trim()])))
        .filter((fila) => COLUMNAS_CENTROS.some((c) => fila[c] !== ""))
    botonRevisar.disabled = true
    botonRevisar.textContent = "Revisando…"
    const datos = await revisarCentros(false)
    botonRevisar.disabled = false
    botonRevisar.textContent = "Subir y revisar"
    if (datos) mostrarRevisionCentros(datos)
})

document.getElementById("btnConfirmar").addEventListener("click", async function () {
    if (!confirm(`¿Asignar ${filasCentros.length} centro(s) de costo en la empresa elegida?`)) return
    this.disabled = true
    const datos = await revisarCentros(true)
    this.disabled = false
    if (!datos) return
    if (!datos.confirmado) {
        mostrarRevisionCentros(datos)
        return
    }
    reiniciarArchivo()
    mensaje("info", `Listo: se registraron ${datos.registrados} asignación(es) de centro de costo. Las ves en Centros de costo y en Contratos.`)
})

document.addEventListener("empresa-lista", () => { limpiarMensajes(); reiniciarArchivo(); cargarGuiaCentros() })
