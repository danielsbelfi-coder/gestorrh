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
    const sinCerrar = document.getElementById("soloSinCerrar").checked
    return datos.trabajadores.filter((t) =>
        (!sinCerrar || !t.cerrado) &&
        (!texto || normalizar(`${t.nombre} ${t.rut}`).includes(texto))
        && (!centro || (centro === "sin" ? !t.centro : String(t.centro?.id) === centro))
        && (!jornada || t.jornada === jornada)
        && (!solo || t.dias.some((d) => d.letra || d.avisos)))
}

// Paquete CM: colores como en «Días de choferes»: T verde = trabaja, D roja = descanso. En domingo o feriado, la T
// va en rojo si trabaja y el descanso es un punto rojo. Las faltas (F) van en rojo intenso para no confundirse.
const esDomingo = (fecha) => new Date(`${fecha}T12:00:00`).getDay() === 0
const diaEspecial = (d) => Boolean(d.feriado) || esDomingo(d.fecha)

function estadoDelDia(d) {
    if (d.esperado === "fuera_contrato") return "fuera"
    if (d.letra) return "letra"
    if (d.programado === true) return "trabaja"
    if (d.programado === false) return "descansa"
    if (d.esperado === "libre" || d.esperado === "feriado") return "descansa"
    if (d.art25 || d.esperado === "turnos") return "sin_programar"
    return "trabaja" // laboral o sin horario fijo
}

function claseCelda(d) {
    const clases = ["celda-asis"]
    const estado = estadoDelDia(d)
    const especial = diaEspecial(d)
    if (estado === "fuera") clases.push("fuera")
    else if (estado === "letra") clases.push(`letra-${d.letra}`)
    else if (estado === "trabaja") clases.push("letra-T", ...(especial ? ["especial"] : []))
    else if (estado === "descansa") clases.push(especial ? "descanso-especial" : "letra-D")
    else clases.push("sin-programar")
    if (d.marca?.estado === "pendiente") clases.push("pendiente")
    if (d.avisos) clases.push("con-aviso")
    return clases.join(" ")
}

function textoCelda(d) {
    const estado = estadoDelDia(d)
    if (estado === "letra") return d.letra
    if (estado === "trabaja") return "T"
    if (estado === "descansa") return diaEspecial(d) ? "•" : "D"
    return ""
}

function tituloCelda(t, d) {
    const partes = [`${t.nombre} · ${d.fecha.split("-").reverse().join("-")}`]
    const nombres = { laboral: "Día de trabajo", libre: "Descanso", feriado: "Feriado", licencia: "Licencia médica", fuera_contrato: "Fuera de contrato", turnos: "Art. 25 (por turnos)", sin_horario: "Día de trabajo sin horario fijo" }
    partes.push(nombres[d.esperado] ?? d.esperado)
    if (d.feriado) partes.push(`Feriado: ${d.feriado}`)
    else if (esDomingo(d.fecha)) partes.push("Domingo")
    if (d.marca) partes.push(`Marca: ${TEXTOS.tipoAsistencia?.[d.marca.tipo] ?? d.marca.tipo} (${d.marca.estado})`)
    if (d.atraso) partes.push(`Atraso: ${d.atraso} min`)
    if (d.programado !== undefined && d.programado !== null) partes.push(d.programado ? "Programado: trabaja" : "Programado: descansa")
    for (const aviso of d.avisos ?? []) partes.push(`Aviso: ${aviso}`)
    return partes.join("\n")
}

// ---------- Paquete CL: panel del paso 3 (al entrar desde «Cierre de asistencia») ----------

const modoCierre = new URLSearchParams(location.search).has("cierre")

function listaNombres(trabajadores) {
    const nombres = trabajadores.map((t) => t.nombre)
    return nombres.length <= 4 ? nombres.join(", ") : `${nombres.slice(0, 4).join(", ")} y ${nombres.length - 4} más`
}

function dibujarPanelCierre() {
    const panel = document.getElementById("panelCierre")
    panel.hidden = !modoCierre
    if (!modoCierre) return
    const { anio, mes } = mesElegido()
    document.getElementById("mesCierre").textContent = `· ${NOMBRES_MES[mes - 1].toLowerCase()} ${anio}`
    const todos = datos.trabajadores
    const cerrados = todos.filter((t) => t.cerrado)
    const conPendientes = todos.filter((t) => !t.cerrado && t.totales.pendientes > 0)
    const listos = todos.filter((t) => !t.cerrado && t.totales.pendientes === 0)
    const conAvisos = todos.filter((t) => !t.cerrado && t.totales.avisos > 0)
    document.getElementById("cifraCerrados").textContent = `${cerrados.length} de ${todos.length}`
    document.getElementById("cifraListos").textContent = listos.length
    document.getElementById("cifraPendientes").textContent = conPendientes.length
    document.getElementById("cifraAvisos").textContent = conAvisos.length

    const jefatura = jefaturaEnEmpresaActual()
    const abierto = datos.periodo?.estado === "abierto"
    const he = datos.horas_extra
    const textoHoras = he && he.pendientes > 0
        ? ` En Variables hay ${he.pendientes} hora(s) extra pendiente(s) de aprobar (${Number(he.horas_pendientes).toLocaleString("es-CL")} h).`
        : he && he.aprobadas > 0 ? ` Horas extra del mes: todas aprobadas (${Number(he.horas_aprobadas).toLocaleString("es-CL")} h).` : ""
    let texto
    if (!datos.periodo) texto = "Este mes todavía no tiene periodo de remuneraciones: ábrelo en el paso 1 (Periodo) para poder cerrar la asistencia."
    else if (!abierto) texto = "El periodo de remuneraciones de este mes ya está cerrado."
    else if (todos.length > 0 && cerrados.length === todos.length) texto = `Toda la asistencia del mes está cerrada.${textoHoras || " Siguiente: Variables (paso 4)."}`
    else {
        const partes = []
        if (conPendientes.length) partes.push(`Antes de cerrar, aprueba o quita las marcas pendientes de: ${listaNombres(conPendientes)}.`)
        if (conAvisos.length) partes.push(`Revisa los avisos (celdas con contorno rojo) de: ${listaNombres(conAvisos)}; no impiden cerrar.`)
        if (listos.length) partes.push(`${listos.length} trabajador(es) se pueden cerrar ahora.`)
        if (!jefatura) partes.push("El cierre lo hace la jefatura (ADMIN o JEFE_RRHH).")
        texto = partes.join(" ")
    }
    document.getElementById("textoCierre").textContent = texto

    const cerrar = document.getElementById("panelCerrar")
    cerrar.hidden = !(jefatura && abierto && listos.length > 0)
    cerrar.textContent = `Cerrar los ${listos.length} listos`
    const aprobar = document.getElementById("panelAprobar")
    const pendientes = todos.reduce((s, t) => s + (t.cerrado ? 0 : t.totales.pendientes), 0)
    aprobar.hidden = !(jefatura && abierto && pendientes > 0)
    aprobar.textContent = `Aprobar pendientes (${pendientes})`
    const faltan = document.getElementById("panelFaltan")
    faltan.hidden = cerrados.length === 0 || cerrados.length === todos.length
    faltan.textContent = document.getElementById("soloSinCerrar").checked ? "Ver a todos" : "Ver solo los que faltan"
    const siguiente = document.getElementById("panelSiguiente")
    siguiente.hidden = !datos.periodo
    if (datos.periodo) {
        // Paquete CP: con horas extra pendientes, el paso 4 abre Variables filtrada en ellas.
        const conPendientes = he?.pendientes > 0
        siguiente.href = `variables.html?periodo=${datos.periodo.id}${conPendientes ? "&horas=pendientes" : ""}`
        siguiente.textContent = conPendientes ? `Paso 4: aprobar horas extra (${he.pendientes}) →` : "Paso 4: Variables →"
        siguiente.classList.toggle("secundario", !conPendientes)
    }
}

document.getElementById("panelCerrar").addEventListener("click", () => {
    // Cierra a los listos de todo el mes (sin los filtros de la grilla).
    for (const id of ["buscar", "filtroCentro", "filtroJornada"]) document.getElementById(id).value = ""
    for (const id of ["soloExcepciones", "soloSinCerrar"]) document.getElementById(id).checked = false
    dibujar()
    document.getElementById("btnCerrarMes").click()
})
document.getElementById("panelAprobar").addEventListener("click", () => document.getElementById("btnAprobarPendientes").click())
document.getElementById("panelFaltan").addEventListener("click", () => {
    const casilla = document.getElementById("soloSinCerrar")
    casilla.checked = !casilla.checked
    cerrarSeleccion()
    dibujar()
})

function textoCierre(t) {
    if (t.cerrado) return `<span class="insignia exito" title="Cerrada el ${new Date(t.fecha_cierre).toLocaleDateString("es-CL")}">Cerrada</span>`
    if (t.totales.pendientes > 0) return `<span class="insignia advertencia" title="Marcas pendientes de aprobación: no se puede cerrar">${t.totales.pendientes} pend.</span>`
    return ""
}

function dibujar() {
    dibujarPanelCierre()
    const lista = visibles()
    const total = datos.trabajadores.length
    const pendientes = datos.trabajadores.reduce((s, t) => s + t.totales.pendientes, 0)
    const conAvisos = datos.trabajadores.filter((t) => t.totales.avisos > 0).length
    const cerradosTexto = datos.periodo?.estado === "abierto" ? ` Asistencia cerrada: ${datos.trabajadores.filter((t) => t.cerrado).length} de ${total}.` : ""
    document.getElementById("resumenMes").textContent = `${lista.length} de ${total} trabajador(es).${cerradosTexto}` +
        (pendientes ? ` ${pendientes} marca(s) pendiente(s) de aprobación.` : "") + (conAvisos ? ` ${conAvisos} con avisos.` : "")
    const boton = document.getElementById("btnAprobarPendientes")
    boton.hidden = !(pendientes > 0 && jefaturaEnEmpresaActual())
    boton.textContent = `Aprobar pendientes (${pendientes})`

    // Paquete CK: cierre del mes (solo jefatura y con el periodo de remuneraciones abierto).
    const periodoAbierto = datos.periodo?.estado === "abierto"
    const porCerrar = lista.filter((t) => !t.cerrado).length
    const cerrar = document.getElementById("btnCerrarMes")
    cerrar.hidden = !(jefaturaEnEmpresaActual() && periodoAbierto && porCerrar > 0)
    cerrar.textContent = lista.length === total ? `Cerrar asistencia del mes (${porCerrar})` : `Cerrar asistencia de los filtrados (${porCerrar})`
    const aviso = document.getElementById("avisoCierre")
    aviso.hidden = periodoAbierto
    aviso.textContent = !datos.periodo
        ? "Este mes todavía no tiene periodo de remuneraciones: el cierre de asistencia se hace cuando esté abierto (Periodo)."
        : "El periodo de remuneraciones de este mes está cerrado: la asistencia ya no se puede cambiar."

    document.getElementById("grillaAsistencia").innerHTML = lista.length === 0 ? `<p class="texto-suave">No hay trabajadores con esos filtros.</p>` : `<table class="grilla-asis">
        <thead><tr><th class="grilla-nombre">Trabajador</th>
            ${datos.dias.map((d, i) => {
                const feriado = datos.trabajadores.map((t) => t.dias[i]?.feriado).find(Boolean)
                const clase = [d.diaSemana >= 6 ? "fin-semana" : "", feriado || d.diaSemana === 7 ? "dia-especial" : ""].filter(Boolean).join(" ")
                return `<th class="${clase}"${feriado ? ` title="${escaparHtml(feriado)}"` : ""}>${d.dia}<br><span class="texto-suave">${d.corto}</span></th>`
            }).join("")}
            <th title="Fallas">F</th><th title="Permisos con goce / sin goce">P/S</th><th title="Vacaciones">V</th><th title="Licencias">L</th><th title="Minutos de atraso">Atraso</th><th>Cierre</th></tr></thead>
        <tbody>${lista.map((t) => `<tr class="${t.cerrado ? "fila-cerrada" : ""}">
            <td class="grilla-nombre"><a href="libro.html?trabajador=${t.trabajador_id}&mes=${document.getElementById("mes").value}" title="Ver el libro del mes">${escaparHtml(t.nombre)}</a>
                <div class="texto-suave">${escaparHtml([t.cargo, t.jornada].filter(Boolean).join(" · ") || (t.sin_contrato ? "Sin contrato en el mes" : ""))}</div></td>
            ${t.dias.map((d, i) => `<td><span class="${claseCelda(d)}${enSeleccion(t.trabajador_id, i) ? " seleccionada" : ""}" data-t="${t.trabajador_id}" data-i="${i}" title="${escaparHtml(tituloCelda(t, d))}">${textoCelda(d)}</span></td>`).join("")}
            <td class="numero">${t.totales.fallas || ""}</td>
            <td class="numero">${t.totales.permisos + t.totales.sin_goce ? `${t.totales.permisos}/${t.totales.sin_goce}` : ""}</td>
            <td class="numero">${t.totales.vacaciones || ""}</td>
            <td class="numero">${t.totales.licencias || ""}</td>
            <td class="numero">${t.totales.minutos_atraso || ""}</td>
            <td>${textoCierre(t)}</td>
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
    const rol = usuarioDeLaSesion?.roles_empresas?.[empresaActual()]
    // Paquete CK: con la asistencia cerrada solo queda reabrir (jefatura) y programar los días del art. 25.
    const registrar = ["inasistencia", "permiso_con_goce", "permiso_sin_goce", "atraso", "vacaciones", "licencia", "quitar"]
    document.querySelectorAll("#accionesSeleccion [data-accion]").forEach((b) => {
        const accion = b.dataset.accion
        let oculto = false
        if (registrar.includes(accion) && t.cerrado) oculto = true
        if (accion === "atraso" && dias.length !== 1) oculto = true
        if ((accion === "vacaciones" || accion === "licencia") && rol === "ASISTENCIA") oculto = true
        if (b.hasAttribute("data-art25") && (!art25 || rol === "ASISTENCIA")) oculto = true
        if (accion === "reabrir") oculto = !(t.cerrado && jefaturaEnEmpresaActual() && datos.periodo?.estado === "abierto")
        b.hidden = oculto
    })
    if (t.cerrado) {
        document.getElementById("textoSeleccion").innerHTML += ` · <span class="insignia exito">Asistencia cerrada</span>`
    }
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

// Paquete CS: tras un movimiento de un trabajador se recarga solo su fila (recargar todo el mes es lo lento).
async function recargarFila(trabajadorId) {
    const { anio, mes } = mesElegido()
    const r = await llamarApi(`/api/asistencia-mes?empresa_id=${empresaActual()}&anio=${anio}&mes=${mes}&trabajador_id=${trabajadorId}`)
    const nueva = r.status === 200 ? r.datos.trabajadores[0] : null
    const indice = datos?.trabajadores.findIndex((t) => t.trabajador_id === trabajadorId) ?? -1
    if (!nueva || indice < 0) {
        await cargar()
        return
    }
    datos.trabajadores[indice] = nueva
    cerrarSeleccion()
    dibujar()
}

async function ejecutar(promesa, exito, trabajadorId = null) {
    const resultado = await promesa
    if (resultado.status >= 300) {
        mensaje("error", resultado.datos?.error ?? "No se pudo completar la acción")
        return false
    }
    if (trabajadorId) await recargarFila(trabajadorId)
    else await cargar()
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
    const nombres = { inasistencia: "Falla registrada", permiso_con_goce: "Permiso con goce registrado", permiso_sin_goce: "Permiso sin goce registrado" }
    await ejecutar(llamarApi("/api/asistencias/rango", { method: "POST", body: JSON.stringify({ trabajador_id: t.trabajador_id, desde: dias[0].fecha, hasta: dias[dias.length - 1].fecha, tipo }) }),
        (r) => `${nombres[tipo]} para ${t.nombre}: ${r?.registradas ?? "los"} día(s)${r?.omitidos?.length ? `; ${r.omitidos.length} día(s) de descanso o feriado no se marcaron` : ""}.${r?.estado_aprobacion === "aprobada" ? (tipo === "inasistencia" ? " Queda aprobada." : " Queda aprobado.") : " Queda pendiente de aprobación de la jefatura."}`, t.trabajador_id)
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
    // Paquete CS: se quitan todas a la vez (una tras otra se suma la demora de cada una).
    const resultados = await Promise.all(conMarca.map((d) => llamarApi(`/api/asistencias/${d.marca.id}`, { method: "DELETE" }).then((r) => ({ d, r }))))
    const fallidos = resultados.filter(({ r }) => r.status >= 300)
    await recargarFila(t.trabajador_id)
    if (fallidos.length) {
        mensaje("error", fallidos.map(({ d, r }) => `${fechaDiaMes(d.fecha)}: ${r.datos?.error ?? "no se pudo quitar"}`).join(" · "))
        return
    }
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
        `Programación de ${t.nombre}: ${dias.length} día(s) ${trabaja === true ? "de trabajo" : trabaja === false ? "de descanso" : "sin programar"}.`, t.trabajador_id)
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
    if (accion === "reabrir") {
        if (!confirm(`¿Reabrir la asistencia del mes de ${t.nombre}? Podrás cambiar sus marcas; después hay que volver a cerrarla para liquidar.`)) return
        const { anio, mes } = mesElegido()
        return ejecutar(llamarApi("/api/asistencia-mes/reabrir", { method: "POST", body: JSON.stringify({ empresa_id: empresaActual(), anio, mes, trabajador_id: t.trabajador_id }) }),
            `Asistencia de ${t.nombre} reabierta.`, t.trabajador_id)
    }
})

document.getElementById("formAtraso").addEventListener("submit", async (evento) => {
    evento.preventDefault()
    const t = filaDe(seleccion.trabajadorId)
    const d = diasSeleccionados()[0]
    await ejecutar(llamarApi("/api/asistencias", { method: "POST", body: JSON.stringify({ trabajador_id: t.trabajador_id, fecha: d.fecha, tipo: "atraso", hora_entrada: document.getElementById("horaLlegada").value }) }),
        (r) => `Atraso registrado para ${t.nombre} el ${fechaDiaMes(d.fecha)}${r?.estado_aprobacion === "aprobada" ? "" : " (pendiente de aprobación)"}.`, t.trabajador_id)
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

document.getElementById("btnCerrarMes").addEventListener("click", async () => {
    limpiarMensajes()
    const lista = visibles().filter((t) => !t.cerrado)
    const conPendientes = lista.filter((t) => t.totales.pendientes > 0).length
    if (!confirm(`¿Cerrar la asistencia del mes de ${lista.length} trabajador(es)?` +
        (conPendientes ? `\n\n${conPendientes} tienen marcas pendientes de aprobación y no se cerrarán.` : "") +
        "\n\nSe fijan sus días y se proponen sus horas extra en Variables. Cerrada, sus marcas del mes no se pueden cambiar hasta reabrir.")) return
    const boton = document.getElementById("btnCerrarMes")
    boton.disabled = true
    const textoAntes = boton.textContent
    boton.textContent = "Cerrando…"
    const { anio, mes } = mesElegido()
    const r = await llamarApi("/api/asistencia-mes/cerrar", { method: "POST", body: JSON.stringify({ empresa_id: empresaActual(), anio, mes, trabajadores: lista.map((t) => t.trabajador_id) }) })
    boton.disabled = false
    boton.textContent = textoAntes
    if (r.status !== 200) {
        mensaje("error", r.datos?.error ?? "No se pudo cerrar la asistencia")
        return
    }
    await cargar()
    const bloqueados = r.datos.resultados.filter((x) => x.estado === "bloqueado")
    const conAvisos = r.datos.resultados.filter((x) => x.avisos)
    mensaje("info", `Asistencia cerrada: ${r.datos.cerrados} trabajador(es).` +
        (conAvisos.length ? ` Con avisos: ${conAvisos.map((x) => `${x.nombre} (${x.avisos.join("; ")})`).join(", ")}.` : "") +
        " Las horas extra quedaron propuestas en Variables.")
    if (bloqueados.length) {
        mensaje("error", `No se cerraron ${bloqueados.length}: ${bloqueados.map((x) => `${x.nombre} (${x.motivo})`).join(", ")}.`)
    }
})

for (const id of ["buscar", "filtroCentro", "filtroJornada", "soloExcepciones", "soloSinCerrar"]) {
    document.getElementById(id).addEventListener(id === "buscar" ? "input" : "change", () => { cerrarSeleccion(); dibujar() })
}
document.getElementById("mes").addEventListener("change", () => { limpiarMensajes(); cargar() })
document.getElementById("mes").value = new URLSearchParams(location.search).get("mes") ?? hoyIso().slice(0, 7)
document.addEventListener("empresa-lista", cargar)

// ---------- Paquete CR: descargar en Excel o PDF lo que se ve (con los filtros) ----------

function descripcionDelFiltro() {
    const partes = []
    const texto = document.getElementById("buscar").value.trim()
    if (texto) partes.push(`búsqueda «${texto}»`)
    const centro = document.getElementById("filtroCentro")
    if (centro.value) partes.push(`centro de costo: ${centro.selectedOptions[0].textContent}`)
    const jornada = document.getElementById("filtroJornada")
    if (jornada.value) partes.push(`jornada: ${jornada.value}`)
    if (document.getElementById("soloExcepciones").checked) partes.push("solo con excepciones o avisos")
    if (document.getElementById("soloSinCerrar").checked) partes.push("solo sin cerrar")
    return partes.join(", ")
}

async function descargarGrilla(formato) {
    limpiarMensajes()
    if (!datos) return
    const lista = visibles()
    if (lista.length === 0) {
        mensaje("error", "No hay trabajadores con esos filtros")
        return
    }
    const { anio, mes } = mesElegido()
    const parametros = new URLSearchParams({ empresa_id: empresaActual(), anio, mes, filtro: descripcionDelFiltro() })
    // Solo se mandan los trabajadores si hay filtro (sin filtro van todos).
    if (lista.length < datos.trabajadores.length) parametros.set("ids", lista.map((t) => t.trabajador_id).join(","))
    const boton = document.getElementById(formato === "pdf" ? "btnPdf" : "btnExcel")
    boton.disabled = true
    try {
        const r = await descargarArchivo(`/api/asistencia-mes/${formato}?${parametros}`)
        if (r?.status >= 300) mensaje("error", r.datos?.error ?? "No se pudo descargar")
    } finally {
        boton.disabled = false
    }
}

document.getElementById("btnExcel").addEventListener("click", () => descargarGrilla("excel"))
document.getElementById("btnPdf").addEventListener("click", () => descargarGrilla("pdf"))
