// Paquete CG: días de trabajo y descanso de los choferes del art. 25 (grilla del mes, patrón y planilla).
requiereLogin()

let datos = null
const pendientes = new Map() // "trabajadorId|fecha" → true | false | null

function mesElegido() {
    const [anio, mes] = document.getElementById("mes").value.split("-").map(Number)
    return { anio, mes }
}

const clave = (id, fecha) => `${id}|${fecha}`
const valorDe = (t, d) => (pendientes.has(clave(t.trabajador_id, d.fecha)) ? pendientes.get(clave(t.trabajador_id, d.fecha)) : d.trabaja)
const letra = (v) => (v === true ? "T" : v === false ? "D" : "")
const siguiente = (v) => (v === null ? true : v === true ? false : null)

async function cargar() {
    limpiarMensajes()
    if (exigirEmpresaActual() === null) return
    const { anio, mes } = mesElegido()
    const resultado = await llamarApi(`/api/programacion-dias?empresa_id=${empresaActual()}&anio=${anio}&mes=${mes}`)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo cargar la programación")
        return
    }
    datos = resultado.datos
    pendientes.clear()
    const mm = String(mes).padStart(2, "0")
    document.getElementById("patronDesde").value = `${anio}-${mm}-01`
    document.getElementById("patronHasta").value = datos.dias[datos.dias.length - 1].fecha
    dibujar()
}

function dibujar() {
    const contenedor = document.getElementById("grillaDias")
    const choferes = datos.trabajadores
    document.getElementById("resumenProgramacion").textContent = choferes.length === 0
        ? "No hay choferes con jornada del art. 25 en este mes."
        : `${choferes.length} chofer${choferes.length === 1 ? "" : "es"} con jornada del art. 25. ${choferes.reduce((s, t) => s + t.dias.filter((d) => d.aviso).length, 0)} día(s) con aviso.`
    if (choferes.length === 0) {
        contenedor.innerHTML = ""
        actualizarBotones()
        return
    }
    contenedor.innerHTML = `<table class="grilla-dias">
        <thead><tr><th><input type="checkbox" id="marcarTodos" title="Marcar a todos"></th><th class="grilla-nombre">Chofer</th>
            ${datos.dias.map((d) => `<th class="${d.diaSemana >= 6 ? "fin-semana" : ""}">${d.dia}<br><span class="texto-suave">${d.corto}</span></th>`).join("")}
            <th>T</th><th>D</th><th></th></tr></thead>
        <tbody>${choferes.map((t) => {
            const valores = t.dias.map((d) => (d.aplica ? valorDe(t, d) : undefined))
            return `<tr>
                <td><input type="checkbox" class="marcar-chofer" value="${t.trabajador_id}"></td>
                <td class="grilla-nombre">${escaparHtml(t.nombre)}<div class="texto-suave">${escaparHtml(t.rut)}</div></td>
                ${t.dias.map((d, i) => {
                    if (!d.aplica) return `<td class="dia-no-aplica" title="Sin jornada del art. 25 o fuera del contrato">—</td>`
                    const v = valores[i]
                    const cambiado = pendientes.has(clave(t.trabajador_id, d.fecha))
                    const clases = ["dia-celda", v === true ? "dia-trabaja" : v === false ? "dia-descansa" : "dia-vacio", cambiado ? "dia-cambiado" : "", d.aviso && !cambiado ? "dia-aviso" : ""].filter(Boolean).join(" ")
                    const titulo = [d.turnos ? `${d.turnos} turno(s) registrado(s)` : "", d.aviso && !cambiado ? d.aviso : ""].filter(Boolean).join(" · ")
                    return `<td><button type="button" class="${clases}" data-id="${t.trabajador_id}" data-fecha="${d.fecha}" title="${escaparHtml(titulo)}">${letra(v) || "&nbsp;"}</button></td>`
                }).join("")}
                <td class="numero">${valores.filter((v) => v === true).length}</td>
                <td class="numero">${valores.filter((v) => v === false).length}</td>
                <td><button type="button" class="chico secundario" data-pdf="${t.trabajador_id}">PDF</button></td>
            </tr>`
        }).join("")}</tbody></table>`
    actualizarBotones()
}

function actualizarBotones() {
    const n = pendientes.size
    document.getElementById("btnGuardar").disabled = n === 0
    document.getElementById("btnDescartar").disabled = n === 0
    document.getElementById("btnGuardar").textContent = n ? `Guardar cambios (${n})` : "Guardar cambios"
    const elegidos = [...document.querySelectorAll(".marcar-chofer:checked")].length
    document.getElementById("patronElegidos").textContent = elegidos ? `${elegidos} chofer(es) marcado(s).` : "Marca a los choferes en la grilla (casilla junto al nombre)."
}

document.getElementById("grillaDias").addEventListener("click", async (evento) => {
    const celda = evento.target.closest(".dia-celda")
    if (celda) {
        const t = datos.trabajadores.find((x) => x.trabajador_id === Number(celda.dataset.id))
        const d = t.dias.find((x) => x.fecha === celda.dataset.fecha)
        const nuevo = siguiente(valorDe(t, d))
        const k = clave(t.trabajador_id, d.fecha)
        if (nuevo === d.trabaja) pendientes.delete(k)
        else pendientes.set(k, nuevo)
        dibujar()
        return
    }
    const pdf = evento.target.closest("[data-pdf]")
    if (pdf) {
        const { anio, mes } = mesElegido()
        await descargarArchivo(`/api/programacion-dias/pdf?trabajador_id=${pdf.dataset.pdf}&anio=${anio}&mes=${mes}`)
    }
})

document.getElementById("grillaDias").addEventListener("change", (evento) => {
    if (evento.target.id === "marcarTodos") {
        document.querySelectorAll(".marcar-chofer").forEach((c) => { c.checked = evento.target.checked })
    }
    actualizarBotones()
})

document.getElementById("btnGuardar").addEventListener("click", async () => {
    limpiarMensajes()
    const cambios = [...pendientes.entries()].map(([k, trabaja]) => {
        const [id, fecha] = k.split("|")
        return { trabajador_id: Number(id), fecha, trabaja }
    })
    const resultado = await llamarApi("/api/programacion-dias", { method: "PUT", body: JSON.stringify({ empresa_id: empresaActual(), cambios }) })
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se guardaron los cambios")
        return
    }
    await cargar()
    mensaje("info", `Programación guardada: ${resultado.datos.guardados} día(s) programado(s)${resultado.datos.sin_programar ? `, ${resultado.datos.sin_programar} sin programar` : ""}.`)
})

document.getElementById("btnDescartar").addEventListener("click", () => {
    pendientes.clear()
    dibujar()
})

document.getElementById("btnExcel").addEventListener("click", async () => {
    if (exigirEmpresaActual() === null) return
    const { anio, mes } = mesElegido()
    await descargarArchivo(`/api/programacion-dias/excel?empresa_id=${empresaActual()}&anio=${anio}&mes=${mes}`)
})

document.getElementById("formPatron").addEventListener("submit", async (evento) => {
    evento.preventDefault()
    limpiarMensajes()
    const ids = [...document.querySelectorAll(".marcar-chofer:checked")].map((c) => Number(c.value))
    if (ids.length === 0) {
        mensaje("error", "Marca al menos un chofer en la grilla.")
        return
    }
    if (pendientes.size > 0 && !confirm("Hay cambios sin guardar en la grilla: se descartarán. ¿Seguir?")) return
    const cuerpo = {
        empresa_id: empresaActual(),
        trabajador_ids: ids,
        desde: document.getElementById("patronDesde").value,
        hasta: document.getElementById("patronHasta").value,
        trabaja: Number(document.getElementById("patronTrabaja").value),
        descansa: Number(document.getElementById("patronDescansa").value),
        empieza: document.getElementById("patronEmpieza").value
    }
    const resultado = await llamarApi("/api/programacion-dias/patron", { method: "POST", body: JSON.stringify(cuerpo) })
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se aplicó el patrón")
        return
    }
    await cargar()
    const r = resultado.datos
    mensaje("info", `Patrón ${cuerpo.trabaja}x${cuerpo.descansa} aplicado a ${r.choferes} chofer(es): ${r.guardados} día(s) programado(s)${r.omitidos ? `; ${r.omitidos} día(s) sin jornada del art. 25 quedaron igual` : ""}.`)
})

// ---------- Planilla (CSV) ----------
let filasPlanilla = []

document.getElementById("btnPlantilla").addEventListener("click", () => {
    if (!datos || datos.trabajadores.length === 0) {
        mensaje("error", "Primero elige un mes con choferes del art. 25.")
        return
    }
    const { anio, mes } = mesElegido()
    descargarCsv(`programacion-choferes-${anio}-${String(mes).padStart(2, "0")}.csv`, [
        ["rut", (t) => t.rut.split("-")[0]],
        ["dv", (t) => t.rut.split("-")[1]],
        ["nombre", (t) => t.nombre],
        ...datos.dias.map((d, i) => [`d${String(d.dia).padStart(2, "0")}`, (t) => (t.dias[i].aplica ? letra(t.dias[i].trabaja) : "—")])
    ], datos.trabajadores)
})

document.getElementById("archivoPlanilla").addEventListener("change", function () {
    document.getElementById("nombreArchivo").textContent = this.files[0]?.name ?? "Ningún archivo elegido"
    document.getElementById("btnRevisar").disabled = !this.files[0]
    document.getElementById("revisionPlanilla").hidden = true
})

async function enviarPlanilla(confirmar) {
    const { anio, mes } = mesElegido()
    return await llamarApi("/api/programacion-dias/planilla", { method: "POST", body: JSON.stringify({ empresa_id: empresaActual(), anio, mes, filas: filasPlanilla, confirmar }) })
}

function mostrarRevision(r) {
    const boton = document.getElementById("btnConfirmar")
    document.getElementById("revisionPlanilla").hidden = false
    if (r.errores.length > 0) {
        boton.hidden = true
        document.getElementById("resumenPlanilla").innerHTML = `<span class="insignia peligro">${r.errores.length} fila(s) con errores</span> de ${r.total}. Corrige la planilla y vuelve a subirla; no se cargó nada.`
        document.getElementById("tablaPlanilla").innerHTML = `<table><thead><tr><th>Fila</th><th>RUT</th><th>Errores</th></tr></thead><tbody>${r.errores.map((e) => `<tr><td>${e.fila}</td><td>${escaparHtml(e.rut)}</td><td>${escaparHtml(e.motivos.join("; "))}</td></tr>`).join("")}</tbody></table>`
        return
    }
    boton.hidden = r.cambios.length === 0
    boton.textContent = `Guardar programación de ${r.cambios.length} chofer(es)`
    document.getElementById("resumenPlanilla").innerHTML = r.cambios.length === 0
        ? `Sin cambios: la planilla trae lo mismo que ya está programado.`
        : `<span class="insignia exito">Todo correcto</span> ${r.cambios.length} chofer(es) con cambios${r.sin_cambio ? ` y ${r.sin_cambio} sin cambio` : ""}. Revisa y presiona «Guardar programación».`
    document.getElementById("tablaPlanilla").innerHTML = r.cambios.length === 0 ? "" : `<table><thead><tr><th>Fila</th><th>RUT</th><th>Chofer</th><th>Días que cambian</th></tr></thead><tbody>${r.cambios.map((c) => `<tr><td>${c.fila}</td><td>${escaparHtml(c.rut)}</td><td>${escaparHtml(c.nombre)}</td><td class="numero">${c.dias}</td></tr>`).join("")}</tbody></table>`
}

document.getElementById("btnRevisar").addEventListener("click", async () => {
    limpiarMensajes()
    const archivo = document.getElementById("archivoPlanilla").files[0]
    if (!archivo) return
    const matriz = leerCsv(await leerArchivo(archivo))
    if (matriz.length < 2) {
        mensaje("error", "La planilla no tiene filas con datos.")
        return
    }
    const encabezado = matriz[0].map((t) => normalizar(t).trim().replace(/\s+/g, "_"))
    const faltan = ["rut", "dv"].filter((c) => !encabezado.includes(c))
    if (faltan.length || !encabezado.some((c) => /^d\d\d$/.test(c))) {
        mensaje("error", "A la planilla le faltan columnas (rut, dv y los días d01, d02…). Usa la planilla descargada sin cambiar los títulos.")
        return
    }
    filasPlanilla = matriz.slice(1).map((valores) => Object.fromEntries(encabezado.map((c, i) => [c, (valores[i] ?? "").trim()]))).filter((f) => f.rut !== "")
    const resultado = await enviarPlanilla(false)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo revisar la planilla")
        return
    }
    mostrarRevision(resultado.datos)
})

document.getElementById("btnConfirmar").addEventListener("click", async () => {
    limpiarMensajes()
    const resultado = await enviarPlanilla(true)
    if (resultado.status !== 200 || !resultado.datos.confirmado) {
        mensaje("error", resultado.datos?.error ?? "No se guardó la programación: revisa la planilla")
        if (resultado.status === 200) mostrarRevision(resultado.datos)
        return
    }
    document.getElementById("revisionPlanilla").hidden = true
    document.getElementById("archivoPlanilla").value = ""
    document.getElementById("nombreArchivo").textContent = "Ningún archivo elegido"
    document.getElementById("btnRevisar").disabled = true
    await cargar()
    mensaje("info", `Programación cargada: ${resultado.datos.guardados} día(s) programado(s)${resultado.datos.sin_programar ? `, ${resultado.datos.sin_programar} sin programar` : ""}.`)
})

document.getElementById("mes").addEventListener("change", () => {
    if (pendientes.size > 0 && !confirm("Hay cambios sin guardar: se descartarán. ¿Cambiar de mes?")) return
    cargar()
})
document.getElementById("mes").value = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date()).slice(0, 7)
document.addEventListener("empresa-lista", cargar)
