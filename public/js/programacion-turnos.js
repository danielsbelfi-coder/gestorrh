// Paquete BO: programación de turnos de la empresa (día 1 del ciclo de cada trabajador).
requiereLogin()

const hoyProgramacion = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
const marcadosProgramacion = new Set()

function actualizarBotonVarios() {
    document.getElementById("btnVarios").textContent = `Registrar a los marcados (${marcadosProgramacion.size})`
}

async function cargarProgramacionEmpresa() {
    if (!empresaActual()) return
    const fecha = document.getElementById("fechaVer").value || hoyProgramacion
    const resultado = await llamarApi(`/api/programacion-turnos?empresa_id=${empresaActual()}&fecha=${fecha}`)
    const contenedor = document.getElementById("tablaProgramacion")
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo cargar la programación")
        contenedor.innerHTML = ""
        return
    }
    const filas = resultado.datos.filas
    // Paquete BQ: jornadas pactadas que aparecen en la lista (para pasar a los marcados a una de ellas).
    const selector = document.getElementById("variosJornada")
    const elegida = selector.value
    selector.innerHTML = '<option value="">Siguen su jornada actual (solo cambia el día 1)</option>'
        + (resultado.datos.jornadas ?? []).map((j) => `<option value="${j.id}">Pasan a: ${escaparHtml(j.nombre)}</option>`).join("")
    selector.value = elegida
    marcadosProgramacion.forEach((id) => { if (!filas.some((f) => f.trabajador_id === id)) marcadosProgramacion.delete(id) })
    actualizarBotonVarios()
    if (filas.length === 0) {
        contenedor.innerHTML = '<p class="texto-suave">No hay trabajadores vigentes con jornada por turnos en esa fecha.</p>'
        return
    }
    contenedor.innerHTML = `<table>
        <thead><tr><th><input type="checkbox" id="marcarTodos" aria-label="Marcar todos"></th><th>Trabajador</th><th>Jornada</th><th>Día 1 del ciclo</th><th>Rige desde</th><th>Día al ${escaparHtml(fechaCorta(resultado.datos.fecha))}</th></tr></thead>
        <tbody>${filas.map((f) => `<tr>
            <td><input type="checkbox" data-trabajador="${f.trabajador_id}" ${marcadosProgramacion.has(f.trabajador_id) ? "checked" : ""} aria-label="Marcar ${escaparHtml(f.nombre)}"></td>
            <td><a href="trabajador.html?id=${f.trabajador_id}">${escaparHtml(f.nombre)}</a><br><span class="texto-suave">${escaparHtml(f.rut)}</span></td>
            <td>${escaparHtml(f.jornada)}<br><span class="texto-suave">${f.por_ciclo ? `ciclo de ${f.ciclo_dias} días` : "semanal"}${f.jornadas_disponibles.length > 1 ? ` · ${f.jornadas_disponibles.length} pactadas` : ""}</span></td>
            <td>${!f.por_ciclo ? '<span class="texto-suave">—</span>' : f.inicio_ciclo ? escaparHtml(fechaCorta(f.inicio_ciclo)) : f.de_la_jornada ? '<span class="texto-suave">la de la jornada</span>' : '<span class="insignia peligro">sin programación</span>'}</td>
            <td>${f.vigente_desde ? escaparHtml(fechaCorta(f.vigente_desde)) : ""}</td>
            <td>${f.dia ? `día ${f.dia} · <span class="insignia ${f.trabaja ? "exito" : "info"}">${f.trabaja ? "trabaja" : "descanso"}</span>` : ""}</td>
        </tr>`).join("")}</tbody></table>`
}

document.getElementById("tablaProgramacion").addEventListener("change", (evento) => {
    if (evento.target.id === "marcarTodos") {
        document.querySelectorAll("#tablaProgramacion input[data-trabajador]").forEach((caja) => {
            caja.checked = evento.target.checked
            const id = Number(caja.dataset.trabajador)
            evento.target.checked ? marcadosProgramacion.add(id) : marcadosProgramacion.delete(id)
        })
    } else if (evento.target.dataset.trabajador) {
        const id = Number(evento.target.dataset.trabajador)
        evento.target.checked ? marcadosProgramacion.add(id) : marcadosProgramacion.delete(id)
    }
    actualizarBotonVarios()
})

document.getElementById("fechaVer").addEventListener("change", cargarProgramacionEmpresa)

document.getElementById("formVarios").addEventListener("submit", async (evento) => {
    evento.preventDefault()
    limpiarMensajes()
    if (marcadosProgramacion.size === 0) {
        mensaje("error", "Marca al menos un trabajador.")
        return
    }
    const resultado = await llamarApi("/api/programacion-turnos/varios", {
        method: "POST",
        body: JSON.stringify({
            empresa_id: empresaActual(),
            trabajador_ids: [...marcadosProgramacion],
            vigente_desde: document.getElementById("variosDesde").value,
            jornada_id: document.getElementById("variosJornada").value || null,
            inicio_ciclo: document.getElementById("variosInicio").value || null,
            observacion: document.getElementById("variosObservacion").value
        })
    })
    if (resultado.status !== 201) {
        mensaje("error", resultado.datos?.error ?? "No se pudo registrar la programación")
        return
    }
    mensaje("info", `Programación registrada para ${resultado.datos.registrados} trabajador(es).${resultado.datos.advertencia ? ` Ojo: ${resultado.datos.advertencia}.` : ""}`)
    marcadosProgramacion.clear()
    cargarProgramacionEmpresa()
})

document.getElementById("variosDesde").value = hoyProgramacion
document.getElementById("fechaVer").value = hoyProgramacion
document.addEventListener("empresa-lista", cargarProgramacionEmpresa)
