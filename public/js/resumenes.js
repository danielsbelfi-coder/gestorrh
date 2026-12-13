requiereLogin()

const selectorPeriodo = document.getElementById("periodo")
let periodos = []
let datosTrabajadores = { trabajadores: [], porId: new Map() }
let filas = []
let filaEnEdicion = null

// Paquete CH: resumen aprobado que ya no coincide con el libro (lo marca «Generar desde la asistencia»).
const NOMBRES_CAMPO_LIBRO = { dias_inasistencia: "inasistencia", dias_permiso_sin_goce: "permiso s/goce", dias_vacaciones: "vacaciones", minutos_atraso: "atraso (min)" }
function textoDiferencias(diferencias) {
    return (diferencias ?? []).map((d) => `${NOMBRES_CAMPO_LIBRO[d.campo] ?? d.campo}: aprobado ${d.aprobado}, libro ${d.libro}`).join("; ")
}

function periodoElegido() {
    return periodos.find((p) => String(p.id) === selectorPeriodo.value) ?? null
}

const tabla = crearTabla({
    contenedor: "tablaResumenes",
    textoBuscar: "Buscar por nombre o RUT…",
    vacio: "No hay trabajadores contratados en este periodo.",
    columnas: [
        {
            // Paquete CH: el aviso va junto al nombre, para verlo sin mover la tabla.
            titulo: "Trabajador", valor: (f) => f.trabajador.nombre,
            html: (f) => `<a href="trabajador.html?id=${f.trabajador.id}">${escaparHtml(f.trabajador.nombre)}</a>` + (f.resumen?.diferencias_libro?.length && f.estado === "aprobado"
                ? `<div><span class="insignia peligro">No coincide con el libro</span></div><div class="texto-suave">${escaparHtml(textoDiferencias(f.resumen.diferencias_libro))}</div>`
                : "")
        },
        { titulo: "RUT", valor: (f) => f.trabajador.rut },
        { titulo: "Inasistencia", valor: (f) => f.resumen?.dias_inasistencia ?? "", numero: true },
        { titulo: "Licencia", valor: (f) => f.resumen?.dias_licencia_medica ?? "", numero: true },
        { titulo: "Permiso s/goce", valor: (f) => f.resumen?.dias_permiso_sin_goce ?? "", numero: true },
        { titulo: "Vacaciones", valor: (f) => f.resumen?.dias_vacaciones ?? "", numero: true },
        { titulo: "Días trabajados", valor: (f) => f.resumen?.dias_trabajados ?? "", numero: true },
        { titulo: "Atraso (min)", valor: (f) => f.resumen?.minutos_atraso ?? "", numero: true },
        {
            // Informativo: las horas extra se aprueban en Variables del mes.
            titulo: "Horas extra", valor: (f) => f.horasExtra?.cantidad ?? 0, numero: true,
            html: (f) => f.horasExtra
                ? `<a href="variables.html" title="Se aprueban en Variables del mes">${escaparHtml(f.horasExtra.cantidad.toLocaleString("es-CL"))} h</a> <span class="texto-suave">${escaparHtml(f.horasExtra.estado)}</span>`
                : ""
        },
        { titulo: "Fuente", valor: (f) => f.resumen ? (TEXTOS.fuenteRegistro[f.resumen.fuente] ?? f.resumen.fuente) : "" },
        { titulo: "Estado", valor: (f) => textoEstado("resumen", f.estado), html: (f) => insignia("resumen", f.estado) },
        { titulo: "", orden: false, valor: () => "", html: botones }
    ],
    filtros: [
        { titulo: "Estado", valor: (f) => f.estado, opciones: opcionesDe("resumen") },
        // Paquete CH: para encontrar rápido los aprobados que ya no coinciden con el libro.
        { titulo: "Libro", valor: (f) => (f.estado === "aprobado" && f.resumen?.diferencias_libro?.length ? "no_coincide" : "coincide"), opciones: [["no_coincide", "No coincide con el libro"], ["coincide", "Coincide o sin revisar"]] }
    ]
})

function botones(fila) {
    if (periodoElegido()?.estado !== "abierto") {
        return ""
    }
    const id = fila.trabajador.id
    if (fila.estado === "aprobado") {
        return `<a class="boton chico secundario" href="libro.html?trabajador=${id}&mes=${periodoElegido().anio}-${String(periodoElegido().mes).padStart(2, "0")}">Libro</a> <button type="button" class="chico secundario" data-accion="devolver" data-trabajador="${id}">Desaprobar</button>`
    }
    const enlaceLibro = `<a class="boton chico secundario" href="libro.html?trabajador=${id}&mes=${periodoElegido().anio}-${String(periodoElegido().mes).padStart(2, "0")}">Libro</a> `
    return `${enlaceLibro}<button type="button" class="chico secundario" data-accion="editar" data-trabajador="${id}">${fila.resumen ? "Editar" : "Crear"}</button>
        ${fila.resumen ? `<button type="button" class="chico" data-accion="aprobar" data-trabajador="${id}">Aprobar</button>` : ""}`
}

async function cargarResumenes() {
    document.getElementById("panelEditar").hidden = true
    const periodo = periodoElegido()
    if (!periodo) {
        filas = []
        tabla.mostrar([])
        return
    }

    const resultado = await llamarApi(`/api/resumenes-asistencia?periodo_id=${periodo.id}`)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudieron cargar los resúmenes")
        return
    }
    const resumenPorTrabajador = new Map(resultado.datos.map((r) => [r.trabajador_id, r]))
    const horasPorTrabajador = await horasExtraDelPeriodo(periodo)

    // Trabajadores del mes, más cualquiera que ya tenga resumen aunque no calce con la regla.
    const delMes = datosTrabajadores.trabajadores.filter((t) => vigenteEnPeriodo(t, periodo) || resumenPorTrabajador.has(t.id))
    filas = delMes.map((trabajador) => {
        const resumen = resumenPorTrabajador.get(trabajador.id) ?? null
        return { trabajador, resumen, estado: resumen?.estado ?? "sin_resumen", horasExtra: horasPorTrabajador.get(trabajador.id) ?? null }
    })
    tabla.mostrar(filas)
    await cargarCompensacionHe(periodo)
}

// Paquete AM: horas extra compensadas con feriado (art. 32 inc. 4°) de los trabajadores con pacto.
async function cargarCompensacionHe(periodo) {
    const panel = document.getElementById("panelCompensacionHe")
    const resultado = await llamarApi(`/api/resumenes-asistencia/compensacion-he?periodo_id=${periodo.id}`)
    if (resultado.status !== 200 || resultado.datos.length === 0) {
        panel.hidden = true
        return
    }
    panel.hidden = false
    const abierto = periodo.estado === "abierto"
    const horasTexto = (minutos) => `${Math.floor(minutos / 60)}:${String(minutos % 60).padStart(2, "0")} h`
    document.getElementById("tablaCompensacionHe").innerHTML = `<table><thead><tr><th>Trabajador</th><th class="numero">Horas extra del libro (50 % / 100 %)</th><th class="numero">Compensadas al 50 %</th><th class="numero">Compensadas al 100 %</th><th class="numero">Aún caben en la anualidad</th><th class="numero">Feriado disponible</th><th></th></tr></thead><tbody>${resultado.datos.map((c) => {
        const t = datosTrabajadores.porId.get(c.trabajador_id)
        return `<tr>
            <td>${escaparHtml(t?.nombre ?? `Trabajador ${c.trabajador_id}`)}${c.pacto ? "" : ' <span class="insignia advertencia">Sin pacto vigente</span>'}${c.avisos.map((a) => `<br><span class="texto-suave">${escaparHtml(a)}</span>`).join("")}</td>
            <td class="numero">${escaparHtml(String(c.horas_extra_50).replace(".", ","))} h / ${escaparHtml(String(c.horas_extra_100 ?? 0).replace(".", ","))} h</td>
            <td class="numero">${abierto && c.pacto ? `<input type="text" inputmode="decimal" class="horas-compensar" data-trabajador="${c.trabajador_id}" value="${String(c.horas_compensadas).replace(".", ",")}" size="5"> h` : `${escaparHtml(String(c.horas_compensadas).replace(".", ","))} h`}</td>
            <td class="numero">${abierto && c.pacto && (c.horas_extra_100 > 0 || c.horas_compensadas_100 > 0) ? `<input type="text" inputmode="decimal" class="horas-compensar-100" data-trabajador="${c.trabajador_id}" value="${String(c.horas_compensadas_100 ?? 0).replace(".", ",")}" size="5"> h` : `${escaparHtml(String(c.horas_compensadas_100 ?? 0).replace(".", ","))} h`}</td>
            <td class="numero" title="Anualidad del ${escaparHtml(fechaCorta(c.tope.desde))} al ${escaparHtml(fechaCorta(c.tope.hasta))}: ${c.tope.dias} días de ${String(c.tope.horas_dia).replace(".", ",")} h">${escaparHtml(c.tope.horas_extra_disponibles.toLocaleString("es-CL"))} h extra</td>
            <td class="numero">${escaparHtml(horasTexto(c.saldo_minutos))}</td>
            <td>${abierto && c.pacto ? `<button type="button" class="chico" data-compensar="${c.trabajador_id}">Guardar</button>` : ""}</td>
        </tr>`
    }).join("")}</tbody></table>`
}

document.getElementById("tablaCompensacionHe").addEventListener("click", async function (evento) {
    const trabajadorId = evento.target.closest("[data-compensar]")?.dataset.compensar
    if (!trabajadorId) {
        return
    }
    limpiarMensajes()
    const horas = this.querySelector(`.horas-compensar[data-trabajador="${trabajadorId}"]`).value.trim() || "0"
    const horas100 = this.querySelector(`.horas-compensar-100[data-trabajador="${trabajadorId}"]`)?.value.trim() || "0"
    const resultado = await llamarApi("/api/resumenes-asistencia/compensacion-he", {
        method: "PUT",
        body: JSON.stringify({ periodo_id: periodoElegido().id, trabajador_id: Number(trabajadorId), horas, horas_100: horas100 })
    })
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo guardar la compensación")
        return
    }
    mensaje("info", `Compensación guardada: ${String(resultado.datos.horas).replace(".", ",")} h al 50 %${Number(resultado.datos.horas_100) > 0 ? ` y ${String(resultado.datos.horas_100).replace(".", ",")} h al 100 %` : ""} = ${Math.round(resultado.datos.minutos_feriado / 60 * 100) / 100} h de feriado. Las horas extra del mes quedaron pendientes de aprobar en Variables.`)
    await cargarResumenes()
})

// Horas extra del periodo por trabajador (variables de conceptos con recargo de hora extra). Solo para mostrar.
async function horasExtraDelPeriodo(periodo) {
    const [variables, conceptos] = await Promise.all([
        llamarApi(`/api/variables?periodo_id=${periodo.id}`),
        llamarApi(`/api/conceptos?empresa_id=${periodo.empresa_id}`)
    ])
    const porTrabajador = new Map()
    if (variables.status !== 200 || conceptos.status !== 200) {
        return porTrabajador
    }
    const deHoraExtra = new Set(conceptos.datos.filter((c) => c.recargo_hora_extra !== null).map((c) => c.id))
    for (const v of variables.datos.filter((x) => deHoraExtra.has(x.concepto_id) && x.estado !== "rechazada")) {
        const actual = porTrabajador.get(v.trabajador_id) ?? { cantidad: 0, estados: new Set() }
        actual.cantidad += Number(v.cantidad ?? 0)
        actual.estados.add(v.estado)
        porTrabajador.set(v.trabajador_id, actual)
    }
    for (const actual of porTrabajador.values()) {
        actual.cantidad = Math.round(actual.cantidad * 100) / 100
        actual.estado = actual.estados.size === 1 ? [...actual.estados][0] : "mixto"
    }
    return porTrabajador
}

function abrirEdicion(fila) {
    filaEnEdicion = fila
    const r = fila.resumen ?? {}
    document.getElementById("tituloEditar").textContent = `${fila.resumen ? "Editar" : "Crear"} resumen de ${fila.trabajador.nombre}`
    document.getElementById("diasInasistencia").value = r.dias_inasistencia ?? 0
    document.getElementById("diasPermiso").value = r.dias_permiso_sin_goce ?? 0
    document.getElementById("diasVacaciones").value = r.dias_vacaciones ?? 0
    document.getElementById("minutosAtraso").value = r.minutos_atraso ?? 0
    const panel = document.getElementById("panelEditar")
    panel.hidden = false
    panel.scrollIntoView({ behavior: "smooth", block: "start" })
}

document.getElementById("cancelarEditar").addEventListener("click", () => { document.getElementById("panelEditar").hidden = true })

document.getElementById("formResumen").addEventListener("submit", async function (evento) {
    evento.preventDefault()
    limpiarMensajes()
    const numero = (id) => Number(document.getElementById(id).value)

    const resultado = await llamarApi("/api/resumenes-asistencia", {
        method: "PUT",
        body: JSON.stringify({
            periodo_id: Number(selectorPeriodo.value),
            trabajador_id: filaEnEdicion.trabajador.id,
            dias_inasistencia: numero("diasInasistencia"),
            dias_permiso_sin_goce: numero("diasPermiso"),
            dias_vacaciones: numero("diasVacaciones"),
            minutos_atraso: numero("minutosAtraso")
        })
    })
    if (resultado.status !== 200 && resultado.status !== 201) {
        mensaje("error", resultado.datos?.error ?? "No se pudo guardar el resumen")
        return
    }
    mensaje("info", `Resumen de ${filaEnEdicion.trabajador.nombre} guardado. Recuerda aprobarlo.`)
    cargarResumenes()
})

document.getElementById("tablaResumenes").addEventListener("click", async function (evento) {
    const boton = evento.target.closest("[data-accion]")
    if (!boton) {
        return
    }
    const fila = filas.find((f) => String(f.trabajador.id) === boton.dataset.trabajador)
    limpiarMensajes()

    if (boton.dataset.accion === "editar") {
        abrirEdicion(fila)
        return
    }
    const ruta = `/api/resumenes-asistencia/${fila.resumen.id}/${boton.dataset.accion === "aprobar" ? "aprobar" : "devolver"}`
    const resultado = await llamarApi(ruta, { method: "PATCH" })
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo completar la acción")
        return
    }
    mensaje("info", boton.dataset.accion === "aprobar" ? "Resumen aprobado." : "Resumen devuelto a pendiente.")
    cargarResumenes()
})

document.getElementById("btnGenerar").addEventListener("click", async function () {
    limpiarMensajes()
    const periodo = periodoElegido()
    if (!periodo || !confirm(`¿Generar los resúmenes de ${nombrePeriodo(periodo)} desde la asistencia? Los pendientes se actualizan; los aprobados no cambian.`)) {
        return
    }
    this.disabled = true
    const resultado = await llamarApi("/api/resumenes-asistencia/generar", { method: "POST", body: JSON.stringify({ periodo_id: periodo.id }) })
    this.disabled = false
    if (resultado.status !== 200 && resultado.status !== 201) {
        mensaje("error", resultado.datos?.error ?? "No se pudo generar")
        return
    }
    const resultados = Array.isArray(resultado.datos) ? resultado.datos : []
    const horas = resultados.reduce((suma, r) => suma + (Number(r.horas_extra) || 0), 0)
    // Término a mitad de un ciclo del 22 bis (paquete AB): horas sobre el promedio propuestas como horas extra.
    const conPromedio = resultados.filter((r) => r.promedio_22_bis?.horas > 0)
    const horasPromedio = conPromedio.reduce((suma, r) => suma + r.promedio_22_bis.horas, 0)
    mensaje("info", `Resúmenes generados para ${resultados.length} trabajador(es).${horas > 0 ? ` Se propusieron ${horas} horas extra como variables pendientes: revísalas en Variables.` : ""}` +
        (horasPromedio > 0 ? ` De ellas, ${horasPromedio} h son de ${conPromedio.length} término(s) a mitad de un ciclo en promedio (art. 22 bis): las horas sobre el promedio del ciclo se pagan como horas extra al 50 %.` : ""))
    // Los avisos se juntan en un solo mensaje (cada mensaje reemplaza al anterior).
    const errores = []
    // El libro cambió después de aprobar: horas extra reemplazadas y resúmenes aprobados que ya no coinciden.
    const reemplazadas = resultados.filter((r) => r.horas_extra_reemplazadas)
    if (reemplazadas.length > 0) {
        errores.push(`El libro de asistencia cambió después de aprobar las horas extra de ${reemplazadas.length} trabajador(es) (${reemplazadas.map((r) => r.horas_extra_reemplazadas).join(" · ")}). La propuesta se reemplazó por la del libro y quedó pendiente: apruébala en Variables y vuelve a calcular.`)
    }
    const desactualizados = resultados.filter((r) => r.resumen_desactualizado)
    if (desactualizados.length > 0) {
        const nombre = (r) => filas.find((f) => f.trabajador.id === r.trabajador_id)?.trabajador.nombre ?? `Trabajador ${r.trabajador_id}`
        errores.push(`${desactualizados.length} resumen(es) aprobado(s) ya no coinciden con el libro de asistencia: ${desactualizados.map((r) => `${nombre(r)} (${textoDiferencias(r.diferencias_libro)})`).join(" · ")}. Para tomar el libro: Desaprobar el resumen, «Generar desde la asistencia» y aprobar. Están marcados en la tabla (filtro «Libro: No coincide con el libro»).`)
    }
    for (const r of resultados) {
        for (const aviso of r.promedio_22_bis?.avisos ?? []) {
            errores.push(`${filas.find((f) => f.trabajador.id === r.trabajador_id)?.trabajador.nombre ?? "Trabajador " + r.trabajador_id}: ${aviso}.`)
        }
    }
    if (errores.length > 0) {
        mensaje("error", errores.join(" "))
    }
    await cargarResumenes()
    // Paquete CH: si hay aprobados que no coinciden, la tabla queda filtrada en ellos.
    if (desactualizados.length > 0) {
        const filtro = document.querySelector('#tablaResumenes .tabla-filtro[data-filtro="1"]')
        if (filtro) {
            filtro.value = "no_coincide"
            filtro.dispatchEvent(new Event("change"))
        }
    }
})

document.getElementById("btnAprobarTodos").addEventListener("click", async function () {
    limpiarMensajes()
    const pendientes = filas.filter((f) => f.estado === "pendiente")
    const sinResumen = filas.filter((f) => f.estado === "sin_resumen")
    if (pendientes.length === 0) {
        mensaje("info", sinResumen.length ? `No hay resúmenes pendientes. Faltan ${sinResumen.length} trabajador(es) sin resumen: créalos o usa "Generar".` : "No hay resúmenes pendientes.")
        return
    }
    if (!confirm(`¿Aprobar ${pendientes.length} resumen(es) pendiente(s)?`)) {
        return
    }
    const { hechos, errores } = await enLote(pendientes,
        (f) => llamarApi(`/api/resumenes-asistencia/${f.resumen.id}/aprobar`, { method: "PATCH" }),
        (f) => f.trabajador.nombre)
    mensaje("info", `Se aprobaron ${hechos} resumen(es).${sinResumen.length ? ` Faltan ${sinResumen.length} trabajador(es) sin resumen.` : ""}`)
    if (errores.length) {
        mensaje("error", "No se pudieron aprobar:")
        mostrarProblemasConNombre(errores)
    }
    cargarResumenes()
})

selectorPeriodo.addEventListener("change", () => { limpiarMensajes(); cargarResumenes() })

document.addEventListener("empresa-lista", async function () {
    limpiarMensajes()
    datosTrabajadores = (await trabajadoresDeLaEmpresa()) ?? datosTrabajadores
    periodos = await llenarSelectorPeriodos(selectorPeriodo)
    cargarResumenes()
})
