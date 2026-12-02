requiereLogin()

// Paquete BA: informe de auditoría (ADMIN y JEFE_RRHH).
const fechaHora = (f) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "short", timeStyle: "medium" }).format(new Date(f))

const tabla = crearTabla({
    contenedor: "tablaAuditoria",
    textoBuscar: "Buscar por acción, usuario, trabajador, RUT o motivo…",
    vacio: "No hay acciones registradas en el rango.",
    columnas: [
        { titulo: "Fecha y hora", valor: (e) => e.fecha, html: (e) => escaparHtml(fechaHora(e.fecha)) },
        { titulo: "Usuario", valor: (e) => e.usuario },
        { titulo: "Acción", valor: (e) => e.accion, html: (e) => `${escaparHtml(e.accion)}${e.origen === "historial" ? ' <span class="insignia">historial</span>' : ""}` },
        { titulo: "Referencia", valor: (e) => (e.entidad_id ? `${e.entidad} #${e.entidad_id}` : e.entidad) },
        { titulo: "Trabajador", valor: (e) => e.trabajador, html: (e) => (e.trabajador_id ? `<a href="trabajador.html?id=${e.trabajador_id}">${escaparHtml(e.trabajador)}</a> <span class="texto-suave">${escaparHtml(e.rut)}</span>` : "") },
        { titulo: "Motivo", valor: (e) => e.motivo ?? "" }
    ]
})

function consulta() {
    const partes = [`empresa_id=${empresaActual()}`]
    for (const [clave, id] of [["desde", "desde"], ["hasta", "hasta"], ["usuario_id", "usuario"]]) {
        const valor = document.getElementById(id).value
        if (valor) partes.push(`${clave}=${encodeURIComponent(valor)}`)
    }
    return partes.join("&")
}

async function cargarAuditoria() {
    limpiarMensajes()
    if (!empresaActual()) return
    const resultado = await llamarApi(`/api/informes/auditoria?${consulta()}`)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo cargar la auditoría")
        tabla.mostrar([])
        return
    }
    const { eventos, usuarios, avisos } = resultado.datos
    if (avisos.length) mensaje("info", avisos.join(". ") + ".")
    const selector = document.getElementById("usuario")
    const elegido = selector.value
    selector.innerHTML = `<option value="">Todos</option>` + usuarios.map((u) => `<option value="${u.id}">${escaparHtml(u.nombre)}</option>`).join("")
    selector.value = [...selector.options].some((o) => o.value === elegido) ? elegido : ""
    tabla.mostrar(eventos)
}

document.getElementById("btnVer").addEventListener("click", cargarAuditoria)
document.getElementById("usuario").addEventListener("change", cargarAuditoria)
document.getElementById("btnExcel").addEventListener("click", async () => {
    limpiarMensajes()
    const resultado = await descargarArchivo(`/api/informes/auditoria/excel?${consulta()}`)
    if (resultado.status !== 200) mensaje("error", resultado.datos?.error ?? "No se pudo descargar el Excel")
})

// Por defecto, los últimos 30 días.
const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
const hace30 = new Date(Date.parse(`${hoy}T12:00:00Z`) - 30 * 86400000).toISOString().slice(0, 10)
document.getElementById("desde").value = hace30
document.getElementById("hasta").value = hoy
document.addEventListener("empresa-lista", cargarAuditoria)
