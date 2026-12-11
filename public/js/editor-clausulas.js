// Paquete BP: editor de cláusulas (título + texto) de las plantillas de anexo y de los anexos personalizados.
let camposAnexoCache = null

async function camposAnexo() {
    if (!camposAnexoCache) {
        const resultado = await llamarApi("/api/anexos-personalizados/campos")
        camposAnexoCache = resultado.status === 200 ? resultado.datos : []
    }
    return camposAnexoCache
}

// Lista de campos automáticos; un clic copia el campo en la última caja de texto enfocada.
async function dibujarAyudaCampos(contenedor) {
    const campos = await camposAnexo()
    contenedor.innerHTML = `<details><summary>Campos automáticos (se reemplazan por los datos del trabajador y su contrato)</summary>
        <p class="texto-suave">Haz clic en un campo para insertarlo donde está el cursor. Si al trabajador le falta un dato, queda «________» y hay que completarlo antes de firmar.</p>
        <div class="campos-anexo">${campos.map((c) => `<button type="button" class="chico secundario" data-insertar-campo="{${escaparHtml(c.clave)}}" title="${escaparHtml(c.descripcion)}">{${escaparHtml(c.clave)}}</button>`).join(" ")}</div>
    </details>`
}

let ultimaCajaClausula = null
document.addEventListener("focusin", (evento) => {
    if (evento.target.matches?.(".clausula-titulo, .clausula-texto, .anexo-titulo")) ultimaCajaClausula = evento.target
})
document.addEventListener("click", (evento) => {
    const boton = evento.target.closest?.("button[data-insertar-campo]")
    if (!boton || !ultimaCajaClausula) return
    const caja = ultimaCajaClausula
    const inicio = caja.selectionStart ?? caja.value.length
    const fin = caja.selectionEnd ?? inicio
    caja.value = caja.value.slice(0, inicio) + boton.dataset.insertarCampo + caja.value.slice(fin)
    caja.focus()
    caja.selectionStart = caja.selectionEnd = inicio + boton.dataset.insertarCampo.length
})

function filaClausula(c, i, total) {
    return `<div class="clausula-editor" data-indice="${i}">
        <div class="clausula-cabecera">
            <strong>Cláusula ${i + 1}</strong>
            <span>
                <button type="button" class="chico secundario" data-mover-clausula="-1" ${i === 0 ? "disabled" : ""} aria-label="Subir">↑</button>
                <button type="button" class="chico secundario" data-mover-clausula="1" ${i === total - 1 ? "disabled" : ""} aria-label="Bajar">↓</button>
                <button type="button" class="chico peligro" data-quitar-clausula ${total === 1 ? "disabled" : ""}>Quitar</button>
            </span>
        </div>
        <label>Título (opcional)<input type="text" class="clausula-titulo" maxlength="120" value="${escaparHtml(c.titulo ?? "")}" placeholder="Ej.: FUNCIONES DEL TRABAJADOR"></label>
        <label>Texto<textarea class="clausula-texto" rows="6" maxlength="8000">${escaparHtml(c.texto ?? "")}</textarea></label>
    </div>`
}

function leerClausulas(contenedor) {
    return [...contenedor.querySelectorAll(".clausula-editor")].map((fila) => ({
        titulo: fila.querySelector(".clausula-titulo").value,
        texto: fila.querySelector(".clausula-texto").value
    }))
}

function dibujarClausulas(contenedor, clausulas) {
    const lista = clausulas.length ? clausulas : [{ titulo: "", texto: "" }]
    contenedor.innerHTML = lista.map((c, i) => filaClausula(c, i, lista.length)).join("")
        + '<button type="button" class="chico secundario" data-agregar-clausula>＋ Agregar cláusula</button>'
    if (!contenedor.dataset.conEventos) {
        contenedor.dataset.conEventos = "si"
        contenedor.addEventListener("click", (evento) => {
            const boton = evento.target.closest("button")
            if (!boton || boton.dataset.insertarCampo) return
            const actuales = leerClausulas(contenedor)
            const indice = Number(boton.closest(".clausula-editor")?.dataset.indice)
            if (boton.dataset.agregarClausula !== undefined) {
                actuales.push({ titulo: "", texto: "" })
            } else if (boton.dataset.quitarClausula !== undefined) {
                actuales.splice(indice, 1)
            } else if (boton.dataset.moverClausula) {
                const destino = indice + Number(boton.dataset.moverClausula)
                ;[actuales[indice], actuales[destino]] = [actuales[destino], actuales[indice]]
            } else {
                return
            }
            dibujarClausulas(contenedor, actuales)
        })
    }
}
