requiereLogin()

const trabajadorId = Number(new URLSearchParams(location.search).get("id"))

let trabajador = null
let persona = null
let cargoPorId = new Map()
let jornadaPorId = new Map()
let sucursalesEmpresa = []
let empresaDelTrabajador = null
let contratos = []
let contratoParaAnexo = null
let anexoEnCorreccion = null
let anexosPorContrato = new Map()
let otrasRelaciones = []
let primeraEmpresa = true

function dato(titulo, valor) {
    return `<div><dt>${escaparHtml(titulo)}</dt><dd>${valor}</dd></div>`
}

async function cargarFicha() {
    const resultado = await llamarApi(`/api/trabajadores/${trabajadorId}`)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo cargar el trabajador")
        return false
    }
    trabajador = resultado.datos

    const listas = await cargarListas([`/api/personas/${trabajador.persona_id}`, "/api/cargos", "/api/contratos", "/api/trabajadores"])
    if (!listas) {
        return false
    }
    persona = listas[0]
    cargoPorId = porId(listas[1])
    const jornadas = await llamarApi(`/api/jornadas?empresa_id=${trabajador.empresa_id}`)
    jornadaPorId = jornadas.status === 200 ? porId(jornadas.datos) : new Map()
    jornadasConocidas = jornadaPorId
    const [sucursales, empresa] = await Promise.all([
        llamarApi(`/api/empresas/${trabajador.empresa_id}/sucursales`),
        llamarApi(`/api/empresas/${trabajador.empresa_id}`)
    ])
    sucursalesEmpresa = sucursales.status === 200 ? sucursales.datos : []
    empresaDelTrabajador = empresa.status === 200 ? empresa.datos : null
    otrasRelaciones = listas[3].filter((t) => t.persona_id === trabajador.persona_id && t.empresa_id === trabajador.empresa_id && t.id !== trabajador.id)
    contratos = listas[2]
        .filter((c) => c.trabajador_id === trabajador.id)
        .sort((a, b) => String(b.fecha_inicio).localeCompare(String(a.fecha_inicio)))

    const nombre = nombreCompleto(persona)
    document.title = `GestorRH - ${nombre}`
    document.getElementById("titulo").textContent = nombre
    document.getElementById("subtitulo").textContent = `RUT ${formatearRut(persona.rut, persona.dv)} · trabajador #${trabajador.id}`
    document.getElementById("estadoActual").innerHTML = insignia("trabajador", trabajador.estado)

    const rut = encodeURIComponent(formatearRut(persona.rut, persona.dv))
    document.getElementById("enlaces").innerHTML = `
        <a class="boton secundario chico" href="persona.html?id=${persona.id}">Datos personales y previsión</a>
        <a class="boton secundario chico" href="libro.html?trabajador=${trabajador.id}">Libro de asistencia</a>
        <a class="boton secundario chico" href="liquidaciones.html?buscar=${rut}">Liquidaciones</a>
        <a class="boton secundario chico" href="vacaciones.html?buscar=${encodeURIComponent(nombreCompleto(persona))}">Vacaciones</a>
        ${trabajador.fecha_termino ? `<a class="boton secundario chico" href="finiquitos.html?buscar=${rut}">Finiquito</a>` : ""}`

    const vigente = contratos.find((c) => c.estado === "vigente")
    const ultimo = vigente ?? contratos.find((c) => c.estado === "terminado")
    dibujarRelacionCerrada()
    document.getElementById("relacion").innerHTML = [
        dato("Ingreso", escaparHtml(fechaCorta(trabajador.fecha_ingreso) || "—")),
        dato("Término", escaparHtml(fechaCorta(trabajador.fecha_termino) || "—")),
        dato("Causal de término", escaparHtml(CAUSALES[trabajador.causal_termino] ?? "—")),
        dato(vigente ? "Cargo actual" : "Cargo", escaparHtml(ultimo ? cargoPorId.get(ultimo.cargo_id)?.nombre ?? "—" : "Sin contrato vigente")),
        dato(vigente ? "Sueldo base actual" : "Sueldo base", escaparHtml(ultimo ? pesos(ultimo.sueldo_base) : "—"))
    ].join("")

    // La fecha de ingreso de la relación debe ser el inicio de su primer contrato. Si no coinciden (por ejemplo, un
    // postulante creado con otra fecha antes de este cambio), se ofrece corregirla.
    const primero = [...contratos].filter((c) => c.estado !== "anulado").sort((a, b) => String(a.fecha_inicio).localeCompare(String(b.fecha_inicio)))[0]
    const aviso = document.getElementById("avisoIngreso")
    if (primero && primero.fecha_inicio !== trabajador.fecha_ingreso) {
        aviso.hidden = false
        aviso.innerHTML = `La fecha de ingreso (${escaparHtml(fechaCorta(trabajador.fecha_ingreso))}) no coincide con el inicio del primer contrato (${escaparHtml(fechaCorta(primero.fecha_inicio))}). Los días de asistencia y de la liquidación se cuentan desde el ingreso.
            <button type="button" class="chico" id="corregirIngreso" data-fecha="${escaparHtml(primero.fecha_inicio)}">Usar ${escaparHtml(fechaCorta(primero.fecha_inicio))} como ingreso</button>`
    } else {
        aviso.hidden = true
        aviso.innerHTML = ""
    }

    const botonNuevo = document.getElementById("nuevoContrato")
    botonNuevo.hidden = Boolean(vigente) || Boolean(trabajador.fecha_termino)
    botonNuevo.href = `contratos.html?trabajador=${trabajador.id}`

    await dibujarContratos()
    await dibujarVacaciones()
    return true
}

// ---------- Relación terminada: quedó cerrada; volver a contratar es una relación nueva desde la persona ----------

function dibujarRelacionCerrada() {
    const caja = document.getElementById("relacionCerrada")
    if (!trabajador.fecha_termino) {
        caja.hidden = true
        return
    }
    const nueva = otrasRelaciones
        .filter((t) => t.fecha_ingreso > trabajador.fecha_termino)
        .sort((a, b) => String(a.fecha_ingreso).localeCompare(String(b.fecha_ingreso)))[0]
    caja.hidden = false
    caja.innerHTML = `Esta relación laboral terminó el ${escaparHtml(fechaCorta(trabajador.fecha_termino))} y quedó cerrada con su contrato. ` + (nueva
        ? `La persona tiene una relación nueva desde el ${escaparHtml(fechaCorta(nueva.fecha_ingreso))}: <a href="trabajador.html?id=${nueva.id}">ver la relación #${nueva.id}</a>.`
        : `Para volver a contratar a la persona, crea una relación nueva desde <a href="persona.html?id=${trabajador.persona_id}">sus datos personales</a> («Nueva relación laboral»).`)
}

// ---------- Vacaciones ----------

async function dibujarVacaciones() {
    const seccion = document.getElementById("vacaciones")
    if (!trabajador.fecha_ingreso || trabajador.estado === "postulante") {
        seccion.hidden = true
        return
    }
    const resultado = await llamarApi(`/api/vacaciones/saldo/${trabajador.id}`)
    if (resultado.status !== 200) {
        seccion.hidden = true
        return
    }
    const s = resultado.datos
    seccion.hidden = false
    const filas = s.periodos.filter((p) => p.cumplido).map((p) => `
        <tr>
            <td>${p.tipo === "inicial" ? `Saldo inicial al ${escaparHtml(fechaCorta(p.hasta))}` : `Período ${p.numero}: ${escaparHtml(fechaCorta(p.desde))} al ${escaparHtml(fechaCorta(p.hasta))}`}</td>
            <td class="numero">${dias(p.ganados)}${p.progresivos ? ` <span class="texto-suave">(${p.progresivos} prog.)</span>` : ""}</td><td class="numero">${dias(p.tomados)}</td><td class="numero"><strong>${dias(p.pendientes)}</strong></td>
        </tr>`).join("")
    document.getElementById("saldoVacaciones").innerHTML = `
        <p class="saldo-vacaciones">Disponible: <strong>${dias(s.disponible)}</strong> día(s) hábil(es)
            ${s.enCurso ? `<span class="texto-suave"> · período ${s.enCurso.numero} en curso (${escaparHtml(fechaCorta(s.enCurso.desde))} al ${escaparHtml(fechaCorta(s.enCurso.hasta))}): ${dias(s.enCurso.proporcional)} proporcional al ${escaparHtml(fechaCorta(s.referencia))}</span>` : ""}</p>
        <p class="texto-suave">Feriado progresivo: ${s.aniosPrevios > 0 ? `${s.aniosPrevios} año(s) con empleadores anteriores reconocidos` : "sin años con empleadores anteriores registrados"}${s.enCurso?.progresivos ? `; el período en curso tiene ${s.enCurso.progresivos} día(s) progresivo(s)` : ""} (se registran en <a href="persona.html?id=${persona.id}">la ficha de la persona</a>).</p>
        ${s.avisos.map((a) => `<p class="alerta advertencia">${escaparHtml(a)}</p>`).join("")}
        ${filas ? `<table><thead><tr><th>Período</th><th class="numero">Ganados</th><th class="numero">Tomados</th><th class="numero">Pendientes</th></tr></thead><tbody>${filas}</tbody></table>`
            : `<p class="texto-suave">Todavía no cumple su primer año: los 15 días se ganan el ${escaparHtml(fechaCorta(s.enCurso?.hasta ? s.enCurso.hasta : ""))} (al terminar el período).</p>`}
        ${s.adicionales ? textoAdicionalesDs48(s.adicionales) : ""}
        ${s.compensacionHe ? textoCompensacionHe(s.compensacionHe) : ""}`
    if (s.saldoInicial) {
        document.getElementById("corteSaldo").value = s.saldoInicial.fecha_corte
        document.getElementById("diasSaldo").value = String(Number(s.saldoInicial.dias)).replace(".", ",")
        document.getElementById("documentoSaldo").value = s.saldoInicial.documento ?? ""
    }
    document.getElementById("borrarSaldo").hidden = !s.saldoInicial
}

// Paquete AM: feriado por horas extra compensadas (art. 32 inc. 4°), por mes de origen.
function textoCompensacionHe(c) {
    const h = (m) => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, "0")} h`
    const filas = c.ganados.map((g) => `<tr><td>${escaparHtml(g.mes.split("-").reverse().join("-"))}</td><td class="numero">${escaparHtml(String(g.horas).replace(".", ","))} h al ${g.recargo ?? 50} %</td>
        <td class="numero">${h(g.minutos)}</td><td class="numero">${h(g.usado)}</td><td class="numero"><strong>${h(g.restante)}</strong></td><td>${escaparHtml(fechaCorta(g.vence))}</td></tr>`).join("")
    return `<h3>Feriado por horas extra compensadas (art. 32 inc. 4°)</h3>
        <p class="saldo-vacaciones">${c.pacto ? `Pacto del ${escaparHtml(fechaCorta(c.pacto))}` : "Sin pacto vigente"} · disponible: <strong>${h(c.disponible)}</strong>${c.horasDia ? ` (un día = ${String(c.horasDia).replace(".", ",")} h)` : ""}</p>
        ${c.avisos.map((t) => `<p class="alerta advertencia">${escaparHtml(t)}</p>`).join("")}
        ${filas ? `<table><thead><tr><th>Mes</th><th class="numero">Compensadas</th><th class="numero">Feriado</th><th class="numero">Usado</th><th class="numero">Queda</th><th>Vence</th></tr></thead><tbody>${filas}</tbody></table>` : ""}`
}

// Paquete AL: días adicionales de descanso del sistema excepcional (D.S. 48), con su propio saldo por período.
function textoAdicionalesDs48(a) {
    const filas = a.periodos.map((p) => `<tr><td>Período ${p.numero}: ${escaparHtml(fechaCorta(p.desde))} al ${escaparHtml(fechaCorta(p.hasta))}${p.cumplido ? "" : " (en curso)"}</td>
        <td class="numero">${dias(p.cumplido ? p.ganados : p.proporcional)}${p.cumplido ? "" : " <span class=\"texto-suave\">prop.</span>"}</td><td class="numero">${dias(p.tomados)}</td><td class="numero"><strong>${dias(p.cumplido ? p.pendientes : 0)}</strong></td></tr>`).join("")
    return `<h3>Días adicionales de descanso (sistema excepcional, D.S. 48)</h3>
        <p class="saldo-vacaciones">Disponible: <strong>${dias(a.disponible)}</strong> día(s) · proporcional del período en curso: ${dias(a.proporcional)}</p>
        ${a.avisos.map((t) => `<p class="alerta advertencia">${escaparHtml(t)}</p>`).join("")}
        ${filas ? `<table><thead><tr><th>Período</th><th class="numero">Ganados</th><th class="numero">Tomados</th><th class="numero">Pendientes</th></tr></thead><tbody>${filas}</tbody></table>` : ""}
        ${(a.pagos ?? []).length ? `<p class="texto-suave">Pagados en dinero: ${a.pagos.map((p) => `${dias(p.dias)} día(s) en ${escaparHtml(p.mes.split("-").reverse().join("-"))}${p.abierto ? ` <button type="button" class="enlace" data-borrar-pago-ds48="${p.id}">Eliminar</button>` : ""}`).join(" · ")}</p>` : ""}
        <form id="formPagoDs48" class="rejilla">
            <label>Pagar en dinero (por acuerdo): días<input type="text" inputmode="decimal" id="diasPagoDs48" placeholder="Ej.: 4,5" required></label>
            <label>En la liquidación de<input type="month" id="mesPagoDs48" required></label>
            <div class="acciones-grupo"><button type="submit" class="secundario">Registrar pago</button></div>
        </form>
        <p class="texto-suave">Se pagan a un día de sueldo cada uno, no imponibles ni tributables (LRE 2313), en la liquidación del mes indicado (periodo abierto). Solo de los días ya disponibles.</p>`
}

// Paquete AN: pago en dinero de días adicionales del D.S. 48.
document.addEventListener("submit", async function (evento) {
    if (evento.target.id !== "formPagoDs48") {
        return
    }
    evento.preventDefault()
    limpiarMensajes()
    const resultado = await llamarApi("/api/vacaciones/pagos-adicionales", {
        method: "POST",
        body: JSON.stringify({ trabajador_id: trabajador.id, dias: document.getElementById("diasPagoDs48").value, mes: document.getElementById("mesPagoDs48").value })
    })
    if (resultado.status !== 201) {
        mensaje("error", resultado.datos?.error ?? "No se pudo registrar el pago")
        return
    }
    mensaje("info", "Pago registrado: se calcula en la liquidación de ese mes.")
    dibujarVacaciones()
})

document.addEventListener("click", async function (evento) {
    const id = evento.target.closest("[data-borrar-pago-ds48]")?.dataset.borrarPagoDs48
    if (!id || !confirm("¿Eliminar este pago de días adicionales?")) {
        return
    }
    limpiarMensajes()
    const resultado = await llamarApi(`/api/vacaciones/pagos-adicionales/${id}`, { method: "DELETE" })
    if (resultado.status !== 204) {
        mensaje("error", resultado.datos?.error ?? "No se pudo eliminar el pago")
        return
    }
    dibujarVacaciones()
})

document.getElementById("formSaldoInicial").addEventListener("submit", async function (evento) {
    evento.preventDefault()
    limpiarMensajes()
    const resultado = await llamarApi(`/api/vacaciones/saldo-inicial/${trabajador.id}`, {
        method: "PUT",
        body: JSON.stringify({ fecha_corte: document.getElementById("corteSaldo").value, dias: document.getElementById("diasSaldo").value, documento: document.getElementById("documentoSaldo").value })
    })
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo guardar el saldo inicial")
        return
    }
    await dibujarVacaciones()
    mensaje("info", "Saldo inicial guardado.")
})

document.getElementById("borrarSaldo").addEventListener("click", async () => {
    if (!confirm("¿Quitar el saldo inicial de vacaciones?")) return
    limpiarMensajes()
    const resultado = await llamarApi(`/api/vacaciones/saldo-inicial/${trabajador.id}`, { method: "PUT", body: JSON.stringify({ dias: null }) })
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo quitar el saldo inicial")
        return
    }
    document.getElementById("formSaldoInicial").reset()
    await dibujarVacaciones()
    mensaje("info", "Saldo inicial quitado.")
})

async function dibujarContratos() {
    const contenedor = document.getElementById("contratos")
    if (contratos.length === 0) {
        contenedor.innerHTML = `<p class="texto-suave">Sin contratos. ${trabajador.estado === "postulante" ? "Al crear su contrato, el postulante pasa a trabajador activo." : ""}</p>`
        return
    }

    const anexos = await Promise.all(contratos.map(async (contrato) => {
        const resultado = await llamarApi(`/api/contratos/${contrato.id}/anexos`)
        return resultado.status === 200 ? resultado.datos : []
    }))
    anexosPorContrato = new Map(contratos.map((c, i) => [c.id, anexos[i]]))
    // Paquete BP: anexos personalizados (anexos-personalizados.js).
    await cargarPersonalizados(contratos)

    contenedor.innerHTML = contratos.map((c, i) => `
        <article class="contrato">
            <header class="contrato-cabecera">
                <div>
                    <strong>Contrato #${c.id} · ${escaparHtml(TEXTOS.tipoContrato[conversionDe(anexos[i])?.valor_anterior ?? c.tipo_contrato] ?? c.tipo_contrato)}</strong>
                    <span class="texto-suave"> desde ${escaparHtml(fechaCorta(c.fecha_inicio))}${terminoDelContrato(c) ? ` hasta ${escaparHtml(terminoDelContrato(c))}` : ""}${conversionDe(anexos[i]) ? ` · indefinido por anexo desde el ${escaparHtml(fechaCorta(conversionDe(anexos[i]).fecha_vigencia))}` : ""}</span>
                </div>
                <div class="contrato-estados">
                    ${insignia("contrato", c.estado)}
                    ${insignia("firma", c.estado_firma).replace(">Pendiente<", ">Firma pendiente<")}
                    ${c.estado === "vigente" && c.estado_firma === "pendiente" ? `<button type="button" class="chico" data-firmar-contrato="${c.id}">Firmar contrato</button>
                        <a class="boton chico secundario" href="contratos.html?corregir=${c.id}">Corregir</a>
                        <button type="button" class="chico peligro" data-anular-contrato="${c.id}">Anular</button>` : ""}
                    ${c.estado === "vigente" && c.estado_firma === "firmado" ? `<button type="button" class="chico secundario" data-nuevo-anexo="${c.id}">＋ Anexo</button>
                        <button type="button" class="chico peligro" data-anular-contrato="${c.id}" data-firmado="si">Anular (error)</button>
                        <a class="boton chico secundario" href="contratos.html?reemplazar=${c.id}" title="Anula este contrato y crea el correcto en su lugar; la asistencia se mantiene">Reemplazar (error)</a>` : ""}
                    ${c.estado === "vigente" ? `<button type="button" class="chico secundario" data-nuevo-personalizado="${c.id}">＋ Anexo personalizado</button>` : ""}
                    <button type="button" class="chico secundario" data-pdf-contrato="${c.id}">PDF</button>
                </div>
            </header>
            <dl class="datos">
                ${dato("Cargo", escaparHtml(cargoPorId.get(c.cargo_id)?.nombre ?? "—"))}
                ${dato("Sueldo base", escaparHtml(pesos(c.sueldo_base)))}
                ${dato("Jornada", escaparHtml(`${valorContrato("tipo_jornada", c.tipo_jornada)} · ${Number(c.horas_semanales)} h · ${c.dias_trabajados} días`))}
                ${dato("Horario", escaparHtml(jornadaPorId.get(c.jornada_id) ? `${jornadaPorId.get(c.jornada_id).nombre}: ${textoDistribucion(jornadaPorId.get(c.jornada_id).dias)}` : "Sin plantilla de jornada"))}
                ${alternativasDe(c, anexos[i]).length ? dato("Jornadas alternativas", escaparHtml(alternativasDe(c, anexos[i]).map((id) => jornadaPorId.get(id)?.nombre ?? `#${id}`).join(", "))) : ""}
                ${dato("Sistema / pago", escaparHtml(`${valorContrato("sistema_remuneracion", c.sistema_remuneracion)} · ${valorContrato("periodicidad_pago", c.periodicidad_pago)}`))}
                ${dato("Comuna de prestación", escaparHtml(valorContrato("comuna_prestacion", c.comuna_prestacion)))}
                ${dato("Lugar", escaparHtml(c.lugar_prestacion_servicios ?? "—"))}
                ${dato("Funciones", escaparHtml(c.funciones ?? "—"))}
                ${dato("Firma", escaparHtml(c.fecha_firma ? fechaCorta(c.fecha_firma) : c.estado === "anulado" ? "No firmado" : "Pendiente"))}
                ${c.estado === "anulado" ? dato("Anulado", escaparHtml(`${fechaCorta(c.fecha_anulacion)} · ${c.motivo_anulacion ?? ""}`)) : ""}
            </dl>
            ${anexos[i].length === 0 ? `<p class="texto-suave">Sin anexos.</p>` : `
                <table class="tabla-anexos">
                    <thead><tr><th>Rige desde</th><th>Campo</th><th>Antes</th><th>Después</th><th>Motivo</th><th>Firma</th><th></th></tr></thead>
                    <tbody>${anexos[i].map((a) => `
                        <tr>
                            <td>${escaparHtml(fechaCorta(a.fecha_vigencia))}</td>
                            <td>${escaparHtml(CAMPOS_ANEXO[a.campo_modificado]?.texto ?? a.campo_modificado)}</td>
                            <td>${escaparHtml(valorContrato(a.campo_modificado, a.valor_anterior))}</td>
                            <td><strong>${escaparHtml(valorContrato(a.campo_modificado, a.valor_nuevo))}</strong></td>
                            <td>${escaparHtml(a.motivo ?? "")}${a.fecha_anulacion ? `<br><span class="texto-suave">Anulado el ${escaparHtml(fechaCorta(a.fecha_anulacion))}: ${escaparHtml(a.motivo_anulacion ?? "")}</span>` : ""}</td>
                            <td>${insignia("firma", a.estado_firma).replace(">Rechazado<", ">Descartado<")}${a.estado_firma === "firmado" && a.fecha_firma ? ` <span class="texto-suave">${escaparHtml(fechaCorta(a.fecha_firma))}</span>` : ""}${a.fecha_anulacion ? ' <span class="insignia peligro">Anulado</span>' : ""}</td>
                            <td>${a.anexo_principal_id ? `<span class="texto-suave">Con el cambio de jornada #${a.anexo_principal_id}</span> ` : a.estado_firma === "pendiente" && c.estado === "vigente" ? `<button type="button" class="chico" data-firmar-anexo="${a.id}" data-contrato="${c.id}">Firmar</button>
                                <button type="button" class="chico secundario" data-corregir-anexo="${a.id}" data-contrato="${c.id}">Corregir</button>
                                <button type="button" class="chico peligro" data-descartar-anexo="${a.id}" data-contrato="${c.id}">Descartar</button> ` : ""}${a.estado_firma === "firmado" && !a.fecha_anulacion && c.estado === "vigente" && !a.anexo_principal_id ? `<button type="button" class="chico peligro" data-anular-anexo="${a.id}" data-contrato="${c.id}">Anular (error)</button> ` : ""}<button type="button" class="chico secundario" data-pdf-anexo="${a.id}" data-contrato="${c.id}">PDF</button></td>
                        </tr>`).join("")}
                    </tbody>
                </table>`}
            ${htmlPersonalizados(c)}
        </article>`).join("")
}

// ---------- Anexos ----------

// Paquete BQ: jornadas alternativas pactadas en el contrato y por anexo firmado (no anulado).
function alternativasDe(contrato, anexosDelContrato) {
    return [...new Set([...(contrato.jornadas_alternativas ?? []).map(Number),
        ...anexosDelContrato.filter((a) => a.campo_modificado === "jornada_alternativa" && a.estado_firma === "firmado" && !a.fecha_anulacion).map((a) => Number(a.valor_nuevo))])]
}

// Anexo firmado que pasó el contrato a indefinido (el contrato original sigue siendo plazo fijo u obra o faena).
function conversionDe(anexosDelContrato) {
    return anexosDelContrato.find((a) => a.campo_modificado === "tipo_contrato" && a.estado_firma === "firmado" && !a.fecha_anulacion) ?? null
}

llenarSelect(document.getElementById("campoAnexo"),
    Object.entries(CAMPOS_ANEXO).map(([campo, def]) => ({ id: campo, texto: def.texto })))

// Cambia el campo "Nuevo valor" según lo que se modifica (número, lista, fecha o comuna).
function prepararCampoValor() {
    const definicion = CAMPOS_ANEXO[document.getElementById("campoAnexo").value]
    const contenedor = document.getElementById("contenedorValor")
    let control
    if (definicion.tipo === "jornada") {
        // Plantillas activas del mismo tipo de jornada (parcial hasta 30 horas, completa sobre 30). Si la jornada nueva
        // tiene otras horas o días, el mismo anexo los cambia (el servidor crea los anexos de horas y días con él).
        const actual = contratoParaAnexo
        const parcial = actual?.tipo_jornada === "parcial"
        const opciones = [...jornadaPorId.values()].filter((j) => j.activo && j.id !== actual?.jornada_id
            && (parcial ? Number(j.horas_semanales) <= 30 : Number(j.horas_semanales) > 30))
        control = opciones.length > 0
            ? `<select id="valorAnexo" required>${opciones.map((j) => `<option value="${j.id}">${escaparHtml(`${j.nombre} · ${Number(j.horas_semanales)} h · ${textoDistribucion(j.dias)}`)}</option>`).join("")}</select>
               <span class="texto-suave" id="notaJornadaAnexo"></span>`
            : `<select id="valorAnexo" required disabled><option value="">No hay otra jornada ${parcial ? "parcial" : "completa"} activa</option></select>`
    } else if (definicion.tipo === "jornada_alternativa") {
        // Paquete BQ: jornadas activas con las mismas horas semanales que aún no están pactadas en el contrato.
        const actual = contratoParaAnexo
        const pactadas = new Set([actual?.jornada_id, ...(actual?.jornadas_alternativas ?? []).map(Number),
            ...(anexosPorContrato.get(actual?.id) ?? []).filter((a) => a.campo_modificado === "jornada_alternativa" && a.estado_firma !== "rechazado" && !a.fecha_anulacion).map((a) => Number(a.valor_nuevo))])
        const opciones = [...jornadaPorId.values()].filter((j) => j.activo && !pactadas.has(j.id) && Number(j.horas_semanales) === Number(actual?.horas_semanales))
        control = opciones.length > 0
            ? `<select id="valorAnexo" required>${opciones.map((j) => `<option value="${j.id}">${escaparHtml(`${j.nombre} · ${textoDistribucion(j.dias)}`)}</option>`).join("")}</select>`
            : `<select id="valorAnexo" required disabled><option value="">No hay otra jornada de ${Number(actual?.horas_semanales ?? 0)} h sin pactar</option></select>`
    } else if (definicion.tipo === "sucursal") {
        // Casa matriz (si tiene comuna) y sucursales activas, menos el lugar que ya tiene el contrato.
        const actual = contratoParaAnexo
        const opciones = []
        if (empresaDelTrabajador?.comuna) {
            opciones.push([`casa_matriz`, `Casa matriz · ${empresaDelTrabajador.direccion}`])
        }
        for (const s of sucursalesEmpresa.filter((x) => x.activo && x.id !== actual?.sucursal_id)) {
            opciones.push([String(s.id), `${s.nombre} · ${s.direccion} (${COMUNAS[s.comuna] ?? s.comuna})`])
        }
        control = opciones.length > 0
            ? `<select id="valorAnexo" required>${opciones.map(([v, t]) => `<option value="${escaparHtml(v)}">${escaparHtml(t)}</option>`).join("")}</select>`
            : `<select id="valorAnexo" required disabled><option value="">La empresa no tiene sucursales activas ni comuna de casa matriz</option></select>`
    } else if (definicion.tipo === "lista") {
        control = `<select id="valorAnexo" required>${Object.entries(definicion.opciones).filter(([v]) => !(document.getElementById("campoAnexo").value === "sistema_remuneracion" && v === "hora")).map(([v, t]) => `<option value="${escaparHtml(v)}">${escaparHtml(t)}</option>`).join("")}</select>`
    } else if (definicion.tipo === "numero") {
        control = `<input type="number" id="valorAnexo" min="0" step="any" required>`
    } else if (definicion.tipo === "fecha") {
        control = `<input type="date" id="valorAnexo" required>`
    } else if (definicion.tipo === "comuna") {
        control = `<input type="search" id="valorAnexo" placeholder="Escribe la comuna…" required>`
    } else {
        control = `<input type="text" id="valorAnexo" required>`
    }
    contenedor.innerHTML = `Nuevo valor${control}`
    actualizarNotaJornada()
    if (definicion.tipo === "comuna") {
        llenarBuscador(document.getElementById("valorAnexo"),
            Object.entries(COMUNAS).map(([codigo, nombre]) => ({ id: codigo, texto: `${nombre} (${codigo})` })))
    }
}

document.getElementById("campoAnexo").addEventListener("change", prepararCampoValor)

// Cambio de jornada: avisa qué más cambia el anexo (horas semanales y días) cuando la jornada nueva no calza.
function textoCambiosDeJornada(jornada, contrato) {
    if (!jornada || !contrato) return ""
    const numero = (v) => Number(v).toLocaleString("es-CL")
    const cambios = []
    if (Number(jornada.horas_semanales) !== Number(contrato.horas_semanales)) cambios.push(`horas semanales ${numero(contrato.horas_semanales)} → ${numero(jornada.horas_semanales)}`)
    if (Number(jornada.dias_trabajados) !== Number(contrato.dias_trabajados)) cambios.push(`días a la semana ${numero(contrato.dias_trabajados)} → ${numero(jornada.dias_trabajados)}`)
    return cambios.length ? `Este anexo también cambia: ${cambios.join("; ")}. Se firman y anulan juntos.` : ""
}

function actualizarNotaJornada() {
    const nota = document.getElementById("notaJornadaAnexo")
    if (nota) nota.textContent = textoCambiosDeJornada(jornadaPorId.get(Number(document.getElementById("valorAnexo")?.value)), contratoParaAnexo)
}
document.getElementById("contenedorValor").addEventListener("change", actualizarNotaJornada)

function abrirAnexo(contratoId) {
    contratoParaAnexo = contratos.find((c) => c.id === contratoId)
    anexoEnCorreccion = null
    document.getElementById("tituloAnexo").textContent = `Nuevo anexo del contrato #${contratoId}`
    document.getElementById("botonAnexo").textContent = "Crear anexo"
    document.getElementById("campoAnexo").disabled = false
    document.getElementById("formAnexo").reset()
    // La fecha de término es solo del plazo fijo y la obra, faena o hito solo de la obra o faena; un indefinido no se vuelve a convertir.
    const tipo = contratoParaAnexo?.tipo_contrato
    llenarSelect(document.getElementById("campoAnexo"), Object.entries(CAMPOS_ANEXO)
        .filter(([campo]) => !(campo === "fecha_termino" && tipo !== "plazo_fijo"))
        .filter(([campo]) => !(campo === "obra_faena_descripcion" && tipo !== "obra_faena"))
        .filter(([campo]) => !(campo === "tipo_contrato" && tipo === "indefinido"))
        .map(([campo, def]) => ({ id: campo, texto: def.texto })))
    prepararCampoValor()
    const panel = document.getElementById("panelAnexo")
    panel.hidden = false
    panel.scrollIntoView({ behavior: "smooth", block: "start" })
}

// Corrección de un anexo pendiente: el mismo formulario, con el campo fijo y los valores del anexo.
function abrirCorreccionAnexo(contratoId, anexoId) {
    const anexo = (anexosPorContrato.get(contratoId) ?? []).find((a) => a.id === anexoId)
    if (!anexo) {
        return
    }
    contratoParaAnexo = contratos.find((c) => c.id === contratoId)
    anexoEnCorreccion = anexo
    document.getElementById("formAnexo").reset()
    document.getElementById("tituloAnexo").textContent = `Corregir anexo #${anexo.id} del contrato #${contratoId}`
    document.getElementById("botonAnexo").textContent = "Guardar corrección"
    const campo = document.getElementById("campoAnexo")
    llenarSelect(campo, [{ id: anexo.campo_modificado, texto: CAMPOS_ANEXO[anexo.campo_modificado]?.texto ?? anexo.campo_modificado }])
    campo.disabled = true
    prepararCampoValor()
    const control = document.getElementById("valorAnexo")
    const tipo = CAMPOS_ANEXO[anexo.campo_modificado]?.tipo
    if (tipo === "comuna") {
        control.value = COMUNAS[anexo.valor_nuevo] ? `${COMUNAS[anexo.valor_nuevo]} (${anexo.valor_nuevo})` : ""
    } else if (tipo === "sucursal") {
        try {
            const lugar = JSON.parse(anexo.valor_nuevo)
            control.value = lugar.sucursal_id ? String(lugar.sucursal_id) : "casa_matriz"
        } catch {
            // Si no se puede leer, queda la primera opción.
        }
    } else {
        control.value = String(anexo.valor_nuevo ?? "").slice(0, tipo === "fecha" ? 10 : undefined)
    }
    document.getElementById("vigenciaAnexo").value = String(anexo.fecha_vigencia).slice(0, 10)
    document.getElementById("motivoAnexo").value = anexo.motivo ?? ""
    const panel = document.getElementById("panelAnexo")
    panel.hidden = false
    panel.scrollIntoView({ behavior: "smooth", block: "start" })
}

document.getElementById("cancelarAnexo").addEventListener("click", () => { document.getElementById("panelAnexo").hidden = true })

document.getElementById("formAnexo").addEventListener("submit", async function (evento) {
    evento.preventDefault()
    limpiarMensajes()

    const campo = document.getElementById("campoAnexo").value
    const control = document.getElementById("valorAnexo")
    const valorNuevo = CAMPOS_ANEXO[campo].tipo === "comuna" ? valorBuscador(control) : control.value.trim()
    if (!valorNuevo) {
        mensaje("error", CAMPOS_ANEXO[campo].tipo === "comuna" ? "Elige una comuna de la lista de sugerencias" : "Indica el nuevo valor")
        return
    }

    const cuerpo = {
        campo_modificado: campo,
        valor_nuevo: String(valorNuevo),
        fecha_vigencia: document.getElementById("vigenciaAnexo").value,
        motivo: document.getElementById("motivoAnexo").value.trim()
    }

    if (anexoEnCorreccion) {
        const resultado = await llamarApi(`/api/contratos/${contratoParaAnexo.id}/anexos/${anexoEnCorreccion.id}`, { method: "PATCH", body: JSON.stringify(cuerpo) })
        if (resultado.status !== 200) {
            mensaje("error", resultado.datos?.error ?? "No se pudo corregir el anexo")
            return
        }
        mensaje("info", "Anexo corregido. Sigue pendiente hasta que se firme.")
        anexoEnCorreccion = null
        document.getElementById("panelAnexo").hidden = true
        await cargarFicha()
        return
    }

    const creado = await crearRegistro(`/api/contratos/${contratoParaAnexo.id}/anexos`, cuerpo, "Anexo creado. Queda pendiente hasta que se firme.")

    if (creado) {
        document.getElementById("panelAnexo").hidden = true
        await cargarFicha()
    }
})

// ---------- Firmas ----------

document.getElementById("contratos").addEventListener("click", async function (evento) {
    const boton = evento.target.closest("button")
    if (!boton) {
        return
    }
    limpiarMensajes()

    if (boton.dataset.pdfAnexo) {
        const resultado = await descargarArchivo(`/api/contratos/${boton.dataset.contrato}/anexos/${boton.dataset.pdfAnexo}/documento`)
        if (resultado.status !== 200) {
            mensaje("error", resultado.datos?.error ?? "No se pudo generar el anexo")
        }
        return
    }

    if (boton.dataset.pdfContrato) {
        const resultado = await descargarArchivo(`/api/contratos/${boton.dataset.pdfContrato}/documento`)
        if (resultado.status !== 200) {
            mensaje("error", resultado.datos?.error ?? "No se pudo generar el contrato")
        }
        return
    }

    if (boton.dataset.anularContrato) {
        if (await anularContratoConMotivo(Number(boton.dataset.anularContrato), { firmado: boton.dataset.firmado === "si" })) {
            await cargarFicha()
        }
        return
    }

    if (boton.dataset.corregirAnexo) {
        abrirCorreccionAnexo(Number(boton.dataset.contrato), Number(boton.dataset.corregirAnexo))
        return
    }

    // Paquete AS: anular un anexo firmado por error.
    if (boton.dataset.anularAnexo) {
        const motivo = prompt(`Anular el anexo #${boton.dataset.anularAnexo}, que YA ESTÁ FIRMADO.\n\nÚsalo solo si se firmó con un error. El anexo queda guardado como anulado, con el motivo, y el contrato vuelve al valor anterior.\n\nNo se puede si ya se usó en un periodo cerrado o en un finiquito (ahí corresponde un anexo nuevo que corrija), ni si hay un anexo posterior que cambia el mismo dato (anula primero ese).\n\nMotivo de la anulación:`)
        if (motivo === null) {
            return
        }
        const resultado = await llamarApi(`/api/contratos/${boton.dataset.contrato}/anexos/${boton.dataset.anularAnexo}/anular`, { method: "PATCH", body: JSON.stringify({ motivo: motivo.trim() }) })
        if (resultado.status !== 200) {
            mensaje("error", resultado.datos?.error ?? "No se pudo anular el anexo")
            return
        }
        const avisos = resultado.datos.avisos ?? []
        mensaje("info", `Anexo #${boton.dataset.anularAnexo} anulado; el contrato volvió al valor anterior.${avisos.length ? " " + avisos.join(". ") + "." : ""}`)
        await cargarFicha()
        return
    }

    if (boton.dataset.descartarAnexo) {
        if (!confirm("¿Descartar este anexo? No se firmó, así que no cambia el contrato; queda en la lista como descartado.")) {
            return
        }
        const resultado = await llamarApi(`/api/contratos/${boton.dataset.contrato}/anexos/${boton.dataset.descartarAnexo}/descartar`, { method: "PATCH" })
        if (resultado.status !== 200) {
            mensaje("error", resultado.datos?.error ?? "No se pudo descartar el anexo")
            return
        }
        mensaje("info", "Anexo descartado.")
        await cargarFicha()
        return
    }

    if (boton.dataset.nuevoAnexo) {
        abrirAnexo(Number(boton.dataset.nuevoAnexo))
        return
    }

    if (boton.dataset.firmarContrato) {
        const aFirmar = contratos.find((c) => String(c.id) === boton.dataset.firmarContrato)
        if (aFirmar && !confirmarInicioLejano(aFirmar.fecha_inicio)) {
            return
        }
        const fecha = prompt("Fecha de firma del contrato (AAAA-MM-DD). Deja hoy si se firma ahora:", hoyIso())
        if (fecha === null) {
            return
        }
        const resultado = await llamarApi(`/api/contratos/${boton.dataset.firmarContrato}/firmar`, {
            method: "PATCH",
            body: JSON.stringify({ fecha_firma: fecha.trim() })
        })
        if (resultado.status !== 200) {
            mensaje("error", resultado.datos?.error ?? "No se pudo firmar el contrato")
            return
        }
        mensaje("info", "Contrato firmado.")
        await cargarFicha()
    }

    if (boton.dataset.firmarAnexo) {
        if (!confirm("¿Firmar este anexo? El cambio se aplica al contrato desde su fecha de vigencia, que es también la fecha del documento.")) {
            return
        }
        const resultado = await llamarApi(`/api/contratos/${boton.dataset.contrato}/anexos/${boton.dataset.firmarAnexo}/firmar`, { method: "PATCH" })
        if (resultado.status !== 200) {
            mensaje("error", resultado.datos?.error ?? "No se pudo firmar el anexo")
            return
        }
        mensaje("info", "Anexo firmado y aplicado al contrato.")
        await cargarFicha()
    }
})

// ---------- Inicio ----------

document.addEventListener("empresa-lista", async function () {
    if (!primeraEmpresa) {
        if (trabajador && trabajador.empresa_id !== empresaActual()) {
            location.href = "trabajadores.html"
        }
        return
    }
    primeraEmpresa = false

    if (!trabajadorId) {
        mensaje("error", "Falta el trabajador. Vuelve a la lista y elige uno.")
        return
    }

    await cargarFicha()
    // Paquete BB: sueldo pactado.
    await cargarPactado()
    // Paquete BO: programación de turnos.
    await cargarProgramacion()
    // Paquete BY: cartas de amonestación.
    await cargarAmonestaciones()
    if (trabajador && trabajador.empresa_id !== empresaActual()) {
        guardarEmpresaActual(trabajador.empresa_id)
        const selector = document.getElementById("empresaTrabajo")
        if (selector) {
            selector.value = trabajador.empresa_id
        }
    }
})

// Corrige la fecha de ingreso al inicio del primer contrato (el servidor revisa que no se cruce con otra relación
// y que no haya liquidaciones de meses cerrados).
document.getElementById("avisoIngreso").addEventListener("click", async function (evento) {
    const boton = evento.target.closest("#corregirIngreso")
    if (!boton || !confirm(`¿Cambiar la fecha de ingreso a ${fechaCorta(boton.dataset.fecha)}? Después vuelve a generar el resumen de asistencia y a calcular la liquidación del mes.`)) {
        return
    }
    limpiarMensajes()
    const resultado = await llamarApi(`/api/trabajadores/${trabajadorId}`, { method: "PATCH", body: JSON.stringify({ fecha_ingreso: boton.dataset.fecha }) })
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo corregir la fecha de ingreso")
        return
    }
    await cargarFicha()
    mensaje("info", "Fecha de ingreso corregida. Vuelve a generar el resumen de asistencia del mes y recalcula la liquidación.")
})


// ---------- Paquete BB: sueldo pactado (líquido o imponible) y el concepto que lo completa ----------

const NOMBRES_PACTADO = { liquido: "Líquido pactado", imponible: "Imponible pactado", sin_pactado: "Sin pactado" }

async function cargarPactado() {
    if (!trabajador) {
        return
    }
    const [historial, conceptos] = await Promise.all([
        llamarApi(`/api/sueldos-pactados/trabajador/${trabajadorId}`),
        llamarApi(`/api/conceptos?empresa_id=${trabajador.empresa_id}`)
    ])
    const contenedor = document.getElementById("pactadoActual")
    if (historial.status !== 200) {
        contenedor.innerHTML = ""
        return
    }
    const filas = historial.datos
    contenedor.innerHTML = filas.length === 0
        ? `<p class="texto-suave">Sin sueldo pactado: la liquidación se calcula solo con el contrato y las variables.</p>`
        : `<table><thead><tr><th>Desde</th><th>Pactado</th><th class="numero">Monto</th><th>Lo completa con</th><th></th></tr></thead><tbody>
            ${filas.map((f) => `<tr><td>${escaparHtml(fechaCorta(f.vigente_desde))}</td><td>${escaparHtml(NOMBRES_PACTADO[f.tipo])}</td>
                <td class="numero">${f.monto ? escaparHtml(pesos(f.monto)) : "—"}</td>
                <td>${f.ConceptoRemuneracion ? escaparHtml(`${f.ConceptoRemuneracion.nombre}${f.ConceptoRemuneracion.imponible ? " (imponible)" : " (no imponible)"}`) : "—"}</td>
                <td><button type="button" class="chico secundario" data-quitar-pactado="${f.id}">Eliminar</button></td></tr>`).join("")}
            </tbody></table>`
    // Conceptos que pueden completar: haberes activos que no calcula el sistema.
    const opciones = (conceptos.status === 200 ? conceptos.datos : [])
        .filter((c) => c.tipo === "haber" && c.activo !== false && !c.calculado_por_sistema && !c.devengo_diario && ![2103, 2104, 2112, 2113].includes(Number(c.codigo_lre)))
        .map((c) => ({ id: c.id, texto: `${c.nombre}${c.imponible ? " (imponible)" : " (no imponible)"}`, imponible: c.imponible }))
    conceptosPactado = opciones
    llenarConceptosPactado()
    if (!document.getElementById("desdePactado").value) {
        document.getElementById("desdePactado").value = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date()).slice(0, 8) + "01"
    }
}

let conceptosPactado = []

function llenarConceptosPactado() {
    const tipo = document.getElementById("tipoPactado").value
    const selector = document.getElementById("conceptoPactado")
    const elegido = selector.value
    // Para un imponible pactado, solo conceptos imponibles.
    const lista = tipo === "imponible" ? conceptosPactado.filter((c) => c.imponible) : conceptosPactado
    selector.innerHTML = lista.map((c) => `<option value="${c.id}">${escaparHtml(c.texto)}</option>`).join("")
    if ([...selector.options].some((o) => o.value === elegido)) selector.value = elegido
    const sinPactado = tipo === "sin_pactado"
    document.getElementById("campoMontoPactado").hidden = sinPactado
    document.getElementById("campoConceptoPactado").hidden = sinPactado
}

document.getElementById("tipoPactado").addEventListener("change", llenarConceptosPactado)

document.getElementById("formPactado").addEventListener("submit", async (evento) => {
    evento.preventDefault()
    limpiarMensajes()
    const tipo = document.getElementById("tipoPactado").value
    const cuerpo = { tipo, vigente_desde: document.getElementById("desdePactado").value }
    if (tipo !== "sin_pactado") {
        cuerpo.monto = Number(String(document.getElementById("montoPactado").value).replace(/[^0-9]/g, ""))
        cuerpo.concepto_id = Number(document.getElementById("conceptoPactado").value)
    }
    const resultado = await llamarApi(`/api/sueldos-pactados/trabajador/${trabajadorId}`, { method: "POST", body: JSON.stringify(cuerpo) })
    if (resultado.status !== 201) {
        mensaje("error", resultado.datos?.error ?? "No se pudo guardar el sueldo pactado")
        return
    }
    mensaje("info", "Sueldo pactado guardado. Rige para las liquidaciones que se calculen desde ahora: recalcula las del mes si ya estaban calculadas.")
    document.getElementById("panelPactado").open = false
    await cargarPactado()
})

document.getElementById("pactadoActual").addEventListener("click", async (evento) => {
    const id = evento.target.closest("[data-quitar-pactado]")?.dataset.quitarPactado
    if (!id || !confirm("¿Eliminar este registro del sueldo pactado? Regirá el anterior (o ninguno).")) {
        return
    }
    limpiarMensajes()
    const resultado = await llamarApi(`/api/sueldos-pactados/${id}`, { method: "DELETE" })
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo eliminar")
        return
    }
    await cargarPactado()
})

// ---------- Paquete BO: programación de turnos ----------
const TIPOS_JORNADA_TEXTO = { rotativa: "semanal rotativa", promedio: "en promedio (art. 22 bis)", bisemanal: "bisemanal (art. 39)", excepcional: "sistema excepcional (art. 38)" }

async function cargarProgramacion() {
    const seccion = document.getElementById("seccionProgramacion")
    if (!trabajador) return
    const resultado = await llamarApi(`/api/programacion-turnos/trabajador/${trabajadorId}`)
    if (resultado.status !== 200) {
        seccion.hidden = true
        return
    }
    const datos = resultado.datos
    seccion.hidden = !datos.por_turnos && datos.historial.length === 0
    if (seccion.hidden) return
    programacionDatos = datos
    const j = datos.jornada
    const hoy = datos.hoy
    const porCiclo = j && TIPOS_JORNADA_TEXTO[j.tipo]
    const alternativas = datos.jornadas_disponibles.length > 1
        ? ` Jornadas pactadas: ${datos.jornadas_disponibles.map((x) => `${escaparHtml(x.nombre)}${x.principal ? " (principal)" : ""}`).join(", ")}.` : ""
    document.getElementById("estadoProgramacion").innerHTML = !datos.por_turnos
        ? '<span class="insignia">Su jornada actual no es por turnos</span>'
        : !porCiclo
            ? `Rige la jornada <strong>${escaparHtml(j?.nombre ?? "—")}</strong> (semanal).${alternativas}`
            : hoy.dia
                ? `Jornada <strong>${escaparHtml(j.nombre)}</strong> (${escaparHtml(TIPOS_JORNADA_TEXTO[j.tipo] ?? j.tipo)}, ciclo de ${j.ciclo_dias} días). El ${escaparHtml(fechaCorta(hoy.fecha))} está en el <strong>día ${hoy.dia}</strong> de su ciclo: <span class="insignia ${hoy.trabaja ? "exito" : "info"}">${hoy.trabaja ? "trabaja" : "descanso"}</span>${datos.historial.length === 0 ? " (según la fecha de referencia de la jornada)" : ""}.${alternativas}`
                : `Jornada <strong>${escaparHtml(j.nombre)}</strong>: <span class="insignia peligro">sin programación</span> Registra su día 1 del ciclo para que el libro de asistencia sepa qué días trabaja.${alternativas}`
    document.getElementById("formProgramacion").hidden = !datos.por_turnos
    document.getElementById("campoProgramacionJornada").hidden = datos.jornadas_disponibles.length < 2
    document.getElementById("programacionJornada").innerHTML = '<option value="">Sigue la jornada actual (solo cambia el día 1)</option>'
        + datos.jornadas_disponibles.map((x) => `<option value="${x.id}">Pasa a: ${escaparHtml(x.nombre)}${x.principal ? " (principal)" : ""}</option>`).join("")
    aplicarJornadaProgramacion()
    if (!document.getElementById("programacionDesde").value) {
        document.getElementById("programacionDesde").value = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
    }
    document.getElementById("tablaProgramacion").innerHTML = datos.historial.length === 0 ? "" : `<table>
        <thead><tr><th>Rige desde</th><th>Jornada</th><th>Día 1 del ciclo</th><th>Observación</th><th></th></tr></thead>
        <tbody>${datos.historial.map((p) => `<tr><td>${escaparHtml(fechaCorta(p.vigente_desde))}</td><td>${p.jornada ? `Pasa a ${escaparHtml(p.jornada)}` : '<span class="texto-suave">sin cambio</span>'}</td><td>${p.inicio_ciclo ? escaparHtml(fechaCorta(p.inicio_ciclo)) : "—"}</td><td>${escaparHtml(p.observacion ?? "")}</td>
            <td><button type="button" class="chico secundario" data-eliminar-programacion="${p.id}">Eliminar</button></td></tr>`).join("")}</tbody></table>`
}

// Paquete BQ: el día 1 solo se pide si la jornada elegida (o la actual) es por ciclo.
let programacionDatos = null
function aplicarJornadaProgramacion() {
    const elegida = programacionDatos?.jornadas_disponibles.find((x) => String(x.id) === document.getElementById("programacionJornada").value)
    const tipo = elegida ? elegida.tipo : programacionDatos?.jornada?.tipo
    document.getElementById("campoProgramacionInicio").hidden = !TIPOS_JORNADA_TEXTO[tipo]
}
document.getElementById("programacionJornada").addEventListener("change", aplicarJornadaProgramacion)

document.getElementById("formProgramacion").addEventListener("submit", async (evento) => {
    evento.preventDefault()
    limpiarMensajes()
    const resultado = await llamarApi(`/api/programacion-turnos/trabajador/${trabajadorId}`, {
        method: "POST",
        body: JSON.stringify({
            vigente_desde: document.getElementById("programacionDesde").value,
            jornada_id: document.getElementById("campoProgramacionJornada").hidden ? null : document.getElementById("programacionJornada").value || null,
            inicio_ciclo: document.getElementById("campoProgramacionInicio").hidden ? null : document.getElementById("programacionInicio").value || null,
            observacion: document.getElementById("programacionObservacion").value
        })
    })
    if (resultado.status !== 201) {
        mensaje("error", resultado.datos?.error ?? "No se pudo registrar la programación")
        return
    }
    document.getElementById("programacionObservacion").value = ""
    mensaje("info", resultado.datos.advertencia ? `Programación registrada. Ojo: ${resultado.datos.advertencia}.` : "Programación registrada.")
    cargarProgramacion()
})

document.getElementById("tablaProgramacion").addEventListener("click", async (evento) => {
    const boton = evento.target.closest("button[data-eliminar-programacion]")
    if (!boton || !confirm("¿Eliminar esta programación? Desde esa fecha vuelve a regir la anterior.")) return
    limpiarMensajes()
    const resultado = await llamarApi(`/api/programacion-turnos/${boton.dataset.eliminarProgramacion}`, { method: "DELETE" })
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo eliminar")
        return
    }
    cargarProgramacion()
})

// ---------- Paquete BY: cartas de amonestación ----------
async function cargarAmonestaciones() {
    const seccion = document.getElementById("seccionAmonestaciones")
    if (!trabajador) return
    const resultado = await llamarApi(`/api/cartas-amonestacion?trabajador_id=${trabajadorId}`)
    if (resultado.status !== 200) {
        seccion.hidden = true
        return
    }
    seccion.hidden = false
    document.getElementById("enlaceNuevaCarta").href = `cartas-amonestacion.html?trabajador=${trabajadorId}`
    const estados = { borrador: ["advertencia", "Borrador"], emitida: ["exito", "Emitida"], anulada: ["peligro", "Anulada"] }
    document.getElementById("tablaAmonestaciones").innerHTML = resultado.datos.length === 0 ? '<p class="texto-suave">Sin cartas de amonestación.</p>' : `<table>
        <thead><tr><th>Fecha</th><th>Asunto</th><th>Estado</th><th></th></tr></thead>
        <tbody>${resultado.datos.map((c) => `<tr><td>${escaparHtml(fechaCorta(c.fecha))}</td><td>${escaparHtml(c.asunto)}</td>
            <td><span class="insignia ${(estados[c.estado] ?? ["info"])[0]}">${(estados[c.estado] ?? [null, c.estado])[1]}</span>${c.entrega ? ' <span class="texto-suave">entregada</span>' : ""}</td>
            <td><button type="button" class="chico secundario" data-pdf-amonestacion="${c.id}">PDF</button></td></tr>`).join("")}</tbody></table>`
}

document.getElementById("tablaAmonestaciones").addEventListener("click", async (evento) => {
    const boton = evento.target.closest("button[data-pdf-amonestacion]")
    if (!boton) return
    const r = await descargarArchivo(`/api/cartas-amonestacion/${boton.dataset.pdfAmonestacion}/documento`)
    if (r.status !== 200) mensaje("error", r.datos?.error ?? "No se pudo generar el documento")
})
