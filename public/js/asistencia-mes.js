// Paquete CI: «Asistencia del mes» — grilla de trabajadores × días. Registra con las rutas de siempre
// (/api/asistencias, /api/asistencias/rango, /api/programacion-dias): no cambia ningún cálculo.
requiereLogin()

let datos = null
let seleccion = null // { trabajadorId, desde: índice, hasta: índice }
let arrastrando = false

function mesElegido() {
    const [anio, mes] = document.getElementById("mes").value.split("-").map(Number)
    return { anio, mes }
}

const fechaDiaMes = (fecha) => fecha.split("-").reverse().slice(0, 2).join("-")
const filaDe = (id) => datos?.trabajadores.find((t) => t.trabajador_id === Number(id))

async function cargar() {
    if (exigirEmpresaActual() === null) return
    const { anio, mes } = mesElegido()
    const resultado = await llamarApi(`/api/asistencia-mes?empresa_id=${empresaActual()}&anio=${anio}&mes=${mes}`)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo cargar la asistencia del mes")
        return
    }
    datos = resultado.datos
    llenarFiltros()
    cerrarSeleccion()
    dibujar()
}

function llenarFiltros() {
    const centro = document.getElementById("filtroCentro")
    const jornada = document.getElementById("filtroJornada")
    const elegidoCentro = centro.value
    const elegidaJornada = jornada.value
    const centros = [...new Map(datos.trabajadores.filter((t) => t.centro).map((t) => [String(t.centro.id), t.centro.nombre])).entries()]
    const jornadas = [...new Set(datos.trabajadores.map((t) => t.jornada).filter(Boolean))].sort()
    centro.innerHTML = `<option value="">Centro de costo: todos</option>${centros.map(([id, nombre]) => `<option value="${id}">${escaparHtml(nombre)}</option>`).join("")}<option value="sin">Sin centro</option>`
    jornada.innerHTML = `<option value="">Jornada: todas</option>${jornadas.map((j) => `<option>${escaparHtml(j)}</option>`).join("")}`
    centro.value = elegidoCentro
    jornada.value = elegidaJornada
}

function visibles() {
    const texto = normalizar(document.getElementById("buscar").value.trim())
    const centro = document.getElementById("filtroCentro").value
    const jornada = document.getElementById("filtroJornada").value
    const solo = document.getElementById("soloExcepciones").checked
    return datos.trabajadores.filter((t) =>
        (!texto || normalizar(`${t.nombre} ${t.rut}`).includes(texto))
        && (!centro || (centro === "sin" ? !t.centro : String(t.centro?.id) === centro))
        && (!jornada || t.jornada === jornada)
        && (!solo || t.dias.some((d) => d.letra || d.avisos)))
}

function claseCelda(d) {
    const clases = ["celda-asis"]
    if (d.esperado === "fuera_contrato") clases.push("fuera")
    else if (d.letra) clases.push(`letra-${d.letra}`)
    else if (d.programado === true) clases.push("letra-T")
    else if (d.programado === false) clases.push("letra-D")
    else if (d.esperado === "libre" || d.esperado === "feriado") clases.push("dia-libre")
    if (d.marca?.estado === "pendiente") clases.push("pendiente")
    if (d.avisos) clases.push("con-aviso")
    return clases.join(" ")
}

function textoCelda(d) {
    if (d.esperado === "fuera_contrato") return ""
    if (d.letra) return d.letra
    if (d.programado === true) return "T"
    if (d.programado === false) return "D"
    if (d.esperado === "libre" || d.esperado === "feriado") return "·"
    return ""
}

function tituloCelda(t, d) {
    const partes = [`${t.nombre} · ${d.fecha.split("-").reverse().join("-")}`]
    const nombres = { laboral: "Día de trabajo", libre: "Descanso", feriado: "Feriado", licencia: "Licencia médica", fuera_contrato: "Fuera de contrato", turnos: "Art. 25 (por turnos)", sin_horario: "Día de trabajo sin horario fijo" }
    partes.push(nombres[d.esperado] ?? d.esperado)
    if (d.marca) partes.push(`Marca: ${TEXTOS.tipoAsistencia?.[d.marca.tipo] ?? d.marca.tipo} (${d.marca.estado})`)
    if (d.atraso) partes.push(`Atraso: ${d.atraso} min`)
    if (d.programado !== undefined && d.programado !== null) partes.push(d.programado ? "Programado: trabaja" : "Programado: descansa")
    for (const aviso of d.avisos ?? []) partes.push(`Aviso: ${aviso}`)
    return partes.join("\n")
}

function dibujar() {
    const lista = visibles()
    const total = datos.trabajadores.length
    const pendientes = datos.trabajadores.reduce((s, t) => s + t.totales.pendientes, 0)
    const conAvisos = datos.trabajadores.filter((t) => t.totales.avisos > 0).length
    document.getElementById("resumenMes").textContent = `${lista.length} de ${total} trabajador(es).` +
        (pendientes ? ` ${pendientes} marca(s) pendiente(s) de aprobación.` : "") + (conAvisos ? ` ${conAvisos} con avisos.` : "")
    const boton = document.getElementById("btnAprobarPendientes")
    boton.hidden = !(pendientes > 0 && jefaturaEnEmpresaActual())
    boton.textContent = `Aprobar pendientes (${pendientes})`

    document.getElementById("grillaAsistencia").innerHTML = lista.length === 0 ? `<p class="texto-suave">No hay trabajadores con esos filtros.</p>` : `<table class="grilla-asis">
        <thead><tr><th class="grilla-nombre">Trabajador</th>
            ${datos.dias.map((d) => `<th class="${d.diaSemana >= 6 ? "fin-semana" : ""}">${d.dia}<br><span class="texto-suave">${d.corto}</span></th>`).join("")}
            <th title="Fallas">F</th><th title="Permisos con goce / sin goce">P/S</th><th title="Vacaciones">V</th><th title="Licencias">L</th><th title="Minutos de atraso">Atraso</th></tr></thead>
        <tbody>${lista.map((t) => `<tr>
            <td class="grilla-nombre"><a href="libro.html?trabajador=${t.trabajador_id}&mes=${document.getElementById("mes").value}" title="Ver el libro del mes">${escaparHtml(t.nombre)}</a>
                <div class="texto-suave">${escaparHtml([t.cargo, t.jornada].filter(Boolean).join(" · ") || (t.sin_contrato ? "Sin contrato en el mes" : ""))}</div></td>
            ${t.dias.map((d, i) => `<td><span class="${claseCelda(d)}${enSeleccion(t.trabajador_id, i) ? " seleccionada" : ""}" data-t="${t.trabajador_id}" data-i="${i}" title="${escaparHtml(tituloCelda(t, d))}">${textoCelda(d)}</span></td>`).join("")}
            <td class="numero">${t.totales.fallas || ""}</td>
            <td class="numero">${t.totales.permisos + t.totales.sin_goce ? `${t.totales.permisos}/${t.totales.sin_goce}` : ""}</td>
            <td class="numero">${t.totales.vacaciones || ""}</td>
            <td class="numero">${t.totales.licencias || ""}</td>
            <td class="numero">${t.totales.minutos_atraso || ""}</td>
        </tr>`).join("")}</tbody></table>`
}

// ---------- Selección (clic o arrastre dentro de la fila de un trabajador) ----------

function enSeleccion(trabajadorId, i) {
    if (!seleccion || seleccion.trabajadorId !== trabajadorId) return false
    return i >= Math.min(seleccion.desde, seleccion.hasta) && i <= Math.max(seleccion.desde, seleccion.hasta)
}

function diasSeleccionados() {
    if (!seleccion) return []
    const t = filaDe(seleccion.trabajadorId)
    const a = Math.min(seleccion.desde, seleccion.hasta), b = Math.max(seleccion.desde, seleccion.hasta)
    return t.dias.slice(a, b + 1)
}

function marcarSeleccion() {
    document.querySelectorAll(".grilla-asis .celda-asis").forEach((c) => c.classList.toggle("seleccionada", enSeleccion(Number(c.dataset.t), Number(c.dataset.i))))
}

function mostrarBarra() {
    const barra = document.getElementById("barraSeleccion")
    if (!seleccion) { barra.hidden = true; return }
    const t = filaDe(seleccion.trabajadorId)
    const dias = diasSeleccionados()
    const desde = dias[0].fecha, hasta = dias[dias.length - 1].fecha
    document.getElementById("textoSeleccion").innerHTML = `<strong>${escaparHtml(t.nombre)}</strong> · ${desde === hasta ? fechaDiaMes(desde) : `del ${fechaDiaMes(desde)} al ${fechaDiaMes(hasta)} (${dias.length} días)`}`
    const art25 = dias.some((d) => d.art25)
    document.querySelectorAll("#accionesSeleccion [data-art25]").forEach((b) => { b.hidden = !art25 })
    document.querySelector('#accionesSeleccion [data-accion="atraso"]').hidden = dias.length !== 1
    document.getElementById("formAtraso").hidden = true
    barra.hidden = false
}

function cerrarSeleccion() {
    seleccion = null
    marcarSeleccion()
    mostrarBarra()
}

const grilla = document.getElementById("grillaAsistencia")
grilla.addEventListener("mousedown", (evento) => {
    const celda = evento.target.closest(".celda-asis[data-t]")
    if (!celda) return
    evento.preventDefault()
    arrastrando = true
    seleccion = { trabajadorId: Number(celda.dataset.t), desde: Number(celda.dataset.i), hasta: Number(celda.dataset.i) }
    marcarSeleccion()
})
grilla.addEventListener("mouseover", (evento) => {
    if (!arrastrando) return
    const celda = evento.target.closest(".celda-asis[data-t]")
    if (!celda || Number(celda.dataset.t) !== seleccion.trabajadorId) return
    seleccion.hasta = Number(celda.dataset.i)
    marcarSeleccion()
})
document.addEventListener("mouseup", () => {
    if (!arrastrando) return
    arrastrando = false
    limpiarMensajes()
    mostrarBarra()
})
document.addEventListener("keydown", (evento) => { if (evento.key === "Escape" && seleccion) cerrarSeleccion() })

// ---------- Acciones ----------

async function ejecutar(promesa, exito) {
    const resultado = await promesa
    if (resultado.status >= 300) {
        mensaje("error", resultado.datos?.error ?? "No se pudo completar la acción")
        return false
    }
    await cargar()
    mensaje("info", typeof exito === "function" ? exito(resultado.datos) : exito)
    return true
}

async function registrarRango(tipo) {
    const t = filaDe(seleccion.trabajadorId)
    const dias = diasSeleccionados()
    const ocupados = dias.filter((d) => d.marca)
    if (ocupados.length) {
        mensaje("error", `Ya hay registros el ${ocupados.map((d) => fechaDiaMes(d.fecha)).join(", ")}: quítalos primero con «Quitar».`)
        return
    }
    if (!dias.some((d) => ["laboral", "turnos", "sin_horario"].includes(d.esperado))) {
        mensaje("error", "En esos días no le toca trabajar (descanso, feriado o licencia): no hay nada que registrar.")
        return
    }
    const nombres = { inasistencia: "Falla", permiso_con_goce: "Permiso con goce", permiso_sin_goce: "Permiso sin goce" }
    await ejecutar(llamarApi("/api/asistencias/rango", { method: "POST", body: JSON.stringify({ trabajador_id: t.trabajador_id, desde: dias[0].fecha, hasta: dias[dias.length - 1].fecha, tipo }) }),
        (r) => `${nombres[tipo]} registrado(a) para ${t.nombre}: ${r?.creadas?.length ?? r?.registradas ?? "los"} día(s)${r?.omitidos?.length ? `; ${r.omitidos.length} día(s) de descanso o feriado no se marcaron` : ""}.${jefaturaEnEmpresaActual() ? "" : " Queda pendiente de aprobación."}`)
}

async function quitar() {
    const t = filaDe(seleccion.trabajadorId)
    const dias = diasSeleccionados()
    const conMarca = dias.filter((d) => d.marca)
    if (conMarca.length === 0) {
        const programados = dias.filter((d) => d.art25 && d.programado !== undefined && d.programado !== null)
        if (programados.length) {
            await programar(null)
            return
        }
        mensaje("error", dias.some((d) => d.esperado === "licencia") ? "Las licencias médicas se modifican en Licencias médicas." : "No hay registros que quitar en esos días.")
        return
    }
    if (conMarca.some((d) => d.marca.vacaciones)) {
        mensaje("error", "Hay días de vacaciones aprobadas: para quitarlos, anula las vacaciones en Vacaciones.")
        return
    }
    const aprobadas = conMarca.filter((d) => d.marca.estado === "aprobada")
    if (aprobadas.length && !jefaturaEnEmpresaActual()) {
        mensaje("error", "Hay marcas aprobadas: solo ADMIN o JEFE_RRHH pueden quitarlas.")
        return
    }
    if (!confirm(`¿Quitar ${conMarca.length} registro(s) de ${t.nombre}?`)) return
    for (const d of conMarca) {
        if (d.marca.estado === "aprobada") {
            const r = await llamarApi(`/api/asistencias/${d.marca.id}/aprobacion`, { method: "PATCH", body: JSON.stringify({ estado: "pendiente" }) })
            if (r.status !== 200) { mensaje("error", `${fechaDiaMes(d.fecha)}: ${r.datos?.error ?? "no se pudo quitar"}`); await cargar(); return }
        }
        const r = await llamarApi(`/api/asistencias/${d.marca.id}`, { method: "DELETE" })
        if (r.status >= 300) { mensaje("error", `${fechaDiaMes(d.fecha)}: ${r.datos?.error ?? "no se pudo quitar"}`); await cargar(); return }
    }
    await cargar()
    mensaje("info", `Se quitaron ${conMarca.length} registro(s) de ${t.nombre}.`)
}

async function programar(trabaja) {
    const t = filaDe(seleccion.trabajadorId)
    const dias = diasSeleccionados().filter((d) => d.art25)
    if (dias.length === 0) {
        mensaje("error", "Esos días no son de una jornada del art. 25.")
        return
    }
    await ejecutar(llamarApi("/api/programacion-dias", { method: "PUT", body: JSON.stringify({ empresa_id: empresaActual(), cambios: dias.map((d) => ({ trabajador_id: t.trabajador_id, fecha: d.fecha, trabaja })) }) }),
        `Programación de ${t.nombre}: ${dias.length} día(s) ${trabaja === true ? "de trabajo" : trabaja === false ? "de descanso" : "sin programar"}.`)
}

document.getElementById("accionesSeleccion").addEventListener("click", async (evento) => {
    const boton = evento.target.closest("[data-accion]")
    if (!boton || !seleccion) return
    limpiarMensajes()
    const accion = boton.dataset.accion
    const t = filaDe(seleccion.trabajadorId)
    const dias = diasSeleccionados()
    const rango = `trabajador=${t.trabajador_id}&desde=${dias[0].fecha}&hasta=${dias[dias.length - 1].fecha}`
    if (accion === "cancelar") return cerrarSeleccion()
    if (["inasistencia", "permiso_con_goce", "permiso_sin_goce"].includes(accion)) return registrarRango(accion)
    if (accion === "atraso") {
        const d = dias[0]
        if (d.marca) return mensaje("error", "Ese día ya tiene un registro: quítalo primero.")
        if (d.esperado !== "laboral") return mensaje("error", "El atraso se registra en un día de trabajo con horario.")
        document.getElementById("formAtraso").hidden = false
        document.getElementById("horaLlegada").focus()
        return
    }
    if (accion === "vacaciones") { location.href = `vacaciones.html?${rango}`; return }
    if (accion === "licencia") { location.href = `licencias.html?${rango}`; return }
    if (accion === "trabaja") return programar(true)
    if (accion === "descansa") return programar(false)
    if (accion === "quitar") return quitar()
})

document.getElementById("formAtraso").addEventListener("submit", async (evento) => {
    evento.preventDefault()
    const t = filaDe(seleccion.trabajadorId)
    const d = diasSeleccionados()[0]
    await ejecutar(llamarApi("/api/asistencias", { method: "POST", body: JSON.stringify({ trabajador_id: t.trabajador_id, fecha: d.fecha, tipo: "atraso", hora_entrada: document.getElementById("horaLlegada").value }) }),
        `Atraso registrado para ${t.nombre} el ${fechaDiaMes(d.fecha)}.`)
})

document.getElementById("btnAprobarPendientes").addEventListener("click", async () => {
    limpiarMensajes()
    const conPendientes = datos.trabajadores.filter((t) => t.totales.pendientes > 0)
    const total = conPendientes.reduce((s, t) => s + t.totales.pendientes, 0)
    if (!confirm(`¿Aprobar ${total} marca(s) pendiente(s) de ${conPendientes.length} trabajador(es) en este mes?`)) return
    const { anio, mes } = mesElegido()
    for (const t of conPendientes) {
        const r = await llamarApi("/api/asistencias/aprobar-mes", { method: "POST", body: JSON.stringify({ trabajador_id: t.trabajador_id, anio, mes }) })
        if (r.status >= 300) { mensaje("error", `${t.nombre}: ${r.datos?.error ?? "no se pudo aprobar"}`); await cargar(); return }
    }
    await cargar()
    mensaje("info", `Se aprobaron ${total} marca(s) pendiente(s).`)
})

for (const id of ["buscar", "filtroCentro", "filtroJornada", "soloExcepciones"]) {
    document.getElementById(id).addEventListener(id === "buscar" ? "input" : "change", () => { cerrarSeleccion(); dibujar() })
}
document.getElementById("mes").addEventListener("change", () => { limpiarMensajes(); cargar() })
document.getElementById("mes").value = new URLSearchParams(location.search).get("mes") ?? hoyIso().slice(0, 7)
document.addEventListener("empresa-lista", cargar)
