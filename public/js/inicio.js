function saludar(usuario) {
    const hora = new Date().getHours()
    const momento = hora < 12 ? "Buenos días" : hora < 20 ? "Buenas tardes" : "Buenas noches"
    const nombre = String(usuario.nombre ?? "").trim().split(/\s+/)[0]
    document.getElementById("saludo").textContent = nombre ? `${momento}, ${nombre}` : momento
}

async function cargarPeriodosAbiertos() {
    const contenedor = document.getElementById("periodosAbiertos")
    const periodos = await llamarApi("/api/periodos-remuneracion")

    if (periodos.status !== 200) {
        contenedor.textContent = periodos.datos?.error ?? "No se pudieron cargar los periodos"
        return
    }

    const abiertos = deEmpresaActual(periodos.datos)
        .filter((periodo) => periodo.estado === "abierto")
        .sort((a, b) => a.anio - b.anio || a.mes - b.mes)

    if (abiertos.length === 0) {
        contenedor.classList.add("texto-suave")
        contenedor.innerHTML = 'No hay periodos abiertos en esta empresa. <a href="periodos.html">Abrir un periodo</a>'
        return
    }

    contenedor.classList.remove("texto-suave")
    contenedor.innerHTML = `
        <table>
            <thead><tr><th>Periodo</th><th></th></tr></thead>
            <tbody>${abiertos.map((periodo) => `
                <tr>
                    <td>${escaparHtml(nombrePeriodo(periodo))}</td>
                    <td class="numero"><a href="liquidaciones.html?periodo=${periodo.id}">Ir a liquidaciones</a></td>
                </tr>`).join("")}
            </tbody>
        </table>`
}

// Paquete BE: avisos de plazos de la empresa elegida (los mismos de Pendientes). Sin avisos, la tarjeta no se muestra.
async function cargarPlazos() {
    const tarjeta = document.getElementById("tarjetaPlazos")
    const resultado = await llamarApi("/api/pendientes")
    const avisos = resultado.status === 200
        ? resultado.datos.items.filter((item) => item.aviso && String(item.empresa_id) === String(empresaActual()))
        : []
    tarjeta.hidden = avisos.length === 0
    if (avisos.length === 0) {
        return
    }
    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
    document.getElementById("plazosPorVencer").innerHTML = `
        <table>
            <thead><tr><th>Fecha</th><th>Tipo</th><th>Trabajador</th><th>Detalle</th><th></th></tr></thead>
            <tbody>${avisos.map((item) => `
                <tr>
                    <td class="sin-corte">${escaparHtml(String(item.fecha).slice(0, 10).split("-").reverse().join("-"))}</td>
                    <td><span class="insignia ${item.fecha < hoy ? "peligro" : "advertencia"}">${escaparHtml(item.tipo_texto)}</span></td>
                    <td>${escaparHtml(item.trabajador)}</td>
                    <td class="celda-larga">${escaparHtml(item.detalle)}</td>
                    <td class="numero"><a class="boton chico secundario" href="${escaparHtml(item.enlace)}">Ver</a></td>
                </tr>`).join("")}
            </tbody>
        </table>`
}

document.addEventListener("usuario-listo", (evento) => saludar(evento.detail))
document.addEventListener("empresa-lista", cargarPeriodosAbiertos)
document.addEventListener("empresa-lista", cargarPlazos)
