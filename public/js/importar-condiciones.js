requiereLogin()

// Paquete BC. Mismas columnas que src/remuneraciones/importacion_condiciones.js
const CARGAS = {
    pactados: {
        columnas: ["rut", "dv", "tipo", "monto", "concepto", "desde"],
        archivoCsv: "plantilla-sueldos-pactados.csv",
        ayuda: "Cada fila registra el pactado desde esa fecha (como «Registrar o cambiar el pactado» en la ficha). Si el trabajador ya tiene uno desde la misma fecha, se reemplaza. Con tipo «sin pactado» deja de completarse desde esa fecha. El pactado no aparece en la liquidación, el contrato ni otros documentos: solo se usa para el cálculo.",
        unidad: "pactado(s)"
    },
    permanentes: {
        columnas: ["rut", "dv", "concepto", "tipo", "monto", "cuotas", "proporcional", "desde", "hasta", "glosa"],
        archivoCsv: "plantilla-variables-permanentes.csv",
        ayuda: "Cada fila crea una variable permanente (todos los meses, o hasta el mes indicado) o un préstamo en cuotas (un descuento con el monto de cada cuota). Se agregan a los meses abiertos que les tocan, igual que al crearlas en «Permanentes y préstamos».",
        unidad: "variable(s)"
    }
}

let tipoCarga = new URLSearchParams(location.search).get("tipo") === "permanentes" ? "permanentes" : "pactados"
let filas = []

const formatoPesos = (n) => `$${Math.round(Number(n)).toLocaleString("es-CL")}`
const textoMesCarga = (mes) => (mes ? mes.split("-").reverse().join("-") : "")

function elegirTipo(tipo) {
    tipoCarga = tipo
    document.querySelectorAll("input[name=tipoCarga]").forEach((r) => { r.checked = r.value === tipo })
    document.getElementById("ayudaTipo").textContent = CARGAS[tipo].ayuda
    history.replaceState(null, "", `?tipo=${tipo}`)
    limpiarMensajes()
    reiniciarArchivo()
    cargarGuia()
}

document.querySelectorAll("input[name=tipoCarga]").forEach((r) => r.addEventListener("change", () => elegirTipo(r.value)))

document.getElementById("btnPlantilla").addEventListener("click", async function () {
    limpiarMensajes()
    if (exigirEmpresaActual() === null) {
        return
    }
    const resultado = await descargarArchivo(`/api/importar-condiciones/${tipoCarga}/plantilla.xlsx?empresa_id=${empresaActual()}`)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo descargar la plantilla")
    }
})

document.getElementById("btnPlantillaCsv").addEventListener("click", function () {
    descargarCsv(CARGAS[tipoCarga].archivoCsv, CARGAS[tipoCarga].columnas.map((columna) => [columna, () => ""]), [])
})

async function cargarGuia() {
    document.getElementById("tablaColumnas").innerHTML = ""
    document.getElementById("tablaValores").innerHTML = ""
    if (!empresaActual()) {
        return
    }
    const resultado = await llamarApi(`/api/importar-condiciones/${tipoCarga}/guia?empresa_id=${empresaActual()}`)
    if (resultado.status !== 200) {
        return
    }
    document.getElementById("tablaColumnas").innerHTML = `<table class="tabla-ayuda"><tbody>${resultado.datos.columnas.map((c) => `
        <tr><td><strong>${escaparHtml(c.columna)}</strong>${c.obligatoria === "sí" ? " *" : ""}</td><td>${escaparHtml(c.ayuda)}</td></tr>`).join("")}
    </tbody></table>`
    document.getElementById("tablaValores").innerHTML = `<table class="tabla-ayuda"><tbody>${resultado.datos.valores.map((g) => `
        <tr><td><strong>${escaparHtml(g.columna)}</strong></td><td>${g.valores.map((v) => escaparHtml(v)).join(" · ") || "<span class=\"texto-suave\">No hay conceptos disponibles</span>"}</td></tr>`).join("")}
    </tbody></table>`
}

const nombreColumna = (titulo) => normalizar(titulo).trim().replace(/\s+/g, "_")

async function revisar(confirmar) {
    limpiarMensajes()
    const resultado = await llamarApi(`/api/importar-condiciones/${tipoCarga}`, {
        method: "POST",
        body: JSON.stringify({ empresa_id: empresaActual(), filas, confirmar })
    })
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo revisar la planilla")
        return null
    }
    return resultado.datos
}

const TIPOS_PACTADO = { liquido: "Líquido", imponible: "Imponible", sin_pactado: "Sin pactado" }

function filaPactado(c) {
    return `<tr><td class="numero">${escaparHtml(c.fila)}</td><td>${escaparHtml(c.rut)}</td><td>${escaparHtml(c.nombre)}</td>
        <td>${escaparHtml(c.vigente_desde.split("-").reverse().join("-"))}</td><td>${escaparHtml(TIPOS_PACTADO[c.tipo] ?? c.tipo)}</td>
        <td class="numero">${c.tipo === "sin_pactado" ? "—" : formatoPesos(c.monto)}</td><td>${escaparHtml(c.concepto ?? "—")}</td></tr>`
}

function filaPermanente(c) {
    const vigencia = c.hasta_mes ? `${textoMesCarga(c.desde_mes)} a ${textoMesCarga(c.hasta_mes)}` : `Desde ${textoMesCarga(c.desde_mes)}`
    return `<tr><td class="numero">${escaparHtml(c.fila)}</td><td>${escaparHtml(c.rut)}</td><td>${escaparHtml(c.nombre)}</td>
        <td>${escaparHtml(c.concepto)}</td><td>${c.tipo === "cuotas" ? `Préstamo en ${escaparHtml(c.cuotas)} cuotas` : "Permanente"}</td>
        <td class="numero">${formatoPesos(c.monto)}</td><td>${escaparHtml(vigencia)}</td><td>${c.proporcional ? "Sí" : "No"}</td><td>${escaparHtml(c.glosa ?? "")}</td></tr>`
}

function mostrarRevision(datos) {
    const panel = document.getElementById("panelRevision")
    const boton = document.getElementById("btnConfirmar")
    const resumen = document.getElementById("resumenRevision")
    const tabla = document.getElementById("tablaRevision")
    const unidad = CARGAS[tipoCarga].unidad
    panel.hidden = false

    if (datos.errores.length > 0) {
        boton.hidden = true
        resumen.innerHTML = `<span class="insignia peligro">${datos.errores.length} fila(s) con errores</span> de ${datos.total}. Corrige la planilla y vuelve a subirla; no se cargó nada.`
        tabla.innerHTML = `<table><thead><tr><th>Fila</th><th>RUT</th><th>Errores</th></tr></thead><tbody>${datos.errores.map((e) => `
            <tr><td class="numero">${escaparHtml(e.fila)}</td><td>${escaparHtml(e.rut)}</td><td class="celda-larga">${escaparHtml(e.motivos.join("; "))}</td></tr>`).join("")}
        </tbody></table>`
        return
    }

    boton.hidden = false
    boton.textContent = `Registrar ${datos.cambios.length} ${unidad}`
    resumen.innerHTML = `<span class="insignia exito">Todo correcto</span> ${datos.cambios.length} ${unidad}. Revisa y presiona "Registrar".`
    tabla.innerHTML = tipoCarga === "pactados"
        ? `<table><thead><tr><th>Fila</th><th>RUT</th><th>Nombre</th><th>Desde</th><th>Tipo</th><th>Monto</th><th>Se completa con</th></tr></thead><tbody>${datos.cambios.map(filaPactado).join("")}</tbody></table>`
        : `<table><thead><tr><th>Fila</th><th>RUT</th><th>Nombre</th><th>Concepto</th><th>Tipo</th><th>Monto</th><th>Meses</th><th>Proporcional</th><th>Glosa</th></tr></thead><tbody>${datos.cambios.map(filaPermanente).join("")}</tbody></table>`
}

const campoArchivo = document.getElementById("archivo")
const botonRevisar = document.getElementById("btnRevisar")

function reiniciarArchivo() {
    document.getElementById("panelRevision").hidden = true
    campoArchivo.value = ""
    filas = []
    document.getElementById("nombreArchivo").textContent = "Ningún archivo elegido"
    botonRevisar.disabled = true
}

campoArchivo.addEventListener("change", function () {
    limpiarMensajes()
    document.getElementById("panelRevision").hidden = true
    const archivo = this.files[0]
    document.getElementById("nombreArchivo").textContent = archivo ? archivo.name : "Ningún archivo elegido"
    botonRevisar.disabled = !archivo
})

botonRevisar.addEventListener("click", async function () {
    limpiarMensajes()
    document.getElementById("panelRevision").hidden = true
    const archivo = campoArchivo.files[0]
    if (!archivo) {
        mensaje("error", "Primero elige la planilla.")
        return
    }
    if (exigirEmpresaActual() === null) {
        return
    }

    const matriz = leerCsv(await leerArchivo(archivo))
    if (matriz.length < 2) {
        mensaje("error", "La planilla no tiene filas con datos.")
        return
    }

    const columnas = CARGAS[tipoCarga].columnas
    const encabezado = matriz[0].map(nombreColumna)
    const faltantes = columnas.filter((columna) => !encabezado.includes(columna))
    if (faltantes.length > 0) {
        mensaje("error", `A la planilla le faltan columnas: ${faltantes.join(", ")}. ¿Elegiste el tipo de carga correcto? Usa la plantilla sin cambiar los títulos.`)
        return
    }

    filas = matriz.slice(1)
        .map((valores) => Object.fromEntries(encabezado.map((columna, i) => [columna, (valores[i] ?? "").trim()])))
        .filter((fila) => columnas.some((columna) => fila[columna] !== ""))
    botonRevisar.disabled = true
    botonRevisar.textContent = "Revisando…"
    const datos = await revisar(false)
    botonRevisar.disabled = false
    botonRevisar.textContent = "Subir y revisar"
    if (datos) {
        mostrarRevision(datos)
    }
})

document.getElementById("btnConfirmar").addEventListener("click", async function () {
    const unidad = CARGAS[tipoCarga].unidad
    if (!confirm(`¿Registrar ${filas.length} ${unidad} en la empresa elegida?`)) {
        return
    }
    this.disabled = true
    const datos = await revisar(true)
    this.disabled = false
    if (!datos) {
        return
    }
    if (!datos.confirmado) {
        mostrarRevision(datos)
        return
    }
    reiniciarArchivo()
    mensaje("info", tipoCarga === "pactados"
        ? `Listo: se registraron ${datos.registrados} pactado(s). Se aplican al recalcular las liquidaciones; los ves en la ficha de cada trabajador.`
        : `Listo: se crearon ${datos.registrados} variable(s). Ya están en los meses abiertos que les tocan; las ves en «Permanentes y préstamos».`)
})

document.addEventListener("empresa-lista", () => { limpiarMensajes(); reiniciarArchivo(); cargarGuia() })
elegirTipo(tipoCarga)
