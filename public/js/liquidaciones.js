requiereLogin()

let periodos = []
let trabajadores = []
let personaPorId = new Map()
let liquidaciones = []
let parametrosFaltantes = []

// Avisa si al mes le faltan parámetros legales: sin ellos no se puede calcular ninguna liquidación.
async function revisarParametros(periodo) {
    parametrosFaltantes = []
    if (periodo.estado !== "abierto") {
        return
    }
    const resultado = await llamarApi(`/api/periodos-remuneracion/${periodo.id}/parametros-faltantes`)
    if (resultado.status === 200 && resultado.datos?.faltantes?.length > 0) {
        parametrosFaltantes = resultado.datos.faltantes
        mensaje("error", `Faltan los parámetros legales de ${nombrePeriodo(periodo)}: ${parametrosFaltantes.join(", ")}. Revísalos en Parámetros legales antes de calcular las liquidaciones.`)
    }
}

const selectorPeriodo = document.getElementById("periodo")

function periodoElegido() {
    return periodos.find((periodo) => String(periodo.id) === selectorPeriodo.value) ?? null
}

// Fechas de la relación laboral: distinguen dos liquidaciones de la misma persona en el mes (término y recontratación).
function relacionDe(trabajadorId) {
    const t = trabajadores.find((x) => x.id === trabajadorId)
    if (!t) {
        return ""
    }
    return t.fecha_termino ? `desde ${fechaCorta(t.fecha_ingreso)} hasta ${fechaCorta(t.fecha_termino)}` : `desde ${fechaCorta(t.fecha_ingreso)}`
}

// ¿La persona de esta liquidación tiene otra liquidación en la lista del periodo?
function personaRepetida(liquidacion) {
    const persona = trabajadores.find((t) => t.id === liquidacion.trabajador_id)?.persona_id
    return liquidaciones.filter((l) => trabajadores.find((t) => t.id === l.trabajador_id)?.persona_id === persona).length > 1
}

function nombreDe(trabajadorId) {
    const trabajador = trabajadores.find((t) => t.id === trabajadorId)
    return nombreCompleto(personaPorId.get(trabajador?.persona_id)) || `Trabajador ${trabajadorId}`
}

function rutDe(trabajadorId) {
    const persona = personaPorId.get(trabajadores.find((t) => t.id === trabajadorId)?.persona_id)
    return persona ? formatearRut(persona.rut, persona.dv) : ""
}

// Saldo de pago en exceso: lo que descuenta del mes anterior, lo que queda para el siguiente y si quedó desactualizado.
function textoPagoExceso(l) {
    const partes = []
    if (Number(l.saldo_anterior) > 0) {
        partes.push(`Descuenta ${escaparHtml(pesos(l.saldo_anterior))}`)
    }
    if (Number(l.saldo_pago_exceso) > 0) {
        partes.push(`Queda ${escaparHtml(pesos(l.saldo_pago_exceso))}`)
    }
    if (l.saldo_desactualizado) {
        partes.push(`<span class="insignia peligro" title="El saldo del mes anterior cambió a ${escaparHtml(pesos(l.saldo_anterior_actual))}: recalcula esta liquidación">Recalcular</span>`)
    }
    return partes.length > 0 ? partes.join("<br>") : `<span class="texto-suave">—</span>`
}

const tabla = crearTabla({
    contenedor: "tablaLiquidaciones",
    textoBuscar: "Buscar por nombre o RUT…",
    vacio: "Todavía no hay liquidaciones calculadas en este periodo.",
    columnas: [
        {
            titulo: "Trabajador", valor: (l) => nombreDe(l.trabajador_id),
            html: (l) => escaparHtml(nombreDe(l.trabajador_id)) + (personaRepetida(l)
                ? `<br><span class="texto-suave">Relación ${escaparHtml(relacionDe(l.trabajador_id))}</span>`
                : "")
        },
        { titulo: "RUT", valor: (l) => rutDe(l.trabajador_id) },
        { titulo: "Centro de costo", valor: (l) => (l.centro_costo ? l.centro_costo.codigo : "") },
        { titulo: "Versión", valor: (l) => l.version, numero: true },
        {
            titulo: "Estado", valor: (l) => textoEstado("liquidacion", l.estado),
            html: (l) => insignia("liquidacion", l.estado) + (l.relacion_desactualizada
                ? ` <span class="insignia peligro" title="La persona tiene otra relación laboral en el mes que cambió o se calculó después: los topes y el impuesto se comparten">Recalcular: cambió la otra relación del mes</span>`
                : "")
        },
        { titulo: "Haberes", valor: (l) => Number(l.total_haberes), html: (l) => escaparHtml(pesos(l.total_haberes)), numero: true },
        { titulo: "Descuentos", valor: (l) => Number(l.total_descuentos), html: (l) => escaparHtml(pesos(l.total_descuentos)), numero: true },
        { titulo: "Líquido", valor: (l) => Number(l.liquido_a_pagar), html: (l) => `<strong>${escaparHtml(pesos(l.liquido_a_pagar))}</strong>`, numero: true },
        { titulo: "Pago en exceso", valor: (l) => Number(l.saldo_pago_exceso) + Number(l.saldo_anterior ?? 0), html: textoPagoExceso, numero: true },
        {
            titulo: "", orden: false, valor: () => "",
            html: (l) => periodoElegido()?.estado !== "abierto"
                // Periodo cerrado: solo ver. Para cambiar algo existe la reapertura de emergencia.
                ? `<button type="button" class="chico secundario" data-accion="detalle" data-id="${l.id}">Detalle</button>
                <button type="button" class="chico secundario" data-accion="pdf" data-id="${l.id}">PDF</button>
                <button type="button" class="chico secundario" data-accion="pdf-aportes" data-id="${l.id}">PDF con aportes</button>`
                : `
                <button type="button" class="chico secundario" data-accion="detalle" data-id="${l.id}">Detalle</button>
                ${l.estado === "calculada"
                    ? `<button type="button" class="chico" data-accion="emitir" data-id="${l.id}">Cerrar liquidación</button>`
                    : `<button type="button" class="chico secundario" data-accion="recalcular" data-id="${l.id}">Recalcular</button>`}
                <button type="button" class="chico secundario" data-accion="pdf" data-id="${l.id}">PDF</button>
                <button type="button" class="chico secundario" data-accion="pdf-aportes" data-id="${l.id}">PDF con aportes</button>
                <button type="button" class="chico secundario" data-accion="eliminar" data-id="${l.id}">Eliminar</button>`
        }
    ],
    filtros: [{ titulo: "Estado", valor: (l) => l.estado, opciones: opcionesDe("liquidacion") }]
})

async function cargarTrabajadores() {
    const listas = await cargarListas(["/api/trabajadores", "/api/personas"])
    if (!listas) {
        return
    }
    trabajadores = deEmpresaActual(listas[0])
    personaPorId = porId(listas[1])
    llenarTrabajadoresDelPeriodo()
}

// Solo los trabajadores con relación laboral en el mes del periodo elegido (no los finiquitados antes ni los que entran después).
function llenarTrabajadoresDelPeriodo() {
    const periodo = periodoElegido()
    const input = document.getElementById("trabajador")
    input.value = ""
    llenarBuscador(input, trabajadores
        .filter((t) => periodo !== null && vigenteEnPeriodo(t, periodo))
        .map((t) => ({ id: t.id, texto: textoTrabajador(t, personaPorId.get(t.persona_id)) })))
}

async function cargarLiquidaciones() {
    document.getElementById("detalle").hidden = true
    const periodo = periodoElegido()

    if (!periodo) {
        liquidaciones = []
        tabla.mostrar([])
        document.getElementById("totalesCentro").hidden = true
        mensaje("info", "Esta empresa no tiene periodos. Ábrelo en Periodos.")
        return
    }

    await revisarParametros(periodo)

    const resultado = await llamarApi(`/api/periodos-remuneracion/${periodo.id}/liquidaciones`)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudieron cargar las liquidaciones")
        return
    }

    liquidaciones = resultado.datos
    await prepararCentros()
    mostrarLiquidaciones()
}

// ---------- Paquete AR: centro de costo (filtro de la lista, el PDF y la nómina, y totales por centro) ----------

let centrosEmpresa = []

async function prepararCentros() {
    const resultado = await llamarApi(`/api/centros-costo?empresa_id=${empresaActual()}`)
    centrosEmpresa = resultado.status === 200 ? resultado.datos : []
    const selector = document.getElementById("filtroCentro")
    const elegido = selector.value
    llenarSelect(selector, [{ id: "sin", texto: "Sin centro de costo" }, ...centrosEmpresa.map((c) => ({ id: c.id, texto: `${c.codigo} · ${c.nombre}` }))], "Todos")
    selector.value = [...selector.options].some((o) => o.value === elegido) ? elegido : ""
    document.getElementById("campoFiltroCentro").hidden = centrosEmpresa.length === 0
}

function filtroCentro() {
    return document.getElementById("filtroCentro").value
}

function pasaCentro(l) {
    const filtro = filtroCentro()
    if (filtro === "") return true
    if (filtro === "sin") return l.centro_costo === null
    return String(l.centro_costo?.id) === filtro
}

function sufijoCentro(separador) {
    return filtroCentro() === "" ? "" : `${separador}centro_costo_id=${encodeURIComponent(filtroCentro())}`
}

function mostrarLiquidaciones() {
    tabla.mostrar(liquidaciones.filter(pasaCentro))
    mostrarTotalesCentro()
}

// Totales del periodo por centro (todas las liquidaciones vigentes, sin el filtro).
function mostrarTotalesCentro() {
    const seccion = document.getElementById("totalesCentro")
    if (centrosEmpresa.length === 0 || liquidaciones.length === 0) {
        seccion.hidden = true
        return
    }
    const porCentro = new Map()
    for (const l of liquidaciones) {
        const clave = l.centro_costo ? `${l.centro_costo.codigo} · ${l.centro_costo.nombre}` : "Sin centro de costo"
        const fila = porCentro.get(clave) ?? { trabajadores: new Set(), haberes: 0, descuentos: 0, liquido: 0 }
        fila.trabajadores.add(l.trabajador_id)
        fila.haberes += Number(l.total_haberes)
        fila.descuentos += Number(l.total_descuentos)
        fila.liquido += Number(l.liquido_a_pagar)
        porCentro.set(clave, fila)
    }
    const filas = [...porCentro.entries()].sort(([a], [b]) => (a === "Sin centro de costo") - (b === "Sin centro de costo") || a.localeCompare(b))
    const total = filas.reduce((t, [, f]) => ({ n: t.n + f.trabajadores.size, h: t.h + f.haberes, d: t.d + f.descuentos, l: t.l + f.liquido }), { n: 0, h: 0, d: 0, l: 0 })
    seccion.innerHTML = `<h3>Totales por centro de costo</h3>
        <table><thead><tr><th>Centro de costo</th><th class="numero">Trabajadores</th><th class="numero">Haberes</th><th class="numero">Descuentos</th><th class="numero">Líquido</th></tr></thead><tbody>
        ${filas.map(([nombre, f]) => `<tr><td>${escaparHtml(nombre)}</td><td class="numero">${f.trabajadores.size}</td><td class="numero">${escaparHtml(pesos(f.haberes))}</td><td class="numero">${escaparHtml(pesos(f.descuentos))}</td><td class="numero">${escaparHtml(pesos(f.liquido))}</td></tr>`).join("")}
        <tr class="total"><td><strong>Total</strong></td><td class="numero"><strong>${total.n}</strong></td><td class="numero"><strong>${escaparHtml(pesos(total.h))}</strong></td><td class="numero"><strong>${escaparHtml(pesos(total.d))}</strong></td><td class="numero"><strong>${escaparHtml(pesos(total.l))}</strong></td></tr>
        </tbody></table>`
    seccion.hidden = false
}

document.getElementById("filtroCentro").addEventListener("change", mostrarLiquidaciones)

function filaDetalle(texto, valor, clase = "") {
    return `<tr class="${clase}"><td>${escaparHtml(texto)}</td><td class="numero">${escaparHtml(pesos(valor))}</td></tr>`
}

// Cómo se calculó el sueldo por día u hora y la semana corrida (art. 45).
function textoSemanaCorrida(detalle) {
    const partes = []
    const porDias = detalle?.sueldoPorDias
    if (porDias) {
        partes.push(`Sueldo ${porDias.sistema === "hora" ? `por hora: ${porDias.cantidad} horas` : `diario: ${porDias.cantidad} días`} pagados según la jornada y la asistencia.`)
    }
    const sc = detalle?.semanaCorrida
    if (sc && sc.base > 0) {
        partes.push(`Semana corrida (art. 45): ${pesos(sc.base)} devengados por día${sc.sueldo > 0 && sc.variables > 0 ? ` (sueldo ${pesos(sc.sueldo)} + variables ${pesos(sc.variables)})` : ""} / ${sc.divisor} días que debió trabajar × ${sc.dias} domingos y festivos = ${pesos(sc.monto)}.`)
    }
    return partes.length > 0 ? `<p class="texto-suave">${escaparHtml(partes.join(" "))}</p>` : ""
}

// Una fila del detalle con el mismo texto que el PDF: "Sueldo base (16)".
function filaConcepto(fila) {
    const texto = fila.cantidad === null ? fila.nombre : `${fila.nombre} (${String(fila.cantidad).replace(".", ",")})`
    if (fila.monto < 0) {
        return `<tr><td>${escaparHtml(texto)}</td><td class="numero">−${escaparHtml(pesos(-fila.monto))}</td></tr>`
    }
    return filaDetalle(texto, fila.monto)
}

// Una sección del detalle (por ejemplo "Haberes imponibles") con sus filas y su total; vacía no se muestra.
function seccionDetalle(titulo, filas, etiquetaTotal, total) {
    if (filas.length === 0) {
        return ""
    }
    return `
        <tr class="subtitulo"><td colspan="2">${escaparHtml(titulo)}</td></tr>
        ${filas.map(filaConcepto).join("")}
        ${filaDetalle(etiquetaTotal, total, "subtotal")}`
}

// El detalle en pantalla usa las mismas secciones y totales que la liquidación impresa,
// para que lo que se ve aquí, el PDF y el LRE cuadren siempre.
async function mostrarDetalle(liquidacion) {
    const resultado = await llamarApi(`/api/periodos-remuneracion/${selectorPeriodo.value}/liquidaciones/${liquidacion.id}/detalle`)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo cargar el detalle")
        return
    }
    const { secciones: s, totales: t } = resultado.datos

    const panel = document.getElementById("detalle")
    panel.innerHTML = `
        <div class="encabezado-pagina">
            <div>
                <h2>${escaparHtml(nombreDe(liquidacion.trabajador_id))}</h2>
                <p>${escaparHtml(nombrePeriodo(periodoElegido()))} · versión ${escaparHtml(liquidacion.version)} · ${escaparHtml(textoEstado("liquidacion", liquidacion.estado))} · relación ${escaparHtml(relacionDe(liquidacion.trabajador_id))} · ${escaparHtml(liquidacion.dias_trabajados)} días</p>
            </div>
            <button type="button" class="secundario chico" id="cerrarDetalle">Cerrar detalle</button>
        </div>
        <div class="rejilla">
            <table>
                <thead><tr><th>Haberes</th><th class="numero">Monto</th></tr></thead>
                <tbody>
                    ${seccionDetalle("Imponibles", s.imponibles, "Total imponible", t.imponible)}
                    ${seccionDetalle("No imponibles", s.noImponibles, "Total no imponible", t.noImponible)}
                    ${filaDetalle("Total haberes", t.haberes, "total")}
                </tbody>
            </table>
            <table>
                <thead><tr><th>Descuentos</th><th class="numero">Monto</th></tr></thead>
                <tbody>
                    ${seccionDetalle("Legales", s.legales, "Total descuentos legales", t.legales)}
                    ${seccionDetalle("Otros descuentos", s.otros, "Total otros descuentos", t.otros)}
                    ${filaDetalle("Total descuentos", t.descuentos, "total")}
                </tbody>
            </table>
        </div>
        <p class="liquido">Líquido a pagar: <strong>${escaparHtml(pesos(liquidacion.liquido_a_pagar))}</strong></p>
        ${liquidacion.detalle_calculo?.art58?.exceso > 0 ? `<p class="aviso-art58"><span class="insignia advertencia">Art. 58</span> Los descuentos voluntarios (${escaparHtml(pesos(liquidacion.detalle_calculo.art58.voluntarios))}) superan el 15 % de la remuneración imponible (${escaparHtml(pesos(liquidacion.detalle_calculo.art58.tope))}) por ${escaparHtml(pesos(liquidacion.detalle_calculo.art58.exceso))}.</p>` : ""}
        ${textoSemanaCorrida(liquidacion.detalle_calculo)}
        <p class="texto-suave">Total haberes − total descuentos = líquido a pagar. Los atrasos e inasistencias se restan dentro de los haberes imponibles, igual que en el PDF y en el LRE.</p>`
    panel.hidden = false
    panel.querySelector("#cerrarDetalle").addEventListener("click", () => { panel.hidden = true })
    panel.scrollIntoView({ behavior: "smooth", block: "start" })
}

// Paquete AU: si las advertencias hablan de turnos de conducción por revisar, enlace directo a esos turnos.
function enlaceTurnos(trabajadorId, advertencias) {
    const periodo = periodos.find((p) => String(p.id) === String(selectorPeriodo.value))
    if (!periodo || !(advertencias ?? []).some((a) => a.includes("turno(s) de conducción"))) {
        return null
    }
    return { href: `turnos.html?trabajador_id=${trabajadorId}&mes=${periodo.anio}-${String(periodo.mes).padStart(2, "0")}&revisar=1`, texto: "Ver turnos por revisar" }
}

function mostrarEnlaceTurnos(trabajadorId, advertencias) {
    const enlace = enlaceTurnos(trabajadorId, advertencias)
    if (enlace) {
        mostrarProblemasConNombre([{ nombre: nombreDe(trabajadorId), motivos: ["tiene turnos de conducción por revisar"], enlace }])
    }
}

async function calcularUna(periodoId, trabajadorId) {
    return await llamarApi(`/api/periodos-remuneracion/${periodoId}/liquidaciones`, {
        method: "POST",
        body: JSON.stringify({ trabajador_id: trabajadorId })
    })
}

document.getElementById("formCalcular").addEventListener("submit", async function (evento) {
    evento.preventDefault()
    limpiarMensajes()

    const trabajadorId = valorBuscador(document.getElementById("trabajador"))
    if (trabajadorId === null) {
        mensaje("error", "Elige un trabajador de la lista de sugerencias")
        return
    }

    const resultado = await calcularUna(selectorPeriodo.value, trabajadorId)
    if (resultado.status !== 200 && resultado.status !== 201) {
        mensaje("error", resultado.datos?.error ?? "No se pudo calcular")
        return
    }

    const texto = resultado.status === 201 ? "Liquidación calculada." : "Borrador recalculado."
    mensaje("info", [texto, ...(resultado.datos.advertencias ?? [])].join(" "))
    mostrarEnlaceTurnos(trabajadorId, resultado.datos.advertencias)
    this.reset()
    cargarLiquidaciones()
})

// Calcula (o vuelve a calcular el borrador de) cada trabajador contratado en el mes, de a uno.
// Se saltan los que ya tienen la liquidación cerrada.
document.getElementById("btnCalcularTodas").addEventListener("click", async function () {
    limpiarMensajes()
    const periodo = periodoElegido()
    if (!periodo) {
        return
    }

    if (parametrosFaltantes.length > 0) {
        mensaje("error", `No se puede calcular: faltan los parámetros legales de ${nombrePeriodo(periodo)} (${parametrosFaltantes.join(", ")}).`)
        return
    }

    const cerradas = new Set(liquidaciones.filter((l) => l.estado === "emitida").map((l) => l.trabajador_id))
    // Por fecha de ingreso: si una persona tiene dos relaciones en el mes, la anterior se calcula primero (topes compartidos).
    const pendientes = trabajadores.filter((t) => vigenteEnPeriodo(t, periodo) && !cerradas.has(t.id))
        .sort((a, b) => String(a.fecha_ingreso).localeCompare(String(b.fecha_ingreso)) || a.id - b.id)

    if (pendientes.length === 0) {
        mensaje("info", "No hay liquidaciones por calcular: todos los trabajadores del mes ya tienen su liquidación cerrada.")
        return
    }

    if (!confirm(`¿Calcular las liquidaciones de ${pendientes.length} trabajador(es) de ${nombrePeriodo(periodo)}? Los borradores existentes se vuelven a calcular.`)) {
        return
    }

    const boton = this
    boton.disabled = true
    const problemas = []
    let calculadas = 0

    for (const [i, trabajador] of pendientes.entries()) {
        boton.textContent = `Calculando ${i + 1} de ${pendientes.length}…`
        const resultado = await calcularUna(periodo.id, trabajador.id)
        if (resultado.status === 200 || resultado.status === 201) {
            calculadas++
            if (resultado.datos.advertencias?.length) {
                problemas.push({ nombre: nombreDe(trabajador.id), motivos: resultado.datos.advertencias, enlace: enlaceTurnos(trabajador.id, resultado.datos.advertencias) })
            }
        } else {
            problemas.push({ nombre: nombreDe(trabajador.id), motivos: [resultado.datos?.error ?? "Error al calcular"] })
        }
    }

    boton.disabled = false
    boton.textContent = "Calcular todas"
    mensaje("info", `Se calcularon ${calculadas} de ${pendientes.length} liquidación(es).`)
    if (problemas.length) {
        mensaje("error", "Revisa estos trabajadores (errores y advertencias):")
        mostrarProblemasConNombre(problemas)
    }
    cargarLiquidaciones()
})

document.getElementById("tablaLiquidaciones").addEventListener("click", async function (evento) {
    const boton = evento.target.closest("[data-accion]")
    if (!boton) {
        return
    }
    const { accion, id } = boton.dataset
    const liquidacion = liquidaciones.find((l) => String(l.id) === id)

    limpiarMensajes()
    const base = `/api/periodos-remuneracion/${selectorPeriodo.value}/liquidaciones/${id}`

    if (accion === "detalle") {
        await mostrarDetalle(liquidacion)
        return
    }

    if (accion === "pdf" || accion === "pdf-aportes") {
        const resultado = await descargarArchivo(`${base}/documento${accion === "pdf-aportes" ? "?con_aportes=1" : ""}`)
        if (resultado.status !== 200) {
            mensaje("error", resultado.datos?.error ?? "No se pudo descargar")
        }
        return
    }

    if (accion === "emitir") {
        if (!confirm(`¿Cerrar la liquidación de ${nombreDe(liquidacion.trabajador_id)}? Después solo se podrá modificar con un recálculo.`)) {
            return
        }
        const resultado = await llamarApi(`${base}/emitir`, { method: "POST" })
        if (resultado.status !== 200) {
            mensaje("error", resultado.datos?.error ?? "No se pudo cerrar")
            return
        }
        mensaje("info", "Liquidación cerrada.")
    }

    if (accion === "recalcular") {
        const motivo = prompt(`Motivo del recálculo de ${nombreDe(liquidacion.trabajador_id)}:`)
        if (motivo === null) {
            return
        }
        const resultado = await llamarApi(`${base}/recalcular`, { method: "POST", body: JSON.stringify({ motivo }) })
        if (resultado.status !== 201) {
            mensaje("error", resultado.datos?.error ?? "No se pudo recalcular")
            return
        }
        mensaje("info", ["Nueva versión creada como borrador.", ...(resultado.datos.advertencias ?? [])].join(" "))
        mostrarEnlaceTurnos(liquidacion.trabajador_id, resultado.datos.advertencias)
    }

    if (accion === "eliminar") {
        const nombre = nombreDe(liquidacion.trabajador_id)
        let motivo = ""
        if (liquidacion.estado === "emitida") {
            const respuesta = prompt(`La liquidación de ${nombre} ya fue cerrada (emitida). Para eliminarla con todas sus versiones, escribe el motivo; queda registrado:`)
            if (respuesta === null) {
                return
            }
            motivo = respuesta.trim()
        } else if (!confirm(`¿Eliminar el borrador de la liquidación de ${nombre}? Queda registrado y se puede volver a calcular.`)) {
            return
        }
        const resultado = await llamarApi(`${base}/eliminar`, { method: "POST", body: JSON.stringify({ motivo }) })
        if (resultado.status !== 200) {
            mensaje("error", resultado.datos?.error ?? "No se pudo eliminar")
            return
        }
        mensaje("info", `Liquidación de ${nombre} eliminada. Si el mes siguiente usaba su saldo de pago en exceso, aparecerá para recalcular.`)
    }

    cargarLiquidaciones()
})

document.getElementById("btnEmitirTodas").addEventListener("click", async function () {
    limpiarMensajes()

    if (!confirm("¿Cerrar todas las liquidaciones por cerrar del periodo? Si alguna tiene pendientes, no se cerrará ninguna.")) {
        return
    }

    const resultado = await llamarApi(`/api/periodos-remuneracion/${selectorPeriodo.value}/liquidaciones/emitir`, { method: "POST" })

    if (resultado.status === 409 && resultado.datos.problemas) {
        mensaje("error", "No se cerró ninguna liquidación. Resuelve estos pendientes:")
        mostrarProblemasConNombre(resultado.datos.problemas.map((p) => ({
            nombre: nombreDe(p.trabajador_id),
            motivos: p.motivos ?? [p.motivo]
        })))
        return
    }

    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudieron cerrar")
        return
    }

    mensaje("info", `Se cerraron ${resultado.datos.emitidas} liquidación(es).`)
    cargarLiquidaciones()
})

async function descargarTodas(conAportes) {
    limpiarMensajes()
    const consulta = [conAportes ? "con_aportes=1" : "", sufijoCentro("")].filter(Boolean).join("&")
    const resultado = await descargarArchivo(`/api/periodos-remuneracion/${selectorPeriodo.value}/liquidaciones/documento${consulta ? `?${consulta}` : ""}`)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo descargar")
    }
}

document.getElementById("btnPdfTodas").addEventListener("click", () => descargarTodas(false))

// Nómina bancaria del periodo: liquidaciones cerradas con líquido mayor que cero y datos de transferencia completos.
document.getElementById("btnNomina").addEventListener("click", async function () {
    limpiarMensajes()
    const periodo = periodoElegido()
    if (!periodo) {
        return
    }
    const resultado = await llamarApi(`/api/periodos-remuneracion/${periodo.id}/nomina-bancaria${sufijoCentro("?")}`)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo generar la nómina")
        return
    }
    const centro = centrosEmpresa.find((c) => String(c.id) === filtroCentro())
    const parteCentro = filtroCentro() === "" ? "" : `-${centro ? centro.codigo : "sin-centro"}`
    descargarNomina(`nomina-remuneraciones-${periodo.anio}-${String(periodo.mes).padStart(2, "0")}${parteCentro}.csv`, resultado.datos)
})
document.getElementById("btnPdfTodasAportes").addEventListener("click", () => descargarTodas(true))
selectorPeriodo.addEventListener("change", () => { limpiarMensajes(); llenarTrabajadoresDelPeriodo(); cargarLiquidaciones() })

document.addEventListener("empresa-lista", async function () {
    limpiarMensajes()
    await cargarTrabajadores()
    periodos = await llenarSelectorPeriodos(selectorPeriodo)
    llenarTrabajadoresDelPeriodo()
    cargarLiquidaciones()
})
