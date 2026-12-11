// Paquete BP: plantillas de anexo de la empresa.
requiereLogin()

let plantillasEmpresa = []
let plantillaEnEdicion = null

async function cargarPlantillas() {
    if (!empresaActual()) return
    const resultado = await llamarApi(`/api/anexos-personalizados/plantillas?empresa_id=${empresaActual()}`)
    const contenedor = document.getElementById("tablaPlantillas")
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudieron cargar las plantillas")
        return
    }
    plantillasEmpresa = resultado.datos
    contenedor.innerHTML = plantillasEmpresa.length === 0
        ? '<p class="texto-suave">Sin plantillas. Crea una con «Nueva plantilla».</p>'
        : `<table>
            <thead><tr><th>Nombre</th><th>Título del documento</th><th>Cláusulas</th><th>Se adjunta</th><th>Estado</th><th></th></tr></thead>
            <tbody>${plantillasEmpresa.map((p) => `<tr>
                <td>${escaparHtml(p.nombre)}</td>
                <td>${escaparHtml(p.titulo)}</td>
                <td>${p.clausulas.length}</td>
                <td>${p.adjuntar_siempre ? '<span class="insignia info">A todo contrato nuevo</span>' : "A mano"}</td>
                <td>${p.activa ? '<span class="insignia exito">Activa</span>' : '<span class="insignia">Inactiva</span>'}</td>
                <td><button type="button" class="chico secundario" data-editar-plantilla="${p.id}">Editar</button>
                    <button type="button" class="chico peligro" data-eliminar-plantilla="${p.id}">Eliminar</button></td>
            </tr>`).join("")}</tbody></table>`
}

async function abrirPlantilla(plantilla = null) {
    plantillaEnEdicion = plantilla
    document.getElementById("panelPlantilla").hidden = false
    document.getElementById("tituloPanelPlantilla").textContent = plantilla ? `Editar «${plantilla.nombre}»` : "Nueva plantilla"
    document.getElementById("botonPlantilla").textContent = plantilla ? "Guardar cambios" : "Crear plantilla"
    document.getElementById("nombrePlantilla").value = plantilla?.nombre ?? ""
    document.getElementById("tituloPlantilla").value = plantilla?.titulo ?? "ANEXO DE CONTRATO DE TRABAJO"
    document.getElementById("adjuntarPlantilla").checked = plantilla?.adjuntar_siempre ?? false
    document.getElementById("activaPlantilla").checked = plantilla?.activa ?? true
    await dibujarAyudaCampos(document.getElementById("ayudaCamposPlantilla"))
    dibujarClausulas(document.getElementById("clausulasPlantilla"), plantilla?.clausulas ?? [])
    document.getElementById("panelPlantilla").scrollIntoView({ behavior: "smooth" })
}

document.getElementById("nuevaPlantilla").addEventListener("click", () => abrirPlantilla())
document.getElementById("cancelarPlantilla").addEventListener("click", () => {
    document.getElementById("panelPlantilla").hidden = true
    plantillaEnEdicion = null
})

document.getElementById("tablaPlantillas").addEventListener("click", async (evento) => {
    const boton = evento.target.closest("button")
    if (!boton) return
    limpiarMensajes()
    if (boton.dataset.editarPlantilla) {
        await abrirPlantilla(plantillasEmpresa.find((p) => p.id === Number(boton.dataset.editarPlantilla)))
    } else if (boton.dataset.eliminarPlantilla) {
        if (!confirm("¿Eliminar esta plantilla? Los anexos ya creados con ella no cambian. Si solo quieres dejar de usarla, márcala como inactiva.")) return
        const resultado = await llamarApi(`/api/anexos-personalizados/plantillas/${boton.dataset.eliminarPlantilla}`, { method: "DELETE" })
        if (resultado.status !== 200) {
            mensaje("error", resultado.datos?.error ?? "No se pudo eliminar")
            return
        }
        mensaje("info", "Plantilla eliminada.")
        cargarPlantillas()
    }
})

document.getElementById("formPlantilla").addEventListener("submit", async (evento) => {
    evento.preventDefault()
    limpiarMensajes()
    const cuerpo = {
        empresa_id: empresaActual(),
        nombre: document.getElementById("nombrePlantilla").value,
        titulo: document.getElementById("tituloPlantilla").value,
        adjuntar_siempre: document.getElementById("adjuntarPlantilla").checked,
        activa: document.getElementById("activaPlantilla").checked,
        clausulas: leerClausulas(document.getElementById("clausulasPlantilla"))
    }
    const resultado = plantillaEnEdicion
        ? await llamarApi(`/api/anexos-personalizados/plantillas/${plantillaEnEdicion.id}`, { method: "PUT", body: JSON.stringify(cuerpo) })
        : await llamarApi("/api/anexos-personalizados/plantillas", { method: "POST", body: JSON.stringify(cuerpo) })
    if (![200, 201].includes(resultado.status)) {
        mensaje("error", resultado.datos?.error ?? "No se pudo guardar la plantilla")
        return
    }
    document.getElementById("panelPlantilla").hidden = true
    plantillaEnEdicion = null
    mensaje("info", "Plantilla guardada.")
    cargarPlantillas()
})

document.addEventListener("empresa-lista", cargarPlantillas)
