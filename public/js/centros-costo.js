requiereLogin()

// Paquete AR: centros de costo de la empresa. Crean y editan ADMIN y JEFE_RRHH (la API lo exige).
let centros = []

const tabla = crearTabla({
    contenedor: "tablaCentros",
    textoBuscar: "Buscar por código o nombre…",
    vacio: "Esta empresa todavía no tiene centros de costo.",
    columnas: [
        { titulo: "Código", valor: (c) => c.codigo },
        { titulo: "Nombre", valor: (c) => c.nombre },
        { titulo: "Trabajadores hoy", valor: (c) => c.trabajadores, numero: true },
        { titulo: "Estado", valor: (c) => (c.activo ? "Activo" : "Inactivo"), html: (c) => `<span class="insignia${c.activo ? " exito" : ""}">${c.activo ? "Activo" : "Inactivo"}</span>` },
        {
            titulo: "", orden: false, valor: () => "",
            html: (c) => `<button type="button" class="chico secundario" data-editar="${c.id}">Editar</button>
                <button type="button" class="chico secundario" data-activo="${c.id}">${c.activo ? "Desactivar" : "Activar"}</button>`
        }
    ],
    filtros: [{ titulo: "Estado", valor: (c) => (c.activo ? "activo" : "inactivo"), opciones: [["activo", "Activo"], ["inactivo", "Inactivo"]] }]
})

async function cargarCentros() {
    const empresa = empresaActual()
    if (!empresa) {
        return
    }
    const listas = await cargarListas([`/api/centros-costo?empresa_id=${empresa}`, `/api/centros-costo/actuales?empresa_id=${empresa}`])
    if (!listas) {
        return
    }
    const [lista, actuales] = listas
    centros = lista.map((c) => ({ ...c, trabajadores: actuales.filter((a) => a.centro_costo_id === c.id).length }))
    tabla.mostrar(centros)
    await cargarVarios(actuales)
}

// ---------- Paquete BI: asignar a varios ----------
let trabajadoresVarios = []
const marcados = new Set()
const textoCentroVarios = (c) => (c.codigo ? `${c.codigo} · ${c.nombre}` : c.nombre)
const hoyVarios = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())

async function cargarVarios(actuales) {
    const listas = await cargarListas(["/api/trabajadores", "/api/personas"])
    if (!listas) return
    const [trabajadores, personas] = listas
    const personaDe = new Map(personas.map((p) => [p.id, p]))
    const centroDe = new Map(actuales.map((a) => [a.trabajador_id, a]))
    const hoy = hoyVarios()
    trabajadoresVarios = deEmpresaActual(trabajadores)
        .filter((t) => t.estado !== "postulante" && (!t.fecha_termino || t.fecha_termino >= hoy))
        .map((t) => {
            const p = personaDe.get(t.persona_id)
            const actual = centroDe.get(t.id)
            return { id: t.id, nombre: p ? nombreCompleto(p) : `Trabajador ${t.id}`, rut: p ? formatearRut(p.rut, p.dv) : "", centro_id: actual?.centro_costo_id ?? null, centro: actual?.centro_costo_id ? textoCentroVarios(actual) : "Sin centro de costo" }
        })
        .sort((a, b) => a.nombre.localeCompare(b.nombre))
    for (const id of [...marcados]) if (!trabajadoresVarios.some((t) => t.id === id)) marcados.delete(id)
    const activos = centros.filter((c) => c.activo)
    document.getElementById("centroDestino").innerHTML = activos.map((c) => `<option value="${c.id}">${escaparHtml(textoCentroVarios(c))}</option>`).join("") + '<option value="">Sin centro de costo (quitar)</option>'
    document.getElementById("filtroActual").innerHTML = '<option value="">Todos</option><option value="sin">Sin centro de costo</option>' + centros.map((c) => `<option value="${c.id}">${escaparHtml(textoCentroVarios(c))}</option>`).join("")
    if (!document.getElementById("desdeVarios").value) document.getElementById("desdeVarios").value = hoyVarios()
    dibujarVarios()
}

function visiblesVarios() {
    const filtro = document.getElementById("filtroActual").value
    const texto = normalizar(document.getElementById("buscarVarios").value.trim())
    return trabajadoresVarios.filter((t) => (filtro === "" || (filtro === "sin" ? t.centro_id === null : String(t.centro_id) === filtro))
        && (!texto || normalizar(t.nombre).includes(texto) || t.rut.replace(/\./g, "").toLowerCase().includes(texto.replace(/\./g, ""))))
}

function dibujarVarios() {
    const visibles = visiblesVarios()
    const todos = visibles.length > 0 && visibles.every((t) => marcados.has(t.id))
    document.getElementById("tablaVarios").innerHTML = visibles.length === 0 ? '<p class="texto-suave">No hay trabajadores vigentes con ese filtro.</p>' : `<table>
        <thead><tr><th><input type="checkbox" id="marcarTodos" ${todos ? "checked" : ""} aria-label="Marcar todos los visibles"></th><th>Nombre</th><th>RUT</th><th>Centro de costo actual</th></tr></thead>
        <tbody>${visibles.map((t) => `<tr><td><input type="checkbox" data-varios="${t.id}" ${marcados.has(t.id) ? "checked" : ""} aria-label="Marcar ${escaparHtml(t.nombre)}"></td><td>${escaparHtml(t.nombre)}</td><td>${escaparHtml(t.rut)}</td><td>${escaparHtml(t.centro)}</td></tr>`).join("")}</tbody></table>`
    const boton = document.getElementById("btnAsignarVarios")
    boton.disabled = marcados.size === 0
    boton.textContent = marcados.size === 0 ? "Asignar a los marcados" : `Asignar a ${marcados.size} trabajador(es)`
}

document.getElementById("tablaVarios").addEventListener("change", (evento) => {
    if (evento.target.id === "marcarTodos") {
        for (const t of visiblesVarios()) evento.target.checked ? marcados.add(t.id) : marcados.delete(t.id)
    } else if (evento.target.dataset.varios) {
        const id = Number(evento.target.dataset.varios)
        evento.target.checked ? marcados.add(id) : marcados.delete(id)
    }
    dibujarVarios()
})
document.getElementById("filtroActual").addEventListener("change", dibujarVarios)
document.getElementById("buscarVarios").addEventListener("input", dibujarVarios)

document.getElementById("btnAsignarVarios").addEventListener("click", async function () {
    limpiarMensajes()
    const select = document.getElementById("centroDestino")
    const desde = document.getElementById("desdeVarios").value
    if (!desde) {
        mensaje("error", "Indica desde qué fecha rige")
        return
    }
    const destino = select.options[select.selectedIndex]?.textContent ?? ""
    if (!confirm(`¿Asignar «${destino}» a ${marcados.size} trabajador(es) desde el ${desde.split("-").reverse().join("-")}?`)) return
    this.disabled = true
    const resultado = await llamarApi("/api/centros-costo/asignar-varios", {
        method: "POST",
        body: JSON.stringify({ empresa_id: empresaActual(), trabajador_ids: [...marcados], centro_costo_id: select.value === "" ? null : Number(select.value), vigente_desde: desde })
    })
    this.disabled = false
    if (resultado.status !== 201) {
        mensaje("error", resultado.datos?.error ?? "No se pudo asignar el centro de costo")
        return
    }
    marcados.clear()
    mensaje("info", `Listo: ${resultado.datos.asignados} trabajador(es) con «${destino}» desde el ${desde.split("-").reverse().join("-")}.`)
    cargarCentros()
})

async function guardarCambio(id, datos, exito) {
    limpiarMensajes()
    const resultado = await llamarApi(`/api/centros-costo/${id}`, { method: "PATCH", body: JSON.stringify(datos) })
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo guardar el centro de costo")
        return
    }
    mensaje("info", exito)
    cargarCentros()
}

document.getElementById("tablaCentros").addEventListener("click", async (evento) => {
    const editar = evento.target.closest("[data-editar]")?.dataset.editar
    if (editar) {
        const centro = centros.find((c) => String(c.id) === editar)
        const codigo = prompt("Código del centro de costo:", centro.codigo)
        if (codigo === null) {
            return
        }
        const nombre = prompt("Nombre del centro de costo:", centro.nombre)
        if (nombre === null) {
            return
        }
        await guardarCambio(centro.id, { codigo, nombre }, "Centro de costo actualizado.")
        return
    }
    const activo = evento.target.closest("[data-activo]")?.dataset.activo
    if (activo) {
        const centro = centros.find((c) => String(c.id) === activo)
        if (centro.activo && !confirm("¿Desactivar el centro de costo? No se podrá asignar a nadie más; quienes ya lo tienen lo conservan hasta que se les cambie.")) {
            return
        }
        await guardarCambio(centro.id, { activo: !centro.activo }, centro.activo ? "Centro de costo desactivado." : "Centro de costo activado.")
    }
})

const formulario = document.getElementById("formCrearCentro")

formulario.addEventListener("submit", async (evento) => {
    evento.preventDefault()
    limpiarMensajes()
    if (exigirEmpresaActual() === null) {
        return
    }
    const creado = await crearRegistro("/api/centros-costo", {
        empresa_id: empresaActual(),
        codigo: document.getElementById("codigo").value.trim(),
        nombre: document.getElementById("nombre").value.trim()
    }, "Centro de costo creado.")
    if (creado) {
        cerrarPanelCrear(formulario)
        cargarCentros()
    }
})

document.addEventListener("empresa-lista", cargarCentros)
