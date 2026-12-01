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
}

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
