// Paquete BP: anexos personalizados en la ficha del trabajador (por contrato). Usa contratos, trabajador y
// cargarFicha de trabajador.js, y el editor de editor-clausulas.js.
let personalizadosPorContrato = new Map()
let plantillasAnexo = []
let personalizadoEnEdicion = null
let contratoPersonalizado = null

const ESTADOS_PERSONALIZADO = { pendiente: ["advertencia", "Firma pendiente"], firmado: ["exito", "Firmado"], anulado: ["peligro", "Anulado"] }

async function cargarPersonalizados(lista) {
    const respuestas = await Promise.all(lista.map((c) => llamarApi(`/api/anexos-personalizados?contrato_id=${c.id}`)))
    personalizadosPorContrato = new Map(lista.map((c, i) => [c.id, respuestas[i].status === 200 ? respuestas[i].datos : []]))
}

function htmlPersonalizados(contrato) {
    const anexos = personalizadosPorContrato.get(contrato.id) ?? []
    if (anexos.length === 0) return ""
    return `<table class="tabla-anexos">
        <thead><tr><th>Fecha</th><th>Anexo personalizado</th><th>Estado</th><th></th></tr></thead>
        <tbody>${anexos.map((a) => {
            const [clase, texto] = ESTADOS_PERSONALIZADO[a.estado] ?? ["info", a.estado]
            const pendiente = a.estado === "pendiente" && contrato.estado === "vigente"
            return `<tr>
                <td>${escaparHtml(fechaCorta(a.fecha))}</td>
                <td>${escaparHtml(a.titulo)} <span class="texto-suave">· ${a.clausulas.length} cláusula${a.clausulas.length === 1 ? "" : "s"}</span>${a.estado === "anulado" ? `<br><span class="texto-suave">Anulado el ${escaparHtml(fechaCorta(a.fecha_anulacion))}: ${escaparHtml(a.motivo_anulacion ?? "")}</span>` : ""}</td>
                <td><span class="insignia ${clase}">${texto}</span>${a.fecha_firma ? ` <span class="texto-suave">${escaparHtml(fechaCorta(a.fecha_firma))}</span>` : ""}</td>
                <td>${pendiente ? `<button type="button" class="chico" data-firmar-personalizado="${a.id}">Firmar</button>
                    <button type="button" class="chico secundario" data-editar-personalizado="${a.id}" data-contrato="${contrato.id}">Editar</button>
                    <button type="button" class="chico peligro" data-descartar-personalizado="${a.id}">Descartar</button> ` : ""}${a.estado === "firmado" ? `<button type="button" class="chico peligro" data-anular-personalizado="${a.id}">Anular (error)</button> ` : ""}<button type="button" class="chico secundario" data-pdf-personalizado="${a.id}">PDF</button>
                    <button type="button" class="chico secundario" data-word-personalizado="${a.id}">Word</button></td>
            </tr>`
        }).join("")}</tbody></table>`
}

function avisoFaltan(faltan) {
    document.getElementById("avisoFaltan").innerHTML = faltan?.length
        ? `<p class="aviso">Al trabajador le faltan datos para: ${faltan.map((f) => `{${escaparHtml(f)}}`).join(", ")}. Quedaron como «________»: complétalos en la ficha o escríbelos en el texto antes de firmar.</p>`
        : ""
}

async function abrirPersonalizado(contratoId, anexo = null) {
    contratoPersonalizado = contratos.find((c) => c.id === Number(contratoId))
    personalizadoEnEdicion = anexo
    const panel = document.getElementById("panelPersonalizado")
    panel.hidden = false
    document.getElementById("tituloPersonalizado").textContent = anexo ? `Editar anexo personalizado (contrato #${contratoPersonalizado.id})` : `Nuevo anexo personalizado (contrato #${contratoPersonalizado.id})`
    document.getElementById("botonPersonalizado").textContent = anexo ? "Guardar cambios" : "Crear anexo"
    document.getElementById("campoPlantillaPersonalizado").hidden = Boolean(anexo)
    avisoFaltan([])
    await dibujarAyudaCampos(document.getElementById("ayudaCamposPersonalizado"))
    if (anexo) {
        document.getElementById("fechaPersonalizado").value = anexo.fecha
        document.getElementById("tituloDocumentoPersonalizado").value = anexo.titulo
        dibujarClausulas(document.getElementById("clausulasPersonalizado"), anexo.clausulas)
    } else {
        const resultado = await llamarApi(`/api/anexos-personalizados/plantillas?empresa_id=${trabajador.empresa_id}`)
        plantillasAnexo = resultado.status === 200 ? resultado.datos.filter((p) => p.activa) : []
        document.getElementById("plantillaPersonalizado").innerHTML = '<option value="">En blanco (sin plantilla)</option>'
            + plantillasAnexo.map((p) => `<option value="${p.id}">${escaparHtml(p.nombre)}</option>`).join("")
        const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
        document.getElementById("fechaPersonalizado").value = hoy < contratoPersonalizado.fecha_inicio ? contratoPersonalizado.fecha_inicio : hoy
        document.getElementById("tituloDocumentoPersonalizado").value = "ANEXO DE CONTRATO DE TRABAJO"
        dibujarClausulas(document.getElementById("clausulasPersonalizado"), [])
    }
    panel.scrollIntoView({ behavior: "smooth" })
}

// Al elegir plantilla: sus cláusulas con los datos del trabajador, listas para revisar y editar.
async function aplicarPlantillaPersonalizado() {
    const id = document.getElementById("plantillaPersonalizado").value
    if (!id) {
        avisoFaltan([])
        return
    }
    const fecha = document.getElementById("fechaPersonalizado").value
    const resultado = await llamarApi(`/api/anexos-personalizados/vista-previa?contrato_id=${contratoPersonalizado.id}&plantilla_id=${id}&fecha=${fecha}`)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo cargar la plantilla")
        return
    }
    document.getElementById("tituloDocumentoPersonalizado").value = resultado.datos.titulo
    dibujarClausulas(document.getElementById("clausulasPersonalizado"), resultado.datos.clausulas)
    avisoFaltan(resultado.datos.faltan)
}

document.getElementById("plantillaPersonalizado").addEventListener("change", aplicarPlantillaPersonalizado)
document.getElementById("cancelarPersonalizado").addEventListener("click", () => {
    document.getElementById("panelPersonalizado").hidden = true
    personalizadoEnEdicion = null
})

document.getElementById("formPersonalizado").addEventListener("submit", async (evento) => {
    evento.preventDefault()
    limpiarMensajes()
    const cuerpo = {
        fecha: document.getElementById("fechaPersonalizado").value,
        titulo: document.getElementById("tituloDocumentoPersonalizado").value,
        clausulas: leerClausulas(document.getElementById("clausulasPersonalizado"))
    }
    const resultado = personalizadoEnEdicion
        ? await llamarApi(`/api/anexos-personalizados/${personalizadoEnEdicion.id}`, { method: "PUT", body: JSON.stringify(cuerpo) })
        : await llamarApi("/api/anexos-personalizados", { method: "POST", body: JSON.stringify({ ...cuerpo, contrato_id: contratoPersonalizado.id, plantilla_id: document.getElementById("plantillaPersonalizado").value || null }) })
    if (![200, 201].includes(resultado.status)) {
        mensaje("error", resultado.datos?.error ?? "No se pudo guardar el anexo")
        return
    }
    document.getElementById("panelPersonalizado").hidden = true
    personalizadoEnEdicion = null
    mensaje("info", resultado.datos.faltan?.length
        ? `Anexo guardado, pero le faltan datos (${resultado.datos.faltan.join(", ")}): edítalo antes de firmarlo.`
        : "Anexo guardado. Queda pendiente hasta que se firme.")
    await cargarFicha()
})

document.getElementById("contratos").addEventListener("click", async (evento) => {
    const boton = evento.target.closest("button")
    if (!boton) return
    const d = boton.dataset
    if (d.nuevoPersonalizado) {
        await abrirPersonalizado(d.nuevoPersonalizado)
        return
    }
    if (d.editarPersonalizado) {
        const anexo = (personalizadosPorContrato.get(Number(d.contrato)) ?? []).find((a) => a.id === Number(d.editarPersonalizado))
        await abrirPersonalizado(d.contrato, anexo)
        return
    }
    if (d.pdfPersonalizado || d.wordPersonalizado) {
        limpiarMensajes()
        const resultado = await descargarArchivo(d.pdfPersonalizado ? `/api/anexos-personalizados/${d.pdfPersonalizado}/documento` : `/api/anexos-personalizados/${d.wordPersonalizado}/word`)
        if (resultado.status !== 200) mensaje("error", resultado.datos?.error ?? "No se pudo generar el documento")
        return
    }
    let resultado = null
    if (d.firmarPersonalizado) {
        const fecha = prompt("Fecha en que se firmó el anexo (AAAA-MM-DD):", new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date()))
        if (!fecha) return
        resultado = await llamarApi(`/api/anexos-personalizados/${d.firmarPersonalizado}/firmar`, { method: "PATCH", body: JSON.stringify({ fecha_firma: fecha.trim() }) })
    } else if (d.descartarPersonalizado) {
        if (!confirm("¿Descartar este anexo pendiente? Se elimina.")) return
        resultado = await llamarApi(`/api/anexos-personalizados/${d.descartarPersonalizado}`, { method: "DELETE" })
    } else if (d.anularPersonalizado) {
        const motivo = prompt("Motivo de la anulación (el anexo queda guardado como anulado):")
        if (!motivo) return
        resultado = await llamarApi(`/api/anexos-personalizados/${d.anularPersonalizado}/anular`, { method: "PATCH", body: JSON.stringify({ motivo: motivo.trim() }) })
    } else {
        return
    }
    limpiarMensajes()
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo completar la acción")
        return
    }
    mensaje("info", d.firmarPersonalizado ? "Anexo registrado como firmado." : d.descartarPersonalizado ? "Anexo descartado." : "Anexo anulado.")
    await cargarFicha()
})
