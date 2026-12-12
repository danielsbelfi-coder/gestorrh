// Paquete BY: cartas de amonestación.
requiereLogin()

const hoyCarta = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
let trabajadoresCarta = []
let plantillasCarta = { propias: [], sistema: null, campos: [] }
let cartas = []
let cartaEnEdicion = null
let cartaEntrega = null
let plantillaCartaEnEdicion = null
let ultimaCajaCarta = null

const ESTADOS_CARTA = { borrador: ["advertencia", "Borrador"], emitida: ["exito", "Emitida"], anulada: ["peligro", "Anulada"] }
const ENTREGAS_CARTA = { firmada: "Firmada", se_nego: "Se negó a firmar", correo: "Por correo" }

async function cargarTodo() {
    if (!empresaActual()) return
    const listas = await trabajadoresDeLaEmpresa()
    trabajadoresCarta = (listas?.trabajadores ?? []).filter((t) => t.estado !== "postulante").sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
    const pedido = new URLSearchParams(location.search).get("trabajador")
    document.getElementById("trabajador").innerHTML = '<option value="">Elige un trabajador…</option>' + trabajadoresCarta.map((t) => `<option value="${t.id}">${escaparHtml(`${t.nombre} · ${t.rut}${t.fecha_termino ? " (terminado)" : ""}`)}</option>`).join("")
    if (pedido) {
        document.getElementById("trabajador").value = pedido
        document.getElementById("soloTrabajador").checked = true
    }
    await cargarPlantillasCarta()
    await cargarCartas()
}

async function cargarPlantillasCarta() {
    const resultado = await llamarApi(`/api/cartas-amonestacion/plantillas?empresa_id=${empresaActual()}`)
    if (resultado.status !== 200) return
    plantillasCarta = resultado.datos
    const activas = plantillasCarta.propias.filter((p) => p.activa)
    document.getElementById("plantilla").innerHTML = activas.map((p) => `<option value="${p.id}">${escaparHtml(p.nombre)}</option>`).join("")
        + `<option value="">${escaparHtml(plantillasCarta.sistema.nombre)}</option>`
    document.getElementById("copiaInspeccion").checked = activas.length ? activas[0].copia_inspeccion : plantillasCarta.sistema.copia_inspeccion
    document.getElementById("tablaPlantillas").innerHTML = plantillasCarta.propias.length === 0 ? '<p class="texto-suave">Sin cartas tipo propias.</p>' : `<table>
        <thead><tr><th>Nombre</th><th>Asunto</th><th>Copia IT</th><th>Estado</th><th></th></tr></thead>
        <tbody>${plantillasCarta.propias.map((p) => `<tr><td>${escaparHtml(p.nombre)}</td><td>${escaparHtml(p.asunto)}</td><td>${p.copia_inspeccion ? "Sí" : "No"}</td>
            <td>${p.activa ? '<span class="insignia exito">Activa</span>' : '<span class="insignia">Inactiva</span>'}</td>
            <td><button type="button" class="chico secundario" data-editar-plantilla="${p.id}">Editar</button> <button type="button" class="chico peligro" data-eliminar-plantilla="${p.id}">Eliminar</button></td></tr>`).join("")}</tbody></table>`
    document.getElementById("camposPlantilla").innerHTML = `<details><summary>Campos automáticos</summary><div class="campos-anexo">${plantillasCarta.campos.map((c) => `<button type="button" class="chico secundario" data-insertar="{${escaparHtml(c.clave)}}" title="${escaparHtml(c.descripcion)}">{${escaparHtml(c.clave)}}</button>`).join(" ")}</div></details>`
}

async function cargarCartas() {
    const trabajador = document.getElementById("trabajador").value
    const filtro = document.getElementById("soloTrabajador").checked && trabajador ? `trabajador_id=${trabajador}` : `empresa_id=${empresaActual()}`
    const resultado = await llamarApi(`/api/cartas-amonestacion?${filtro}`)
    cartas = resultado.status === 200 ? resultado.datos : []
    document.getElementById("tablaCartas").innerHTML = cartas.length === 0 ? '<p class="texto-suave">Sin cartas.</p>' : `<table>
        <thead><tr><th>Fecha</th><th>Trabajador</th><th>Asunto</th><th>Estado</th><th>Entrega</th><th></th></tr></thead>
        <tbody>${cartas.map((c) => {
            const [clase, texto] = ESTADOS_CARTA[c.estado] ?? ["info", c.estado]
            return `<tr><td>${escaparHtml(fechaCorta(c.fecha))}</td><td>${escaparHtml(c.trabajador)}<br><span class="texto-suave">${escaparHtml(c.rut)}</span></td>
                <td>${escaparHtml(c.asunto)}${c.fecha_hechos ? `<br><span class="texto-suave">Hechos del ${escaparHtml(fechaCorta(c.fecha_hechos))}</span>` : ""}${c.estado === "anulada" ? `<br><span class="texto-suave">Anulada: ${escaparHtml(c.motivo_anulacion ?? "")}</span>` : ""}</td>
                <td><span class="insignia ${clase}">${texto}</span></td>
                <td>${c.entrega ? `${escaparHtml(ENTREGAS_CARTA[c.entrega] ?? c.entrega)} ${escaparHtml(fechaCorta(c.fecha_entrega))}` : "—"}</td>
                <td>${c.estado === "borrador" ? `<button type="button" class="chico secundario" data-editar="${c.id}">Editar</button> ${jefaturaEnEmpresaActual() ? `<button type="button" class="chico" data-emitir="${c.id}">Emitir</button> ` : ""}<button type="button" class="chico peligro" data-eliminar="${c.id}">Eliminar</button> ` : ""}${c.estado === "emitida" ? `<button type="button" class="chico secundario" data-entrega="${c.id}">${c.entrega ? "Cambiar entrega" : "Registrar entrega"}</button> ${jefaturaEnEmpresaActual() ? `<button type="button" class="chico peligro" data-anular="${c.id}">Anular</button> ` : ""}` : ""}<button type="button" class="chico secundario" data-pdf="${c.id}">PDF</button> <button type="button" class="chico secundario" data-word="${c.id}">Word</button></td></tr>`
        }).join("")}</tbody></table>`
}

function datosFormulario() {
    return {
        trabajador_id: document.getElementById("trabajador").value,
        plantilla_id: document.getElementById("plantilla").value || null,
        fecha: document.getElementById("fecha").value,
        fecha_hechos: document.getElementById("fechaHechos").value || null,
        hechos: document.getElementById("hechos").value,
        copia_inspeccion: document.getElementById("copiaInspeccion").checked
    }
}

function avisoFaltanCarta(faltan) {
    document.getElementById("avisoFaltan").innerHTML = faltan?.length ? `<p class="aviso">Faltan datos para: ${faltan.map((f) => `{${escaparHtml(f)}}`).join(", ")}. Quedaron como «________»: complétalos antes de emitir.</p>` : ""
}

document.getElementById("btnArmar").addEventListener("click", async () => {
    limpiarMensajes()
    if (!document.getElementById("trabajador").value) {
        mensaje("error", "Elige al trabajador.")
        return
    }
    const resultado = await llamarApi("/api/cartas-amonestacion/vista-previa", { method: "POST", body: JSON.stringify(datosFormulario()) })
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo armar la carta")
        return
    }
    document.getElementById("asunto").value = resultado.datos.asunto
    document.getElementById("cuerpo").value = resultado.datos.cuerpo
    avisoFaltanCarta(resultado.datos.faltan)
})

document.getElementById("plantilla").addEventListener("change", () => {
    const elegida = plantillasCarta.propias.find((p) => String(p.id) === document.getElementById("plantilla").value)
    document.getElementById("copiaInspeccion").checked = elegida ? elegida.copia_inspeccion : plantillasCarta.sistema.copia_inspeccion
})

function salirDeEdicionCarta() {
    cartaEnEdicion = null
    document.getElementById("tituloCarta").textContent = "Nueva carta"
    document.getElementById("btnGuardar").textContent = "Guardar borrador"
    document.getElementById("btnCancelar").hidden = true
    document.getElementById("trabajador").disabled = false
    for (const id of ["hechos", "asunto", "cuerpo", "fechaHechos"]) document.getElementById(id).value = ""
    document.getElementById("fecha").value = hoyCarta
    avisoFaltanCarta([])
}

document.getElementById("btnCancelar").addEventListener("click", salirDeEdicionCarta)

document.getElementById("formCarta").addEventListener("submit", async (evento) => {
    evento.preventDefault()
    limpiarMensajes()
    const cuerpo = { ...datosFormulario(), asunto: document.getElementById("asunto").value, cuerpo: document.getElementById("cuerpo").value }
    const resultado = cartaEnEdicion
        ? await llamarApi(`/api/cartas-amonestacion/${cartaEnEdicion.id}`, { method: "PUT", body: JSON.stringify(cuerpo) })
        : await llamarApi("/api/cartas-amonestacion", { method: "POST", body: JSON.stringify(cuerpo) })
    if (![200, 201].includes(resultado.status)) {
        mensaje("error", resultado.datos?.error ?? "No se pudo guardar la carta")
        return
    }
    const faltan = resultado.datos.faltan ?? []
    salirDeEdicionCarta()
    await cargarCartas()
    mensaje("info", faltan.length ? `Borrador guardado, pero faltan datos (${faltan.join(", ")}): edítalo antes de emitir.` : jefaturaEnEmpresaActual() ? "Borrador guardado. Revísalo en PDF y emítelo cuando esté listo." : "Borrador guardado. Lo emite ADMIN o JEFE_RRHH.")
})

document.getElementById("tablaCartas").addEventListener("click", async (evento) => {
    const boton = evento.target.closest("button")
    if (!boton) return
    const d = boton.dataset
    limpiarMensajes()
    if (d.editar) {
        const c = cartas.find((x) => x.id === Number(d.editar))
        cartaEnEdicion = c
        document.getElementById("tituloCarta").textContent = `Editar carta del ${fechaCorta(c.fecha)} (borrador)`
        document.getElementById("btnGuardar").textContent = "Guardar cambios"
        document.getElementById("btnCancelar").hidden = false
        document.getElementById("trabajador").value = String(c.trabajador_id)
        document.getElementById("trabajador").disabled = true
        document.getElementById("fecha").value = c.fecha
        document.getElementById("fechaHechos").value = c.fecha_hechos ?? ""
        document.getElementById("hechos").value = c.hechos ?? ""
        document.getElementById("copiaInspeccion").checked = c.copia_inspeccion
        document.getElementById("asunto").value = c.asunto
        document.getElementById("cuerpo").value = c.cuerpo
        document.getElementById("formCarta").scrollIntoView({ behavior: "smooth" })
        return
    }
    if (d.pdf || d.word) {
        const r = await descargarArchivo(d.pdf ? `/api/cartas-amonestacion/${d.pdf}/documento` : `/api/cartas-amonestacion/${d.word}/word`)
        if (r.status !== 200) mensaje("error", r.datos?.error ?? "No se pudo generar el documento")
        return
    }
    if (d.entrega) {
        cartaEntrega = cartas.find((x) => x.id === Number(d.entrega))
        document.getElementById("panelEntrega").hidden = false
        document.getElementById("fechaEntrega").value = cartaEntrega.fecha_entrega ?? hoyCarta
        document.getElementById("tipoEntrega").value = cartaEntrega.entrega ?? "firmada"
        document.getElementById("testigo").value = cartaEntrega.testigo ?? ""
        document.getElementById("campoTestigo").hidden = document.getElementById("tipoEntrega").value !== "se_nego"
        document.getElementById("panelEntrega").scrollIntoView({ behavior: "smooth" })
        return
    }
    let resultado = null
    if (d.emitir) {
        if (!confirm("¿Emitir la carta? Ya no se podrá editar; si hay un error, se anula y se hace otra.")) return
        resultado = await llamarApi(`/api/cartas-amonestacion/${d.emitir}/emitir`, { method: "PATCH" })
    } else if (d.eliminar) {
        if (!confirm("¿Eliminar este borrador?")) return
        resultado = await llamarApi(`/api/cartas-amonestacion/${d.eliminar}/anular`, { method: "PATCH", body: JSON.stringify({}) })
    } else if (d.anular) {
        const motivo = prompt("Motivo de la anulación (la carta queda guardada como anulada):")
        if (!motivo) return
        resultado = await llamarApi(`/api/cartas-amonestacion/${d.anular}/anular`, { method: "PATCH", body: JSON.stringify({ motivo: motivo.trim() }) })
    } else return
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo completar la acción")
        return
    }
    mensaje("info", d.emitir ? "Carta emitida. Descarga el PDF para entregarla y registra luego la entrega." : d.eliminar ? "Borrador eliminado." : "Carta anulada.")
    await cargarCartas()
})

document.getElementById("tipoEntrega").addEventListener("change", () => {
    document.getElementById("campoTestigo").hidden = document.getElementById("tipoEntrega").value !== "se_nego"
})
document.getElementById("cancelarEntrega").addEventListener("click", () => { document.getElementById("panelEntrega").hidden = true })
document.getElementById("formEntrega").addEventListener("submit", async (evento) => {
    evento.preventDefault()
    limpiarMensajes()
    const resultado = await llamarApi(`/api/cartas-amonestacion/${cartaEntrega.id}/entrega`, {
        method: "PATCH",
        body: JSON.stringify({ entrega: document.getElementById("tipoEntrega").value, fecha_entrega: document.getElementById("fechaEntrega").value, testigo: document.getElementById("testigo").value })
    })
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo registrar la entrega")
        return
    }
    document.getElementById("panelEntrega").hidden = true
    mensaje("info", "Entrega registrada.")
    await cargarCartas()
})

// ---------- Cartas tipo ----------
document.addEventListener("focusin", (evento) => {
    if (evento.target.id === "cuerpoPlantilla" || evento.target.id === "asuntoPlantilla") ultimaCajaCarta = evento.target
})
document.getElementById("camposPlantilla").addEventListener("click", (evento) => {
    const boton = evento.target.closest("button[data-insertar]")
    if (!boton) return
    const caja = ultimaCajaCarta ?? document.getElementById("cuerpoPlantilla")
    const inicio = caja.selectionStart ?? caja.value.length
    caja.value = caja.value.slice(0, inicio) + boton.dataset.insertar + caja.value.slice(caja.selectionEnd ?? inicio)
    caja.focus()
})

function salirDeEdicionPlantilla() {
    plantillaCartaEnEdicion = null
    document.getElementById("btnPlantilla").textContent = "Crear carta tipo"
    document.getElementById("cancelarPlantilla").hidden = true
    document.getElementById("nombrePlantilla").value = ""
    document.getElementById("asuntoPlantilla").value = "Amonestación escrita"
    document.getElementById("cuerpoPlantilla").value = ""
    document.getElementById("copiaPlantilla").checked = true
    document.getElementById("activaPlantilla").checked = true
}
document.getElementById("cancelarPlantilla").addEventListener("click", salirDeEdicionPlantilla)
document.getElementById("btnCopiarSistema").addEventListener("click", () => {
    document.getElementById("asuntoPlantilla").value = plantillasCarta.sistema.asunto
    document.getElementById("cuerpoPlantilla").value = plantillasCarta.sistema.cuerpo
    if (!document.getElementById("nombrePlantilla").value) document.getElementById("nombrePlantilla").value = "Amonestación escrita"
})

document.getElementById("tablaPlantillas").addEventListener("click", async (evento) => {
    const boton = evento.target.closest("button")
    if (!boton) return
    limpiarMensajes()
    if (boton.dataset.editarPlantilla) {
        const p = plantillasCarta.propias.find((x) => x.id === Number(boton.dataset.editarPlantilla))
        plantillaCartaEnEdicion = p
        document.getElementById("nombrePlantilla").value = p.nombre
        document.getElementById("asuntoPlantilla").value = p.asunto
        document.getElementById("cuerpoPlantilla").value = p.cuerpo
        document.getElementById("copiaPlantilla").checked = p.copia_inspeccion
        document.getElementById("activaPlantilla").checked = p.activa
        document.getElementById("btnPlantilla").textContent = "Guardar cambios"
        document.getElementById("cancelarPlantilla").hidden = false
    } else if (boton.dataset.eliminarPlantilla) {
        if (!confirm("¿Eliminar esta carta tipo? Las cartas ya hechas no cambian.")) return
        const r = await llamarApi(`/api/cartas-amonestacion/plantillas/${boton.dataset.eliminarPlantilla}`, { method: "DELETE" })
        if (r.status !== 200) {
            mensaje("error", r.datos?.error ?? "No se pudo eliminar")
            return
        }
        await cargarPlantillasCarta()
    }
})

document.getElementById("formPlantilla").addEventListener("submit", async (evento) => {
    evento.preventDefault()
    limpiarMensajes()
    const cuerpo = {
        empresa_id: empresaActual(),
        nombre: document.getElementById("nombrePlantilla").value,
        asunto: document.getElementById("asuntoPlantilla").value,
        cuerpo: document.getElementById("cuerpoPlantilla").value,
        copia_inspeccion: document.getElementById("copiaPlantilla").checked,
        activa: document.getElementById("activaPlantilla").checked
    }
    const r = plantillaCartaEnEdicion
        ? await llamarApi(`/api/cartas-amonestacion/plantillas/${plantillaCartaEnEdicion.id}`, { method: "PUT", body: JSON.stringify(cuerpo) })
        : await llamarApi("/api/cartas-amonestacion/plantillas", { method: "POST", body: JSON.stringify(cuerpo) })
    if (![200, 201].includes(r.status)) {
        mensaje("error", r.datos?.error ?? "No se pudo guardar la carta tipo")
        return
    }
    salirDeEdicionPlantilla()
    mensaje("info", "Carta tipo guardada.")
    await cargarPlantillasCarta()
})

document.getElementById("trabajador").addEventListener("change", () => { if (document.getElementById("soloTrabajador").checked) cargarCartas() })
document.getElementById("soloTrabajador").addEventListener("change", cargarCartas)
document.getElementById("fecha").value = hoyCarta
document.addEventListener("empresa-lista", cargarTodo)
