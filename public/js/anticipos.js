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
            <td>${escaparHtml(f.nombre)}<br><span class="texto-suave">${escaparHtml(f.rut)}</span></td>
            <td>${escaparHtml(f.centro || "—")}</td>
            <td><input type="number" class="monto-mensual" min="0" step="1" value="${f.monto_mensual ?? ""}" placeholder="Sin fijo" ${bloqueado}></td>
            <td>${f.dias_trabajados} de ${f.dias_corte}${f.descuentos ? `<br><span class="texto-suave">menos ${escaparHtml(f.descuentos)}</span>` : ""}</td>
            <td class="calculado">${pesos(f.monto_calculado)}</td>
            <td><input type="number" class="monto-mes" min="0" step="1" value="${f.registrado?.manual ? f.registrado.monto : ""}" placeholder="${f.monto_calculado}" ${bloqueado}></td>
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
    const calculado = Math.round((mensual * datos.dias_trabajados) / datos.dias_corte)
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

document.getElementById("mes").addEventListener("change", cargarAnticipos)
const hoyAnticipos = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
document.getElementById("mes").value = hoyAnticipos.slice(0, 7)
document.addEventListener("empresa-lista", cargarAnticipos)
