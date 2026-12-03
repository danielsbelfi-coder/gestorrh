requiereLogin()

// Paquete BF: carta de aviso de término (art. 162). Ver src/remuneraciones/carta_aviso.service.js
const trabajadorCarta = Number(new URLSearchParams(location.search).get("trabajador"))
let borrador = null
let revisada = null

const pesosCarta = (monto) => `${monto < 0 ? "-" : ""}$${Math.abs(Math.round(Number(monto))).toLocaleString("es-CL")}`
const fechaCarta = (f) => (f ? String(f).slice(0, 10).split("-").reverse().join("-") : "")

const AYUDA_HECHOS = {
    6: "Basta indicar el vencimiento del plazo convenido (ya viene escrito).",
    7: "Indica qué obra, faena o etapa concluyó y cuándo.",
    8: "Describe el hecho imprevisto e irresistible y por qué impide continuar la relación.",
    18: "Describe las razones concretas de la empresa (reestructuración, baja de ventas, cierre de un servicio, etc.) y cómo afectan al cargo.",
    19: "El desahucio no requiere expresar hechos (solo para trabajadores con poder de representación o de exclusiva confianza); puedes dejarlo vacío."
}
const AYUDA_160 = "Describe los hechos con fechas, lugares y circunstancias concretas. En un juicio el empleador no puede invocar hechos distintos de los de la carta (art. 454 N° 1)."

function htmlCarta(c) {
    const e = escaparHtml
    const partes = []
    partes.push(`<p>${c.encabezado.map((l, i) => i === 0 ? `<strong>${e(l)}</strong>` : e(l)).join("<br>")}</p>`)
    partes.push(`<p class="derecha">${e(c.lugarFecha)}</p>`)
    partes.push(`<p>${c.destinatario.map((l, i) => i === 1 || i === c.destinatario.length - 1 ? `<strong>${e(l)}</strong>` : e(l)).join("<br>")}</p>`)
    partes.push(`<p class="referencia">${e(c.referencia)}</p>`, `<p>${e(c.saludo)}</p>`, `<p>${e(c.introduccion)}</p>`)
    for (const cl of c.clausulas) {
        partes.push(`<p><strong>${e(cl.ordinal)}: ${e(cl.titulo)}.</strong> ${e(cl.texto)}</p>`)
        if (cl.tabla?.length) {
            partes.push(`<table><thead><tr><th>Concepto</th><th class="numero">Monto</th></tr></thead><tbody>${cl.tabla.map(([concepto, monto]) => `<tr><td>${e(concepto)}</td><td class="numero">${e(pesosCarta(monto))}</td></tr>`).join("")}<tr><th>${e(cl.total.texto)}</th><th class="numero">${e(pesosCarta(cl.total.monto))}</th></tr></tbody></table>`)
        }
        if (cl.posterior) partes.push(`<p>${e(cl.posterior)}</p>`)
    }
    partes.push(`<p>${e(c.despedida)}</p><br><br><p class="centro">______________________________<br>${c.firma.map(e).join("<br>")}</p>`)
    if (c.recepcion) {
        partes.push(`<br><p><strong>${e(c.recepcion.titulo)}</strong></p><p>${e(c.recepcion.texto)}</p><p>${c.recepcion.campos.map((campo) => `${e(campo)}: ________________________`).join("<br>")}</p>`)
    }
    return partes.join("")
}

function listaAlerta(clase, titulo, lista) {
    return lista.length ? `<div class="alerta ${clase}"><strong>${escaparHtml(titulo)}</strong><ul>${lista.map((t) => `<li>${escaparHtml(t)}</li>`).join("")}</ul></div>` : ""
}

function datosFormulario() {
    return {
        trabajador_id: trabajadorCarta,
        fecha_carta: document.getElementById("fechaCarta").value,
        lugar: document.getElementById("lugar").value,
        medio: document.getElementById("medio").value,
        modalidad_finiquito: document.getElementById("modalidad").value,
        hechos: document.getElementById("hechos").value,
        imputacion_afc: document.getElementById("imputacionAfc").value === "" ? null : Number(document.getElementById("imputacionAfc").value),
        certificado_afc: document.getElementById("certificadoAfc").value
    }
}

async function cargar() {
    limpiarMensajes()
    if (!trabajadorCarta) {
        mensaje("error", "Falta el trabajador. Entra desde Finiquitos → Carta de aviso.")
        return
    }
    const resultado = await llamarApi(`/api/cartas-aviso/trabajador/${trabajadorCarta}`)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo cargar el trabajador")
        return
    }
    borrador = resultado.datos
    const t = borrador.trabajador
    document.getElementById("resumenTrabajador").textContent = `${t.nombre} · ${CAUSALES[t.causal_termino] ?? "Sin causal registrada"} · término el ${fechaCarta(t.fecha_termino) || "(sin registrar)"}`
    document.getElementById("erroresTermino").innerHTML = listaAlerta("error", "No se puede generar la carta:", borrador.errores)
    document.getElementById("panelFormulario").hidden = borrador.errores.length > 0
    document.getElementById("textoPlazo").textContent = borrador.plazo
        ? `a más tardar el ${fechaCarta(borrador.plazo)}${[18, 19].includes(t.causal_termino) ? " (o con 30 días de anticipación al término, sin indemnización sustitutiva)" : ""}`
        : "dentro del plazo legal"
    if (!document.getElementById("fechaCarta").value) {
        document.getElementById("fechaCarta").value = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
        document.getElementById("lugar").value = borrador.lugar_sugerido
        document.getElementById("hechos").value = borrador.hechos_sugeridos
    }
    document.getElementById("ayudaHechos").textContent = AYUDA_HECHOS[t.causal_termino] ?? AYUDA_160
    const conFiniquito = borrador.finiquito !== null
    document.getElementById("camposAfc").hidden = !borrador.con_indemnizacion || conFiniquito
    document.getElementById("ayudaAfc").hidden = !borrador.con_indemnizacion
    document.getElementById("ayudaAfc").textContent = conFiniquito
        ? `Los montos salen del finiquito calculado (aporte AFC descontado: ${pesosCarta(borrador.finiquito.imputacion_afc)}). Si cambias algo, recalcula el finiquito antes de generar la carta.`
        : "Todavía no hay finiquito calculado: la carta llevará montos estimados a la fecha de término. Si ya tienes el certificado de la AFC, indica el aporte a descontar."
    // Con finiquito, el aporte AFC sale de él; solo se puede indicar el certificado para citarlo en la carta.
    if (borrador.finiquito && borrador.con_indemnizacion) {
        document.getElementById("camposAfc").hidden = false
        document.getElementById("imputacionAfc").closest("label").hidden = true
    }
    mostrarCartas()
}

function mostrarCartas() {
    const cartas = borrador.cartas
    document.getElementById("panelCartas").hidden = cartas.length === 0
    document.getElementById("tablaCartas").innerHTML = `<table><thead><tr><th>Fecha</th><th>Entrega</th><th>Finiquito</th><th>Total</th><th>Entregada</th><th>Copia a la Inspección</th><th></th></tr></thead><tbody>${cartas.map((c) => {
        const anulada = c.fecha_anulacion !== null
        const fecha = (campo, titulo) => anulada ? escaparHtml(fechaCarta(c[campo])) : `<input type="date" data-campo="${campo}" data-carta="${c.id}" value="${escaparHtml(c[campo] ?? "")}" aria-label="${titulo}">`
        return `<tr${anulada ? ' class="texto-suave"' : ""}>
            <td>${escaparHtml(fechaCarta(c.fecha_carta))}${anulada ? ` <span class="insignia peligro" title="${escaparHtml(c.motivo_anulacion ?? "")}">Anulada</span>` : ""}${c.aviso_anticipado ? ' <span class="insignia info">30 días</span>' : ""}</td>
            <td>${c.medio === "personal" ? "Personal" : "Certificada"}</td>
            <td>${c.modalidad_finiquito === "electronica" ? "Electrónico" : "Presencial"}</td>
            <td class="numero">${c.total === null ? "" : escaparHtml(pesosCarta(c.total))}${c.fuente_montos === "estimado" ? ' <span class="insignia advertencia">estimado</span>' : ""}</td>
            <td>${c.medio === "personal" ? fecha("fecha_entrega", "Fecha de entrega") : "—"}</td>
            <td>${fecha("fecha_copia_inspeccion", "Fecha de la copia a la Inspección")}</td>
            <td class="sin-corte">
                <button type="button" class="chico secundario" data-descargar="word" data-carta="${c.id}">Word</button>
                <button type="button" class="chico secundario" data-descargar="pdf" data-carta="${c.id}">PDF</button>
                ${anulada ? "" : `<button type="button" class="chico peligro" data-anular="${c.id}">Anular</button>`}
            </td></tr>`
    }).join("")}</tbody></table>
    <p class="texto-suave">Registra la fecha en que entregaste la carta y en que enviaste la copia a la Inspección: mientras falten, el aviso sigue en Pendientes.</p>`
}

async function revisar(confirmar) {
    limpiarMensajes()
    const resultado = await llamarApi("/api/cartas-aviso", { method: "POST", body: JSON.stringify({ ...datosFormulario(), confirmar }) })
    if (resultado.status !== 200 && resultado.status !== 201) {
        mensaje("error", resultado.datos?.error ?? "No se pudo revisar la carta")
        return null
    }
    return resultado.datos
}

document.getElementById("btnRevisar").addEventListener("click", async () => {
    const datos = await revisar(false)
    if (!datos) return
    revisada = datos
    document.getElementById("panelVista").hidden = false
    document.getElementById("avisosVista").innerHTML = listaAlerta("error", "Corrige antes de generar:", datos.errores) + listaAlerta("advertencia", "Revisa:", datos.advertencias)
    document.getElementById("vistaCarta").innerHTML = datos.contenido ? htmlCarta(datos.contenido) : ""
    document.getElementById("btnGenerar").hidden = datos.errores.length > 0 || !datos.contenido
    document.getElementById("panelVista").scrollIntoView({ behavior: "smooth" })
})

// Si se cambia algo del formulario después de revisar, hay que volver a revisar.
document.getElementById("formCarta").addEventListener("input", () => {
    if (revisada) {
        document.getElementById("btnGenerar").hidden = true
        document.getElementById("avisosVista").innerHTML = '<div class="alerta advertencia">Cambiaste datos: vuelve a presionar «Revisar carta».</div>'
        revisada = null
    }
})

document.getElementById("btnGenerar").addEventListener("click", async function () {
    if (!confirm("Se registrará la carta de aviso con este contenido. Después podrás descargarla en Word o PDF. ¿Continuar?")) return
    this.disabled = true
    const datos = await revisar(true)
    this.disabled = false
    if (!datos) return
    if (!datos.confirmado) {
        document.getElementById("avisosVista").innerHTML = listaAlerta("error", "Corrige antes de generar:", datos.errores)
        return
    }
    document.getElementById("panelVista").hidden = true
    revisada = null
    await cargar()
    mensaje("info", "Carta registrada. Descárgala en Word o PDF, imprímela en dos ejemplares y adjunta los comprobantes de pago de las cotizaciones.")
})

document.getElementById("tablaCartas").addEventListener("click", async (evento) => {
    const descargar = evento.target.closest("button[data-descargar]")
    if (descargar) {
        const resultado = await descargarArchivo(`/api/cartas-aviso/${descargar.dataset.carta}/${descargar.dataset.descargar}`)
        if (resultado.status !== 200) mensaje("error", resultado.datos?.error ?? "No se pudo descargar la carta")
        return
    }
    const anular = evento.target.closest("button[data-anular]")
    if (anular) {
        const motivo = prompt("La carta quedará anulada (no se borra). Motivo de la anulación:")
        if (!motivo) return
        const resultado = await llamarApi(`/api/cartas-aviso/${anular.dataset.anular}/anular`, { method: "PATCH", body: JSON.stringify({ motivo }) })
        if (resultado.status !== 200) {
            mensaje("error", resultado.datos?.error ?? "No se pudo anular la carta")
            return
        }
        await cargar()
        mensaje("info", "Carta anulada. Ya puedes generar una nueva.")
    }
})

document.getElementById("tablaCartas").addEventListener("change", async (evento) => {
    const campo = evento.target.closest("input[data-campo]")
    if (!campo) return
    limpiarMensajes()
    const resultado = await llamarApi(`/api/cartas-aviso/${campo.dataset.carta}/entrega`, { method: "PATCH", body: JSON.stringify({ [campo.dataset.campo]: campo.value }) })
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo guardar la fecha")
        await cargar()
        return
    }
    mensaje("info", "Fecha guardada.")
    actualizarContadorPendientes()
})

document.addEventListener("empresa-lista", cargar)
