requiereLogin()

const tabla = crearTabla({
    contenedor: "tablaCargos",
    textoBuscar: "Buscar cargo…",
    vacio: "Esta empresa todavía no tiene cargos.",
    columnas: [
        { titulo: "ID", valor: (c) => c.id, numero: true },
        { titulo: "Nombre", valor: (c) => c.nombre },
        { titulo: "Descripción", valor: (c) => c.descripcion ?? "" },
        { titulo: "Trabajadores", valor: (c) => c.trabajadores, numero: true },
        // Paquete CT: si el cargo conduce (art. 25). La jefatura lo cambia aquí mismo.
        { titulo: "¿Conduce vehículos?", valor: (c) => textoConduce(c.conduce), html: (c) => jefaturaEnEmpresaActual()
            ? `<select class="selector-conduce" data-cargo="${c.id}" aria-label="¿Conduce vehículos? ${escaparHtml(c.nombre)}">
                ${[["", "Sin indicar"], ["si", "Sí (chofer)"], ["no", "No (auxiliar u otro)"]].map(([v, t]) => `<option value="${v}"${valorConduce(c.conduce) === v ? " selected" : ""}>${t}</option>`).join("")}
               </select>`
            : escaparHtml(textoConduce(c.conduce)) }
    ]
})

function valorConduce(conduce) {
    return conduce === true ? "si" : conduce === false ? "no" : ""
}

function textoConduce(conduce) {
    return conduce === true ? "Sí (chofer)" : conduce === false ? "No (auxiliar u otro)" : "Sin indicar"
}

document.getElementById("tablaCargos").addEventListener("change", async (evento) => {
    const selector = evento.target.closest(".selector-conduce")
    if (!selector) return
    limpiarMensajes()
    const valor = selector.value
    const r = await llamarApi(`/api/cargos/${selector.dataset.cargo}`, { method: "PATCH", body: JSON.stringify({ conduce: valor === "si" ? true : valor === "no" ? false : null }) })
    if (r.status !== 200) {
        mensaje("error", r.datos?.error ?? "No se pudo guardar")
        cargarCargos()
        return
    }
    mensaje("info", `Cargo «${r.datos.nombre}»: ${textoConduce(r.datos.conduce).toLowerCase()}. Se aplica a los contratos y anexos que se generen desde ahora.`)
})

async function cargarCargos() {
    const listas = await cargarListas(["/api/cargos", "/api/contratos"])
    if (!listas) {
        return
    }
    const [cargos, contratos] = listas
    const vigentes = deEmpresaActual(contratos, (c) => c.Trabajador?.empresa_id).filter((c) => c.estado === "vigente")

    tabla.mostrar(deEmpresaActual(cargos).map((cargo) => ({
        ...cargo,
        trabajadores: new Set(vigentes.filter((c) => c.cargo_id === cargo.id).map((c) => c.trabajador_id)).size
    })))
}

const formulario = document.getElementById("formCrearCargo")

formulario.addEventListener("submit", async function (evento) {
    evento.preventDefault()
    limpiarMensajes()

    if (exigirEmpresaActual() === null) {
        return
    }

    const departamento = document.getElementById("departamentoId").value.trim()
    const descripcion = document.getElementById("descripcion").value.trim()

    const creado = await crearRegistro("/api/cargos", {
        empresa_id: empresaActual(),
        nombre: document.getElementById("nombre").value.trim(),
        departamento_id: departamento === "" ? null : departamento,
        descripcion: descripcion === "" ? null : descripcion,
        conduce: { si: true, no: false }[document.getElementById("conduce").value] ?? null
    }, "Cargo creado.")

    if (creado) {
        cerrarPanelCrear(formulario)
        cargarCargos()
    }
})

document.addEventListener("empresa-lista", cargarCargos)
