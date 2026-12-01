requiereLogin()

// Paquete AY: saldos de vacaciones de todos los trabajadores a una fecha.
let informe = null
const diasTexto = (n) => String(Math.round(Number(n) * 100) / 100).replace(".", ",")
const horasDe = (minutos) => `${diasTexto(minutos / 60)} h`
const nombreCentro = (c) => (c ? `${c.codigo} · ${c.nombre}` : "Sin centro")

const tabla = crearTabla({
    contenedor: "tablaVacaciones",
    textoBuscar: "Buscar por nombre, RUT o centro…",
    vacio: "No hay trabajadores con relación vigente en esa fecha.",
    columnas: [
        { titulo: "Nombre", valor: (f) => f.nombre },
        { titulo: "RUT", valor: (f) => f.rut },
        { titulo: "Centro", valor: (f) => nombreCentro(f.centro) },
        { titulo: "Ganados", valor: (f) => f.ganados, numero: true, html: (f) => diasTexto(f.ganados) },
        { titulo: "Tomados", valor: (f) => f.tomados, numero: true, html: (f) => diasTexto(f.tomados) },
        { titulo: "Disponibles", valor: (f) => f.disponible, numero: true, html: (f) => `<strong>${diasTexto(f.disponible)}</strong>` },
        { titulo: "Proporcional", valor: (f) => f.proporcional, numero: true, html: (f) => diasTexto(f.proporcional) },
        { titulo: "Anticipados", valor: (f) => f.anticipados, numero: true, html: (f) => (f.anticipados ? diasTexto(f.anticipados) : "—") },
        { titulo: "Adicionales D.S. 48", valor: (f) => f.adicionales ?? -1, numero: true, html: (f) => (f.adicionales === null ? "—" : diasTexto(f.adicionales)) },
        { titulo: "Compensación HE", valor: (f) => f.compensacionMinutos, numero: true, html: (f) => (f.compensacionMinutos ? escaparHtml(horasDe(f.compensacionMinutos)) : "—") },
        { titulo: "Avisos", orden: false, valor: (f) => f.avisos.join(" "), html: (f) => (f.avisos.length ? `<ul class="problemas-jornada">${f.avisos.map((a) => `<li class="aviso">${escaparHtml(a)}</li>`).join("")}</ul>` : "") }
    ]
})

async function cargarInforme() {
    limpiarMensajes()
    if (!empresaActual()) return
    const resultado = await llamarApi(`/api/informes/vacaciones?empresa_id=${empresaActual()}&fecha=${document.getElementById("fecha").value}`)
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo cargar el informe")
        return
    }
    informe = resultado.datos
    const t = informe.totales
    document.getElementById("seccionTotales").innerHTML = `<p><strong>${t.trabajadores}</strong> trabajadores · <strong>${diasTexto(t.disponible)}</strong> días disponibles · <strong>${diasTexto(t.proporcional)}</strong> proporcionales · <strong>${diasTexto(t.adicionales)}</strong> adicionales D.S. 48 · <strong>${t.conAvisos}</strong> con avisos</p>`
    document.getElementById("seccionTotales").hidden = false
    mostrar()
}

function mostrar() {
    const soloAvisos = document.getElementById("soloConAvisos").checked
    tabla.mostrar(informe.filas.filter((f) => !soloAvisos || f.avisos.length > 0))
}

document.getElementById("soloConAvisos").addEventListener("change", () => { if (informe) mostrar() })
document.getElementById("btnVer").addEventListener("click", cargarInforme)
document.getElementById("btnExcel").addEventListener("click", async () => {
    limpiarMensajes()
    const resultado = await descargarArchivo(`/api/informes/vacaciones/excel?empresa_id=${empresaActual()}&fecha=${document.getElementById("fecha").value}`)
    if (resultado.status !== 200) mensaje("error", resultado.datos?.error ?? "No se pudo descargar el Excel")
})

document.getElementById("fecha").value = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
document.addEventListener("empresa-lista", cargarInforme)
