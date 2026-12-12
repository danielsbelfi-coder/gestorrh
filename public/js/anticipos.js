// Paquete BV: anticipos del mes por trabajador.
requiereLogin()

let datosAnticipos = null

function mesElegido() {
    const valor = document.getElementById("mes").value
    if (!valor) return null
    const [anio, mes] = valor.split("-").map(Number)
    return { anio, mes }
}

async function cargarAnticipos() {
    const elegido = mesElegido()
    if (!empresaActual() || !elegido) return
    limpiarMensajes()
    const resultado = await llamarApi(`/api/anticipos?empresa_id=${empresaActual()}&anio=${elegido.anio}&mes=${elegido.mes}`)
    const tabla = document.getElementById("tablaAnticipos")
    if (resultado.status !== 200) {
        datosAnticipos = null
        tabla.innerHTML = ""
        document.getElementById("resumenAnticipos").textContent = ""
        mensaje("error", resultado.datos?.error ?? "No se pudieron cargar los anticipos")
        return
    }
    datosAnticipos = resultado.datos
    const d = datosAnticipos
    const conRegistro = d.filas.filter((f) => f.registrado)
    document.getElementById("resumenAnticipos").innerHTML = `Corte: <strong>${escaparHtml(fechaCorta(d.fecha_corte))}</strong> (${d.dia_corte} días). Registrados: <strong>${conRegistro.length}</strong> por <strong>${pesos(d.total_registrado)}</strong>.${d.periodo_cerrado ? ' <span class="insignia peligro">Periodo cerrado</span>' : ""}`
    const bloqueado = d.periodo_cerrado ? "disabled" : ""
    tabla.innerHTML = d.filas.length === 0 ? '<p class="texto-suave">No hay trabajadores con relación en el mes hasta el corte.</p>' : `<table>
        <thead><tr><th>Trabajador</th><th>Centro de costo</th><th>Monto mensual</th><th>Días trabajados</th><th>Calculado</th><th>Anticipo del mes</th><th>Registrado</th></tr></thead>
        <tbody>${d.filas.map((f) => `<tr data-trabajador="${f.trabajador_id}">
            <td>${escaparHtml(f.nombre)}<br><span class="texto-suave">${escaparHtml(f.rut)}</span>${f.termino ? `<br><span class="insignia peligro">Terminó el ${escaparHtml(fechaCorta(f.termino))}: no lleva anticipo</span>` : ""}</td>
            <td>${escaparHtml(f.centro || "—")}</td>
            <td><input type="number" class="monto-mensual" min="0" step="1" value="${f.monto_mensual ?? ""}" placeholder="Sin fijo" ${bloqueado}></td>
            <td>${f.dias_trabajados} de ${f.dias_corte}${f.descuentos ? `<br><span class="texto-suave">menos ${escaparHtml(f.descuentos)}</span>` : ""}</td>
            <td class="calculado">${pesos(f.monto_calculado)}</td>
            <td><input type="number" class="monto-mes" min="0" step="1" value="${f.termino ? 0 : f.registrado?.manual ? f.registrado.monto : ""}" placeholder="${f.monto_calculado}" ${bloqueado} ${f.termino ? 'title="Al registrar se quita el anticipo"' : ""}></td>
            <td>${f.registrado ? `${pesos(f.registrado.monto)}${f.registrado.manual ? ' <span class="insignia info">a mano</span>' : ""}` : '<span class="texto-suave">—</span>'}</td>
        </tr>`).join("")}</tbody></table>`
    document.getElementById("btnRegistrar").disabled = d.periodo_cerrado || d.filas.length === 0
}

// Al cambiar el monto mensual, recalcula en pantalla (el servidor vuelve a calcular al registrar).
document.getElementById("tablaAnticipos").addEventListener("input", (evento) => {
    if (!evento.target.classList.contains("monto-mensual")) return
    const fila = evento.target.closest("tr")
    const datos = datosAnticipos.filas.find((f) => String(f.trabajador_id) === fila.dataset.trabajador)
    const mensual = Number(evento.target.value || 0)
    const calculado = datos.termino ? 0 : Math.round((mensual * datos.dias_trabajados) / datos.dias_corte)
    fila.querySelector(".calculado").textContent = pesos(calculado)
    fila.querySelector(".monto-mes").placeholder = String(calculado)
})

document.getElementById("btnRegistrar").addEventListener("click", async () => {
    const elegido = mesElegido()
    if (!datosAnticipos || !elegido) return
    limpiarMensajes()
    const filas = [...document.querySelectorAll("#tablaAnticipos tr[data-trabajador]")].map((tr) => {
        const mensual = tr.querySelector(".monto-mensual").value
        const delMes = tr.querySelector(".monto-mes").value
        return { trabajador_id: Number(tr.dataset.trabajador), monto_mensual: mensual === "" ? null : Number(mensual), ...(delMes === "" ? {} : { monto: Number(delMes) }) }
    })
    const resultado = await llamarApi("/api/anticipos", { method: "POST", body: JSON.stringify({ empresa_id: empresaActual(), anio: elegido.anio, mes: elegido.mes, filas }) })
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudieron registrar los anticipos")
        return
    }
    await cargarAnticipos()
    mensaje("info", `Anticipos registrados: ${resultado.datos.registrados} por ${pesos(resultado.datos.total)}${resultado.datos.quitados ? `; quitados: ${resultado.datos.quitados}` : ""}. Se descontarán en la liquidación del mes.`)
})

document.getElementById("btnNomina").addEventListener("click", async () => {
    const elegido = mesElegido()
    if (!elegido) return
    limpiarMensajes()
    const resultado = await llamarApi(`/api/anticipos/nomina-bancaria?empresa_id=${empresaActual()}&anio=${elegido.anio}&mes=${elegido.mes}`)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo generar la nómina")
        return
    }
    descargarNomina(`nomina-anticipos-${elegido.anio}-${String(elegido.mes).padStart(2, "0")}.csv`, resultado.datos)
})

document.getElementById("btnInforme").addEventListener("click", async () => {
    const elegido = mesElegido()
    if (!elegido) return
    limpiarMensajes()
    const resultado = await descargarArchivo(`/api/anticipos/informe.xlsx?empresa_id=${empresaActual()}&anio=${elegido.anio}&mes=${elegido.mes}`)
    if (resultado.status !== 200) mensaje("error", resultado.datos?.error ?? "No se pudo generar el informe")
})

// ---------- Paquete BW: carga masiva de montos mensuales ----------
let filasMontos = []

document.getElementById("btnPlantillaMontos").addEventListener("click", () => {
    if (!datosAnticipos) {
        mensaje("error", "Primero elige un mes con trabajadores.")
        return
    }
    const elegido = mesElegido()
    descargarCsv(`montos-anticipo-${elegido.anio}-${String(elegido.mes).padStart(2, "0")}.csv`, [
        ["rut", (f) => f.rut.split("-")[0]],
        ["dv", (f) => f.rut.split("-")[1]],
        ["nombre", (f) => f.nombre],
        ["monto_mensual", (f) => f.monto_mensual ?? ""]
    ], datosAnticipos.filas)
})

document.getElementById("archivoMontos").addEventListener("change", function () {
    document.getElementById("nombreArchivoMontos").textContent = this.files[0]?.name ?? "Ningún archivo elegido"
    document.getElementById("btnRevisarMontos").disabled = !this.files[0]
    document.getElementById("revisionMontos").hidden = true
})

async function enviarMontos(confirmar) {
    return await llamarApi("/api/anticipos/montos", { method: "POST", body: JSON.stringify({ empresa_id: empresaActual(), filas: filasMontos, confirmar }) })
}

function mostrarRevisionMontos(datos) {
    const panel = document.getElementById("revisionMontos")
    const boton = document.getElementById("btnConfirmarMontos")
    panel.hidden = false
    if (datos.errores.length > 0) {
        boton.hidden = true
        document.getElementById("resumenMontos").innerHTML = `<span class="insignia peligro">${datos.errores.length} fila(s) con errores</span> de ${datos.total}. Corrige la planilla y vuelve a subirla; no se cargó nada.`
        document.getElementById("tablaMontos").innerHTML = `<table><thead><tr><th>Fila</th><th>RUT</th><th>Errores</th></tr></thead><tbody>${datos.errores.map((e) => `<tr><td>${e.fila}</td><td>${escaparHtml(e.rut)}</td><td>${escaparHtml(e.motivos.join("; "))}</td></tr>`).join("")}</tbody></table>`
        return
    }
    boton.hidden = datos.cambios.length === 0
    boton.textContent = `Guardar ${datos.cambios.length} monto(s)`
    document.getElementById("resumenMontos").innerHTML = datos.cambios.length === 0
        ? `Sin cambios: los ${datos.sin_cambio} trabajador(es) de la planilla ya tienen esos montos.`
        : `<span class="insignia exito">Todo correcto</span> ${datos.cambios.length} cambio(s)${datos.sin_cambio ? ` y ${datos.sin_cambio} sin cambio` : ""}. Revisa y presiona «Guardar montos».`
    document.getElementById("tablaMontos").innerHTML = datos.cambios.length === 0 ? "" : `<table><thead><tr><th>Fila</th><th>RUT</th><th>Nombre</th><th>Antes</th><th>Ahora</th></tr></thead><tbody>${datos.cambios.map((c) => `<tr><td>${c.fila}</td><td>${escaparHtml(c.rut)}</td><td>${escaparHtml(c.nombre)}</td><td>${c.anterior ? pesos(c.anterior) : "Sin fijo"}</td><td>${c.nuevo ? pesos(c.nuevo) : "Sin fijo"}</td></tr>`).join("")}</tbody></table>`
}

document.getElementById("btnRevisarMontos").addEventListener("click", async () => {
    limpiarMensajes()
    const archivo = document.getElementById("archivoMontos").files[0]
    if (!archivo) return
    const matriz = leerCsv(await leerArchivo(archivo))
    if (matriz.length < 2) {
        mensaje("error", "La planilla no tiene filas con datos.")
        return
    }
    const encabezado = matriz[0].map((t) => normalizar(t).trim().replace(/\s+/g, "_"))
    const faltan = ["rut", "dv", "monto_mensual"].filter((c) => !encabezado.includes(c))
    if (faltan.length) {
        mensaje("error", `A la planilla le faltan columnas: ${faltan.join(", ")}. Usa la planilla descargada sin cambiar los títulos.`)
        return
    }
    filasMontos = matriz.slice(1).map((valores) => Object.fromEntries(encabezado.map((c, i) => [c, (valores[i] ?? "").trim()]))).filter((f) => f.rut !== "")
    const resultado = await enviarMontos(false)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo revisar la planilla")
        return
    }
    mostrarRevisionMontos(resultado.datos)
})

document.getElementById("btnConfirmarMontos").addEventListener("click", async () => {
    limpiarMensajes()
    const resultado = await enviarMontos(true)
    if (resultado.status !== 200 || !resultado.datos.confirmado) {
        mensaje("error", resultado.datos?.error ?? "No se guardaron los montos: revisa la planilla")
        if (resultado.status === 200) mostrarRevisionMontos(resultado.datos)
        return
    }
    document.getElementById("revisionMontos").hidden = true
    document.getElementById("archivoMontos").value = ""
    document.getElementById("nombreArchivoMontos").textContent = "Ningún archivo elegido"
    document.getElementById("btnRevisarMontos").disabled = true
    await cargarAnticipos()
    mensaje("info", `Montos mensuales guardados: ${resultado.datos.registrados}. Revisa los anticipos del mes y presiona «Registrar anticipos».`)
})

document.getElementById("mes").addEventListener("change", cargarAnticipos)
const hoyAnticipos = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
document.getElementById("mes").value = hoyAnticipos.slice(0, 7)
document.addEventListener("empresa-lista", cargarAnticipos)
