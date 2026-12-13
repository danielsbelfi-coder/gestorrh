requiereLogin()

// Turnos de conducción del art. 25 (paquete V): tipos de espera de la empresa, turnos del mes y su resumen.
const campoMes = document.getElementById("mes")
const selectorTrabajador = document.getElementById("trabajador")
let tipos = []
let tipoEnEdicion = null
let turnoEnEdicion = null
let datosMes = null
// Paquete AU: se puede llegar con ?trabajador_id=&mes=AAAA-MM&revisar=1 (desde un aviso de la liquidación).
const parametros = new URLSearchParams(location.search)
let trabajadorPedido = parametros.get("trabajador_id")

const CLASES = { terminal: "Terminal", cruce: "Cruce", aduana: "Aduana", mantencion: "Mantención", retraso_operativo: "Retraso operativo", descanso_bordo: "Descanso a bordo", descanso_tierra: "Descanso en tierra", otro: "Otro" }

function horas(minutos) {
    if (Number(minutos) < 0) {
        return `−${horas(-Number(minutos))}`
    }
    const m = Math.round(Number(minutos) || 0)
    const h = Math.floor(m / 60)
    const resto = m % 60
    return resto ? `${h} h ${resto} min` : `${h} h`
}

function horaDe(minutosDelDia) {
    const m = ((minutosDelDia % 1440) + 1440) % 1440
    return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`
}

function mesActual() {
    const hoy = hoyIso()
    return hoy.slice(0, 7)
}

function anioMes() {
    const [anio, mes] = campoMes.value.split("-").map(Number)
    return { anio, mes }
}

// ---------- Tipos de espera ----------

function textoPago(t) {
    if (t.imputable) {
        return "Es jornada"
    }
    if (t.compensacion === "descanso") {
        return `Compensa en descanso${t.minutos_sin_pago ? ` desde el minuto ${t.minutos_sin_pago + 1}` : ""}`
    }
    if (t.pago === "por_hora") {
        return `${pesos(t.valor)} por hora${t.minutos_sin_pago ? ` desde el minuto ${t.minutos_sin_pago + 1}` : ""}${t.redondeo_minutos > 1 ? ` · fracción de ${t.redondeo_minutos} min` : ""}`
    }
    if (t.pago === "monto_fijo") {
        return `${pesos(t.valor)} por espera${t.minutos_sin_pago ? ` de más de ${t.minutos_sin_pago} min` : ""}`
    }
    return "No se paga (se registra)"
}

function dibujarTipos() {
    document.getElementById("tablaTipos").innerHTML = `<div class="tabla-marco"><table>
        <thead><tr><th>Nombre</th><th>Clase</th><th>¿Jornada?</th><th>Pago o compensación</th><th>Estado</th><th></th></tr></thead>
        <tbody>${tipos.map((t) => `<tr>
            <td>${escaparHtml(t.nombre)}</td><td>${escaparHtml(CLASES[t.clase] ?? t.clase)}</td>
            <td>${t.imputable ? "Sí" : "No"}</td><td>${escaparHtml(textoPago(t))}</td>
            <td>${t.activo ? "Activo" : "Inactivo"}</td>
            <td><button type="button" class="chico secundario" data-editar-tipo="${t.id}">Editar</button>
                <button type="button" class="chico secundario" data-activo-tipo="${t.id}">${t.activo ? "Desactivar" : "Reactivar"}</button></td>
        </tr>`).join("")}</tbody></table></div>`
}

function aplicarImputable() {
    const imputable = document.getElementById("tipoImputable").value === "true"
    document.querySelectorAll("[data-no-imputable]").forEach((el) => { el.hidden = imputable })
}
document.getElementById("tipoImputable").addEventListener("change", aplicarImputable)

function salirDeTipo() {
    tipoEnEdicion = null
    document.getElementById("formTipo").reset()
    document.getElementById("guardarTipo").textContent = "Agregar tipo"
    document.getElementById("cancelarTipo").hidden = true
    aplicarImputable()
}
document.getElementById("cancelarTipo").addEventListener("click", salirDeTipo)

async function cargarTipos() {
    const r = await llamarApi(`/api/tipos-espera?empresa_id=${empresaActual()}`)
    if (r.status !== 200) {
        mensaje("error", r.datos?.error ?? "No se pudieron cargar los tipos de espera")
        return
    }
    tipos = r.datos
    dibujarTipos()
    dibujarPausas(leerPausas())
}

document.getElementById("formTipo").addEventListener("submit", async function (evento) {
    evento.preventDefault()
    limpiarMensajes()
    const cuerpo = {
        nombre: document.getElementById("tipoNombre").value.trim(),
        clase: document.getElementById("tipoClase").value,
        imputable: document.getElementById("tipoImputable").value === "true",
        pago: document.getElementById("tipoPago").value,
        valor: Number(document.getElementById("tipoValor").value || 0),
        minutos_sin_pago: Number(document.getElementById("tipoSinPago").value || 0),
        redondeo_minutos: Number(document.getElementById("tipoRedondeo").value),
        compensacion: document.getElementById("tipoCompensacion").value
    }
    const r = tipoEnEdicion
        ? await llamarApi(`/api/tipos-espera/${tipoEnEdicion.id}`, { method: "PATCH", body: JSON.stringify(cuerpo) })
        : await llamarApi("/api/tipos-espera", { method: "POST", body: JSON.stringify({ ...cuerpo, empresa_id: empresaActual() }) })
    if (r.status !== 200 && r.status !== 201) {
        mensaje("error", r.datos?.error ?? "No se pudo guardar el tipo de espera")
        return
    }
    mensaje("info", tipoEnEdicion ? "Tipo de espera actualizado." : "Tipo de espera agregado.")
    salirDeTipo()
    await cargarTipos()
    cargarMes()
})

document.getElementById("tablaTipos").addEventListener("click", async function (evento) {
    const editar = evento.target.closest("[data-editar-tipo]")?.dataset.editarTipo
    if (editar) {
        tipoEnEdicion = tipos.find((t) => String(t.id) === editar)
        document.getElementById("tipoNombre").value = tipoEnEdicion.nombre
        document.getElementById("tipoClase").value = tipoEnEdicion.clase
        document.getElementById("tipoImputable").value = String(tipoEnEdicion.imputable)
        document.getElementById("tipoPago").value = tipoEnEdicion.pago
        document.getElementById("tipoValor").value = tipoEnEdicion.valor
        document.getElementById("tipoSinPago").value = tipoEnEdicion.minutos_sin_pago
        document.getElementById("tipoRedondeo").value = String(tipoEnEdicion.redondeo_minutos)
        document.getElementById("tipoCompensacion").value = tipoEnEdicion.compensacion
        document.getElementById("guardarTipo").textContent = "Guardar cambios"
        document.getElementById("cancelarTipo").hidden = false
        aplicarImputable()
        return
    }
    const activo = evento.target.closest("[data-activo-tipo]")?.dataset.activoTipo
    if (activo) {
        const tipo = tipos.find((t) => String(t.id) === activo)
        const r = await llamarApi(`/api/tipos-espera/${tipo.id}`, { method: "PATCH", body: JSON.stringify({ activo: !tipo.activo }) })
        if (r.status !== 200) {
            mensaje("error", r.datos?.error ?? "No se pudo cambiar el estado")
            return
        }
        cargarTipos()
    }
})

// ---------- Trabajadores y mes ----------

async function cargarTrabajadores() {
    const { anio, mes } = anioMes()
    const r = await llamarApi(`/api/turnos-conduccion/trabajadores?empresa_id=${empresaActual()}&anio=${anio}&mes=${mes}`)
    const lista = r.status === 200 ? r.datos : []
    const elegido = trabajadorPedido ?? selectorTrabajador.value
    trabajadorPedido = null
    selectorTrabajador.innerHTML = lista.length
        ? lista.map((t) => `<option value="${t.id}">${escaparHtml(`${t.nombre} · ${t.rut}${t.por_revisar ? ` · ⚠ ${t.por_revisar} por revisar` : ""}`)}</option>`).join("")
        : `<option value="">Nadie tiene jornada del art. 25 este mes</option>`
    if (lista.some((t) => String(t.id) === String(elegido))) {
        selectorTrabajador.value = String(elegido)
    }
    // Paquete AU: lista de quienes tienen turnos por revisar, para ir directo a ellos.
    const conProblemas = lista.filter((t) => t.por_revisar > 0)
    document.getElementById("porRevisar").hidden = conProblemas.length === 0
    document.getElementById("listaPorRevisar").innerHTML = conProblemas.map((t) => {
        const partes = [t.con_errores ? `${t.con_errores} con error` : "", t.pendientes ? `${t.pendientes} sin aprobar` : ""].filter(Boolean).join(", ")
        return `<button type="button" class="chico secundario" data-revisar="${t.id}">${escaparHtml(`${t.nombre}: ${partes}`)}</button>`
    }).join("")
    cargarMes()
}

async function cargarMes() {
    const id = selectorTrabajador.value
    const visible = Boolean(id)
    for (const elemento of ["resumenTurnos", "panelCompensatorio", "panelTurno", "contenedorTurnos", "aprobarMes"]) {
        document.getElementById(elemento).hidden = !visible
    }
    if (!visible) {
        return
    }
    const { anio, mes } = anioMes()
    const r = await llamarApi(`/api/turnos-conduccion?trabajador_id=${id}&anio=${anio}&mes=${mes}`)
    if (r.status !== 200) {
        mensaje("error", r.datos?.error ?? "No se pudieron cargar los turnos")
        return
    }
    datosMes = r.datos
    dibujarMes()
}

function dibujarMes() {
    const { resumen, jornada, topeHoras, turnos } = datosMes
    const sobre = resumen.minutosSobreTope
    const tarjetas = [
        ["Jornada aprobada", horas(resumen.minutosJornada), ""],
        ["Tope del mes", `${String(topeHoras).replace(".", ",")} h`, ""],
        ["Sobre el tope", horas(sobre), sobre > 0 ? "advertencia" : ""],
        ["Pago de esperas", pesos(resumen.montoEsperas), ""],
        ["Tiempo compensatorio", horas(resumen.minutosCompensatorios), ""],
        ["Turnos", `${resumen.aprobados} aprobados · ${resumen.pendientes} pendientes`, resumen.pendientes ? "advertencia" : ""],
        ["Alertas del art. 25", String(resumen.alertas), resumen.alertas ? "peligro" : ""]
    ]
    document.getElementById("totales").innerHTML = tarjetas.map(([titulo, valor, clase]) => `
        <div class="libro-total ${clase}"><span>${escaparHtml(titulo)}</span><strong>${escaparHtml(valor)}</strong></div>`).join("")
    document.getElementById("infoJornada").textContent = jornada
        ? `Jornada: ${jornada.nombre} (${Number(jornada.horas_mensuales)} horas mensuales). Si el contrato entra o termina en el mes, el tope es proporcional a los días pagados sobre 30, como el sueldo. Para la liquidación: en Resumen de asistencia, «Generar desde la asistencia» propone las horas sobre el tope como horas extra al 50 % y el pago de esperas como «Tiempo de espera»; apruébalos y calcula.`
        : "El trabajador no tiene jornada del art. 25 en este mes."
    document.getElementById("tablaEsperas").innerHTML = resumen.esperas.length
        ? `<div class="tabla-marco"><table><thead><tr><th>Espera o descanso</th><th>¿Jornada?</th><th class="numero">Veces</th><th class="numero">Tiempo</th><th class="numero">Pagable</th><th class="numero">Monto</th><th class="numero">Compensatorio</th></tr></thead><tbody>
            ${resumen.esperas.map((e) => `<tr><td>${escaparHtml(e.tipo)}</td><td>${e.imputable ? "Sí" : "No"}</td><td class="numero">${e.cantidad}</td><td class="numero">${horas(e.minutos)}</td><td class="numero">${horas(e.pagables)}</td><td class="numero">${pesos(e.monto)}</td><td class="numero">${horas(e.compensatorios)}</td></tr>`).join("")}
            </tbody></table></div>`
        : ""

    const soloRevisar = document.getElementById("soloRevisar").checked
    const visibles = soloRevisar ? turnos.filter((t) => t.estado_aprobacion !== "aprobado" || t.calculo.errores.length > 0) : turnos
    document.getElementById("filasTurnos").innerHTML = visibles.length
        ? visibles.map((t) => {
            const c = t.calculo
            const pausas = c.pausas.filter((p) => !p.imputable)
            const avisos = [...c.errores.map((e) => `<li class="error">${escaparHtml(e)}</li>`), ...c.alertas.map((a) => `<li class="aviso">${escaparHtml(a)}</li>`)].join("")
            return `<tr>
                <td>${escaparHtml(fechaCorta(t.fecha))}</td>
                <td>${escaparHtml(t.servicio ?? "")}</td>
                <td>${escaparHtml(`${t.hora_inicio} – ${t.hora_fin}${c.fin !== null && c.fin >= 1440 ? " (día sig.)" : ""}`)}</td>
                <td class="numero">${escaparHtml(horas(c.minutosJornada))}</td>
                <td>${c.pausas.map((p) => escaparHtml(`${p.tipo} ${horaDe(p.inicio)}–${horaDe(p.fin)}${p.imputable ? " (jornada)" : ""}`)).join("<br>") || "—"}${pausas.length ? `<br><span class="texto-suave">${escaparHtml(horas(c.minutosNoImputables))} fuera de la jornada</span>` : ""}</td>
                <td class="numero">${c.monto ? escaparHtml(pesos(c.monto)) : "—"}</td>
                <td>${t.estado_aprobacion === "aprobado" ? "Aprobado" : "Pendiente"}</td>
                <td>${avisos ? `<ul class="problemas-jornada">${avisos}</ul>` : ""}</td>
                <td><button type="button" class="chico secundario" data-editar="${t.id}">Editar</button>
                    ${t.estado_aprobacion !== "aprobado" ? `<button type="button" class="chico" data-aprobar="${t.id}">Aprobar</button>` : ""}
                    <button type="button" class="chico secundario" data-eliminar="${t.id}">Eliminar</button></td>
            </tr>`
        }).join("")
        : `<tr><td colspan="9" class="texto-suave">${soloRevisar && turnos.length ? "No hay turnos por revisar en el mes." : "Sin turnos registrados en el mes."}</td></tr>`
    if (!document.getElementById("diasRepetir").hidden) {
        dibujarCalendario()
    }
    dibujarCompensatorio()
}

// ---------- Tiempo compensatorio (paquete AC) ----------

function dibujarCompensatorio() {
    const c = datosMes.compensatorio
    if (!c) {
        return
    }
    const tarjetas = [
        ["Saldo al inicio del mes", horas(c.saldoInicial), ""],
        ["Ganado en el mes", horas(c.ganado), ""],
        ["Descanso otorgado", horas(c.usado), ""],
        ["Saldo al cierre del mes", horas(c.saldoFinal), c.saldoFinal < 0 ? "peligro" : ""],
        ["Descanso por aprobar", horas(c.pendientes), c.pendientes ? "advertencia" : ""]
    ]
    document.getElementById("totalesCompensatorio").innerHTML = tarjetas.map(([titulo, valor, clase]) => `
        <div class="libro-total ${clase}"><span>${escaparHtml(titulo)}</span><strong>${escaparHtml(valor)}</strong></div>`).join("")
    document.getElementById("avisosCompensatorio").innerHTML = (c.avisos ?? []).map((a) => `<li class="aviso">${escaparHtml(a)}</li>`).join("")
    document.getElementById("filasDescansos").innerHTML = c.descansos.length
        ? c.descansos.map((d) => `<tr>
            <td>${escaparHtml(fechaCorta(d.fecha))}</td>
            <td class="numero">${escaparHtml(horas(d.minutos))}</td>
            <td>${escaparHtml(d.observaciones ?? "")}</td>
            <td>${d.estado_aprobacion === "aprobado" ? "Aprobado" : "Pendiente"}</td>
            <td>${d.estado_aprobacion !== "aprobado" ? `<button type="button" class="chico" data-aprobar-descanso="${d.id}">Aprobar</button>` : ""}
                <button type="button" class="chico secundario" data-eliminar-descanso="${d.id}">Eliminar</button></td>
        </tr>`).join("")
        : `<tr><td colspan="5" class="texto-suave">Sin descansos compensatorios en el mes.</td></tr>`
}

document.getElementById("formDescanso").addEventListener("submit", async function (evento) {
    evento.preventDefault()
    limpiarMensajes()
    const r = await llamarApi("/api/turnos-conduccion/descansos", {
        method: "POST",
        body: JSON.stringify({
            trabajador_id: Number(selectorTrabajador.value),
            fecha: document.getElementById("descansoFecha").value,
            horas: document.getElementById("descansoHoras").value,
            observaciones: document.getElementById("descansoObs").value
        })
    })
    if (r.status !== 201) {
        mensaje("error", r.datos?.error ?? "No se pudo registrar el descanso")
        return
    }
    mensaje("info", "Descanso registrado (pendiente de aprobación).")
    this.reset()
    cargarMes()
})

document.getElementById("filasDescansos").addEventListener("click", async function (evento) {
    const aprobar = evento.target.closest("[data-aprobar-descanso]")?.dataset.aprobarDescanso
    const eliminar = evento.target.closest("[data-eliminar-descanso]")?.dataset.eliminarDescanso
    if (!aprobar && !eliminar) {
        return
    }
    limpiarMensajes()
    if (eliminar && !confirm("¿Eliminar este descanso compensatorio?")) {
        return
    }
    const r = aprobar
        ? await llamarApi(`/api/turnos-conduccion/descansos/${aprobar}/aprobar`, { method: "PATCH" })
        : await llamarApi(`/api/turnos-conduccion/descansos/${eliminar}`, { method: "DELETE" })
    if (r.status !== 200 && r.status !== 204) {
        mensaje("error", r.datos?.error ?? "No se pudo completar la acción")
        return
    }
    cargarMes()
})

// ---------- Formulario de turno ----------

function opcionesTipo(seleccionado) {
    return tipos.filter((t) => t.activo || String(t.id) === String(seleccionado))
        .map((t) => `<option value="${t.id}"${String(t.id) === String(seleccionado) ? " selected" : ""}>${escaparHtml(t.nombre)}${t.imputable ? " (jornada)" : ""}</option>`).join("")
}

function dibujarPausas(pausas) {
    document.getElementById("filasPausas").innerHTML = pausas.map((p) => `<tr>
        <td><select class="pausa-tipo">${opcionesTipo(p.tipo_espera_id)}</select></td>
        <td><input type="time" class="pausa-inicio" value="${escaparHtml(p.inicio ?? "")}"></td>
        <td><input type="time" class="pausa-fin" value="${escaparHtml(p.fin ?? "")}"></td>
        <td><input type="text" class="pausa-lugar" maxlength="120" value="${escaparHtml(p.lugar ?? "")}"></td>
        <td><input type="text" class="pausa-causa" maxlength="200" value="${escaparHtml(p.causa ?? "")}"></td>
        <td><button type="button" class="chico secundario" data-quitar>Quitar</button></td>
    </tr>`).join("")
}

function leerPausas() {
    return [...document.querySelectorAll("#filasPausas tr")].map((fila) => ({
        tipo_espera_id: Number(fila.querySelector(".pausa-tipo").value),
        inicio: fila.querySelector(".pausa-inicio").value,
        fin: fila.querySelector(".pausa-fin").value,
        lugar: fila.querySelector(".pausa-lugar").value,
        causa: fila.querySelector(".pausa-causa").value
    }))
}

document.getElementById("agregarPausa").addEventListener("click", () => dibujarPausas([...leerPausas(), { tipo_espera_id: tipos.find((t) => t.activo)?.id }]))
document.getElementById("filasPausas").addEventListener("click", function (evento) {
    if (evento.target.closest("[data-quitar]")) {
        evento.target.closest("tr").remove()
    }
})

// «Hasta» (paquete Z): el mismo turno en los días marcados en un calendario del rango (solo al registrar, no al
// editar). Por defecto se marcan todos; los botones y la letra de cada columna ayudan con los patrones habituales.
const MAXIMO_DIAS_RANGO = 31
let seleccion = new Set()
let rangoActual = ""

function isoMas(fecha, dias) {
    const d = new Date(`${fecha}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + dias)
    return d.toISOString().slice(0, 10)
}

function diaSemanaDe(fecha) {
    return ((new Date(`${fecha}T00:00:00Z`).getUTCDay() + 6) % 7) + 1
}

// Fechas del rango (vacío si no hay rango válido o pasa del máximo).
function fechasDelRango() {
    const desde = document.getElementById("turnoFecha").value
    const hasta = document.getElementById("turnoHasta").value
    if (!desde || !hasta || hasta < desde) {
        return []
    }
    const fechas = []
    for (let f = desde; f <= hasta && fechas.length <= MAXIMO_DIAS_RANGO; f = isoMas(f, 1)) {
        fechas.push(f)
    }
    return fechas
}

function fechasConTurno() {
    return new Set((datosMes?.turnos ?? []).map((t) => String(t.fecha).slice(0, 10)))
}

function dibujarCalendario() {
    const fechas = fechasDelRango()
    const contenedor = document.getElementById("calendarioTurnos")
    if (fechas.length === 0 || fechas.length > MAXIMO_DIAS_RANGO) {
        contenedor.innerHTML = fechas.length > MAXIMO_DIAS_RANGO ? `<p class="error">El rango puede tener hasta ${MAXIMO_DIAS_RANGO} días.</p>` : ""
        return
    }
    const enRango = new Set(fechas)
    const conTurno = fechasConTurno()
    const meses = [...new Set(fechas.map((f) => f.slice(0, 7)))]
    const NOMBRES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]
    contenedor.innerHTML = meses.map((mes) => {
        const [anio, m] = mes.split("-").map(Number)
        const primero = `${mes}-01`
        const ultimoDia = new Date(Date.UTC(anio, m, 0)).getUTCDate()
        const celdas = Array.from({ length: diaSemanaDe(primero) - 1 }, () => "<td></td>")
        for (let dia = 1; dia <= ultimoDia; dia++) {
            const fecha = `${mes}-${String(dia).padStart(2, "0")}`
            if (!enRango.has(fecha)) {
                celdas.push(`<td><span class="dia-fuera">${dia}</span></td>`)
                continue
            }
            const clases = ["dia-calendario", seleccion.has(fecha) ? "elegido" : "", conTurno.has(fecha) ? "con-turno" : ""].join(" ")
            const titulo = `${fechaCorta(fecha)}${conTurno.has(fecha) ? " · ya tiene un turno" : ""}`
            celdas.push(`<td><button type="button" class="${clases}" data-fecha="${fecha}" aria-pressed="${seleccion.has(fecha)}" title="${escaparHtml(titulo)}">${dia}</button></td>`)
        }
        const filas = []
        for (let i = 0; i < celdas.length; i += 7) {
            filas.push(`<tr>${celdas.slice(i, i + 7).join("")}</tr>`)
        }
        const cabecera = ["L", "M", "M", "J", "V", "S", "D"].map((letra, i) => `<th><button type="button" data-columna="${i + 1}" title="Marcar o desmarcar ese día de la semana">${letra}</button></th>`).join("")
        return `<table class="calendario-turno"><caption>${NOMBRES[m - 1]} ${anio}</caption><thead><tr>${cabecera}</tr></thead><tbody>${filas.join("")}</tbody></table>`
    }).join("")
}

function actualizarRepetir() {
    const conRango = !turnoEnEdicion && Boolean(document.getElementById("turnoHasta").value)
    document.getElementById("diasRepetir").hidden = !conRango
    const fechas = fechasDelRango()
    const clave = fechas.length ? `${fechas[0]}|${fechas[fechas.length - 1]}` : ""
    if (clave !== rangoActual) {
        // Rango nuevo: se marcan todos sus días.
        rangoActual = clave
        seleccion = new Set(fechas.length <= MAXIMO_DIAS_RANGO ? fechas : [])
    }
    if (conRango) {
        dibujarCalendario()
    }
    document.getElementById("resumenRepetir").textContent = conRango ? `${seleccion.size} turno(s) a registrar` : ""
    document.getElementById("guardarTurno").textContent = turnoEnEdicion ? "Guardar cambios" : conRango ? "Registrar turnos" : "Registrar turno"
}
document.getElementById("turnoFecha").addEventListener("change", actualizarRepetir)
document.getElementById("turnoHasta").addEventListener("change", actualizarRepetir)

document.getElementById("diasRepetir").addEventListener("click", function (evento) {
    const dia = evento.target.closest("[data-fecha]")?.dataset.fecha
    const columna = evento.target.closest("[data-columna]")?.dataset.columna
    const accion = evento.target.closest("[data-seleccion]")?.dataset.seleccion
    const fechas = fechasDelRango()
    if (dia) {
        seleccion.has(dia) ? seleccion.delete(dia) : seleccion.add(dia)
    } else if (columna) {
        const deLaColumna = fechas.filter((f) => diaSemanaDe(f) === Number(columna))
        const todas = deLaColumna.every((f) => seleccion.has(f))
        deLaColumna.forEach((f) => (todas ? seleccion.delete(f) : seleccion.add(f)))
    } else if (accion) {
        seleccion = new Set(accion === "todos" ? fechas : accion === "habiles" ? fechas.filter((f) => diaSemanaDe(f) <= 5) : [])
    } else {
        return
    }
    actualizarRepetir()
})

function salirDeTurno() {
    turnoEnEdicion = null
    document.getElementById("formTurno").reset()
    dibujarPausas([])
    document.getElementById("problemasTurno").innerHTML = ""
    document.getElementById("tituloTurno").textContent = "＋ Registrar turno"
    document.getElementById("guardarTurno").textContent = "Registrar turno"
    document.getElementById("cancelarTurno").hidden = true
    document.querySelectorAll("[data-solo-alta]").forEach((el) => { el.hidden = false })
    rangoActual = ""
    actualizarRepetir()
}
document.getElementById("cancelarTurno").addEventListener("click", () => { salirDeTurno(); document.getElementById("panelTurno").removeAttribute("open") })

document.getElementById("formTurno").addEventListener("submit", async function (evento) {
    evento.preventDefault()
    limpiarMensajes()
    const cuerpo = {
        trabajador_id: Number(selectorTrabajador.value),
        fecha: document.getElementById("turnoFecha").value,
        hora_inicio: document.getElementById("turnoInicio").value,
        hora_fin: document.getElementById("turnoFin").value,
        servicio: document.getElementById("turnoServicio").value,
        observaciones: document.getElementById("turnoObs").value,
        pausas: leerPausas()
    }
    const hasta = document.getElementById("turnoHasta").value
    if (!turnoEnEdicion && hasta) {
        const fechas = [...seleccion].sort()
        if (fechas.length === 0) {
            document.getElementById("problemasTurno").innerHTML = `<li class="error">Marca en el calendario al menos un día (revisa también las fechas desde y hasta)</li>`
            return
        }
        const { fecha, ...resto } = cuerpo
        const r = await llamarApi("/api/turnos-conduccion/lote", { method: "POST", body: JSON.stringify({ ...resto, desde: fecha, hasta, fechas }) })
        if (r.status !== 201) {
            document.getElementById("problemasTurno").innerHTML = `<li class="error">${escaparHtml(r.datos?.error ?? "No se pudieron registrar los turnos")}</li>`
            return
        }
        const { creados, omitidos } = r.datos
        const alertas = creados.filter((c) => c.alertas.length > 0).length
        mensaje(omitidos.length ? "error" : "info", [
            `${creados.length} turno(s) registrado(s) (pendientes de aprobación)${alertas ? `, ${alertas} con alertas del art. 25` : ""}.`,
            ...omitidos.map((o) => `${fechaCorta(o.fecha)}: no se registró — ${o.motivo}.`)
        ].join(" "))
        salirDeTurno()
        cargarMes()
        return
    }
    const r = turnoEnEdicion
        ? await llamarApi(`/api/turnos-conduccion/${turnoEnEdicion.id}`, { method: "PATCH", body: JSON.stringify(cuerpo) })
        : await llamarApi("/api/turnos-conduccion", { method: "POST", body: JSON.stringify(cuerpo) })
    if (r.status !== 200 && r.status !== 201) {
        document.getElementById("problemasTurno").innerHTML = `<li class="error">${escaparHtml(r.datos?.error ?? "No se pudo guardar el turno")}</li>`
        return
    }
    const alertas = r.datos.alertas ?? []
    mensaje("info", [turnoEnEdicion ? "Turno actualizado (queda pendiente de aprobación)." : "Turno registrado (pendiente de aprobación).", ...alertas].join(" "))
    salirDeTurno()
    cargarMes()
})

document.getElementById("filasTurnos").addEventListener("click", async function (evento) {
    const editar = evento.target.closest("[data-editar]")?.dataset.editar
    if (editar) {
        turnoEnEdicion = datosMes.turnos.find((t) => String(t.id) === editar)
        document.getElementById("turnoFecha").value = turnoEnEdicion.fecha
        document.getElementById("turnoInicio").value = turnoEnEdicion.hora_inicio
        document.getElementById("turnoFin").value = turnoEnEdicion.hora_fin
        document.getElementById("turnoServicio").value = turnoEnEdicion.servicio ?? ""
        document.getElementById("turnoObs").value = turnoEnEdicion.observaciones ?? ""
        dibujarPausas(turnoEnEdicion.pausas ?? [])
        document.getElementById("tituloTurno").textContent = `Editar turno del ${fechaCorta(turnoEnEdicion.fecha)}`
        document.getElementById("guardarTurno").textContent = "Guardar cambios"
        document.getElementById("cancelarTurno").hidden = false
        document.getElementById("turnoHasta").value = ""
        document.querySelectorAll("[data-solo-alta]").forEach((el) => { el.hidden = true })
        actualizarRepetir()
        document.getElementById("panelTurno").open = true
        document.getElementById("panelTurno").scrollIntoView({ behavior: "smooth", block: "start" })
        return
    }
    const aprobar = evento.target.closest("[data-aprobar]")?.dataset.aprobar
    const eliminar = evento.target.closest("[data-eliminar]")?.dataset.eliminar
    if (!aprobar && !eliminar) {
        return
    }
    limpiarMensajes()
    if (eliminar && !confirm("¿Eliminar este turno?")) {
        return
    }
    const r = aprobar
        ? await llamarApi(`/api/turnos-conduccion/${aprobar}/aprobar`, { method: "PATCH" })
        : await llamarApi(`/api/turnos-conduccion/${eliminar}`, { method: "DELETE" })
    if (r.status !== 200 && r.status !== 204) {
        mensaje("error", r.datos?.error ?? "No se pudo completar la acción")
        return
    }
    cargarMes()
})

document.getElementById("aprobarMes").addEventListener("click", async function () {
    limpiarMensajes()
    const { anio, mes } = anioMes()
    const r = await llamarApi("/api/turnos-conduccion/aprobar-mes", { method: "POST", body: JSON.stringify({ trabajador_id: Number(selectorTrabajador.value), anio, mes }) })
    if (r.status !== 200) {
        mensaje("error", r.datos?.error ?? "No se pudieron aprobar los turnos")
        return
    }
    mensaje("info", `${r.datos.aprobados} turno(s) aprobado(s). Los que tienen errores quedan pendientes.`)
    cargarMes()
})

// ---------- Mes ----------

function moverMes(delta) {
    const { anio, mes } = anioMes()
    const fecha = new Date(Date.UTC(anio, mes - 1 + delta, 1))
    campoMes.value = fecha.toISOString().slice(0, 7)
    cargarTrabajadores()
}
document.getElementById("mesAnterior").addEventListener("click", () => moverMes(-1))
document.getElementById("mesSiguiente").addEventListener("click", () => moverMes(1))
campoMes.addEventListener("change", cargarTrabajadores)
selectorTrabajador.addEventListener("change", () => { salirDeTurno(); cargarMes() })

document.getElementById("soloRevisar").addEventListener("change", () => { if (datosMes) dibujarMes() })
document.getElementById("listaPorRevisar").addEventListener("click", (evento) => {
    const id = evento.target.closest("[data-revisar]")?.dataset.revisar
    if (!id) {
        return
    }
    selectorTrabajador.value = id
    document.getElementById("soloRevisar").checked = true
    salirDeTurno()
    cargarMes().then(() => document.getElementById("contenedorTurnos").scrollIntoView({ behavior: "smooth", block: "start" }))
})

campoMes.value = /^\d{4}-\d{2}$/.test(parametros.get("mes") ?? "") ? parametros.get("mes") : mesActual()
document.getElementById("soloRevisar").checked = parametros.get("revisar") === "1"
aplicarImputable()
document.addEventListener("empresa-lista", () => { limpiarMensajes(); salirDeTipo(); salirDeTurno(); cargarTipos(); cargarTrabajadores() })

// ---------- Paquete CQ: importar desde el GPS ----------

let archivoGps = null

function leerComoBase64(archivo) {
    return new Promise((resolver, rechazar) => {
        const lector = new FileReader()
        lector.onload = () => resolver(String(lector.result).split(",")[1] ?? "")
        lector.onerror = () => rechazar(new Error("No se pudo leer el archivo"))
        lector.readAsDataURL(archivo)
    })
}

const ESTADOS_GPS = {
    listo: ["Listo", "exito"],
    importado: ["Importado", "exito"],
    no_encontrado: ["RUT no encontrado", "peligro"],
    sin_art25: ["Sin jornada art. 25", "advertencia"],
    sin_registros: ["Sin registros", ""]
}

function detalleGps(c) {
    const lineas = [
        ...(c.motivo ? [c.motivo] : []),
        ...(c.omitidos ?? []).map((o) => `${fechaCorta(o.fecha)} ${o.hora_inicio}–${o.hora_fin}: ${o.motivo}`),
        ...c.avisos
    ]
    if (lineas.length === 0) return ""
    return `<details><summary>${lineas.length} detalle(s)</summary><ul class="lista-problemas">${lineas.map((l) => `<li>${escaparHtml(l)}</li>`).join("")}</ul></details>`
}

function dibujarGps(d) {
    const t = d.totales
    const mes = `${d.mes.slice(5, 7)}-${d.mes.slice(0, 4)}`
    const importado = d.confirmado
    const filas = d.conductores.map((c) => {
        const [texto, clase] = ESTADOS_GPS[c.estado] ?? [c.estado, ""]
        const resultado = importado && c.estado === "importado"
            ? `${c.aprobados} aprobado(s) · ${c.pendientes} por revisar${c.repetidos ? ` · ${c.repetidos} ya estaban` : ""}${c.omitidos.length ? ` · <span class="peligro">${c.omitidos.length} no se registraron</span>` : ""}`
            : c.estado === "listo"
                ? `${c.alertas ? `${c.alertas} con alertas` : "Sin alertas"}${c.no_permitidos ? ` · <span class="peligro">${c.no_permitidos} no se podrán registrar</span>` : ""}${c.ya_importados ? ` · ya hay ${c.ya_importados} del GPS` : ""}`
                : ""
        return `<tr>
            <td>${escaparHtml(c.nombre ?? "—")}<div class="nota">RUT ${escaparHtml(c.rut)}</div></td>
            <td><span class="insignia ${clase}">${escaparHtml(texto)}</span></td>
            <td class="numero">${c.turnos || ""}</td>
            <td class="numero">${c.horas ? c.horas.toLocaleString("es-CL") : ""}</td>
            <td>${resultado}${detalleGps(c)}</td>
        </tr>`
    }).join("")
    const resumen = importado
        ? `<p><strong>Importado ${mes}:</strong> ${t.aprobados} turno(s) aprobado(s) y ${t.pendientes} por revisar${t.repetidos ? `; ${t.repetidos} ya estaban aprobados` : ""}${t.omitidos ? `; ${t.omitidos} no se registraron (ver el detalle)` : ""}.</p>`
        : `<p><strong>Revisión ${mes}:</strong> ${t.conductores} conductor(es), ${t.turnos} turno(s), ${t.horas.toLocaleString("es-CL")} h${t.alertas ? ` · ${t.alertas} con alertas (quedarán por revisar)` : ""}${t.no_permitidos ? ` · ${t.no_permitidos} no se podrán registrar` : ""}.`
            + `${t.no_encontrados ? ` ${t.no_encontrados} RUT no encontrado(s).` : ""}${t.sin_art25 ? ` ${t.sin_art25} sin jornada del art. 25.` : ""}${t.sin_registros ? ` ${t.sin_registros} hoja(s) sin registros.` : ""} Todavía no se guardó nada.</p>`
            + (d.aprueba_jefatura ? "" : `<p class="texto-suave">Lo que importes quedará pendiente: lo aprueba la jefatura.</p>`)
    document.getElementById("resultadoGps").innerHTML = `${resumen}
        <div class="tabla-ancha"><table class="tabla-anexos">
            <thead><tr><th>Conductor</th><th>Estado</th><th>Turnos</th><th>Horas</th><th>${importado ? "Resultado" : "Revisión"}</th></tr></thead>
            <tbody>${filas}</tbody></table></div>
        ${!importado && t.turnos > 0 ? `<div class="acciones-grupo"><button type="button" id="importarGps">Importar ${t.turnos - (t.no_permitidos ?? 0)} turno(s)</button><button type="button" class="secundario" id="cancelarGps">Cancelar</button></div>` : ""}`
}

async function enviarGps(confirmar) {
    limpiarMensajes()
    const boton = document.getElementById(confirmar ? "importarGps" : "revisarGps")
    boton.disabled = true
    const textoAntes = boton.textContent
    boton.textContent = confirmar ? "Importando…" : "Revisando…"
    try {
        const r = await llamarApi("/api/turnos-conduccion/importar-gps", {
            method: "POST",
            body: JSON.stringify({ empresa_id: empresaActual(), nombre: archivoGps.nombre, contenido: archivoGps.contenido, confirmar })
        })
        if (r.status !== 200) {
            mensaje("error", r.datos?.error ?? "No se pudo leer el archivo del GPS")
            return
        }
        dibujarGps(r.datos)
        if (confirmar) {
            mensaje("info", "Turnos importados. Revisa los que quedaron por revisar en la lista de abajo.")
            const [anio, mes] = r.datos.mes.split("-")
            campoMes.value = `${anio}-${mes}`
            cargarTrabajadores()
        }
    } finally {
        if (document.body.contains(boton)) {
            boton.disabled = false
            boton.textContent = textoAntes
        }
    }
}

document.getElementById("formGps").addEventListener("submit", async (evento) => {
    evento.preventDefault()
    const archivo = document.getElementById("archivoGps").files[0]
    if (!archivo) return
    if (archivo.size > 8 * 1024 * 1024) {
        mensaje("error", "El archivo es demasiado grande (máximo 8 MB)")
        return
    }
    archivoGps = { nombre: archivo.name, contenido: await leerComoBase64(archivo) }
    await enviarGps(false)
})

document.getElementById("resultadoGps").addEventListener("click", (evento) => {
    if (evento.target.id === "importarGps") enviarGps(true)
    if (evento.target.id === "cancelarGps") {
        document.getElementById("resultadoGps").innerHTML = ""
        document.getElementById("formGps").reset()
        archivoGps = null
    }
})
