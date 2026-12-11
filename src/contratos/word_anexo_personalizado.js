// Paquete BP: el anexo personalizado en Word (.docx), con el mismo contenido que el PDF, para retocarlo si hace falta.
const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType, ImageRun, BorderStyle } = require("docx")
const { ajustar } = require("../shared/logo_empresa.js")

const FUENTE = { font: "Arial", size: 19 }
const texto = (contenido, opciones = {}) => new TextRun({ text: contenido, ...FUENTE, ...opciones })
const parrafo = (runs, { despues = 160, alineacion = AlignmentType.JUSTIFIED, sangria = 0 } = {}) =>
    new Paragraph({ children: runs, alignment: alineacion, spacing: { after: despues }, indent: sangria ? { left: sangria } : undefined })
const vacio = () => new Paragraph({ children: [] })
const SIN_BORDE = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" }

function celdaFirma(lineas) {
    return new TableCell({
        width: { size: 50, type: WidthType.PERCENTAGE },
        borders: { top: SIN_BORDE, bottom: SIN_BORDE, left: SIN_BORDE, right: SIN_BORDE },
        children: [
            new Paragraph({ alignment: AlignmentType.CENTER, children: [texto("______________________________")] }),
            ...lineas.map((l, i) => new Paragraph({ alignment: AlignmentType.CENTER, children: [texto(l, { bold: i === 0, size: i === 0 ? 19 : 17 })] }))
        ]
    })
}

async function wordAnexoPersonalizado(d, { logo = null } = {}) {
    const hijos = []
    if (logo?.datos) {
        const { ancho, alto } = ajustar(logo, 170, 60)
        hijos.push(new Paragraph({ children: [new ImageRun({ type: logo.tipo === "png" ? "png" : "jpg", data: Buffer.from(logo.datos), transformation: { width: Math.round(ancho), height: Math.round(alto) } })] }))
    }
    hijos.push(parrafo([texto(d.titulo, { bold: true, size: 25 })], { alineacion: AlignmentType.CENTER, despues: 240 }))
    hijos.push(parrafo([texto(d.lugarFecha)], { alineacion: AlignmentType.RIGHT, despues: 240 }))
    hijos.push(parrafo([texto("INDIVIDUALIZACIÓN DEL EMPLEADOR:", { bold: true })], { despues: 60 }), parrafo([texto(d.empleador)]))
    hijos.push(parrafo([texto("INDIVIDUALIZACIÓN DEL TRABAJADOR:", { bold: true })], { despues: 60 }), parrafo([texto(d.trabajador)]))
    hijos.push(parrafo([texto(d.introduccion)]))
    for (const c of d.clausulas) {
        if (c.titulo) {
            hijos.push(parrafo([texto(`${c.ordinal}: ${c.titulo}`, { bold: true })], { despues: 80 }))
            for (const linea of c.texto.split("\n").filter((l) => l.trim() !== "")) {
                const lista = /^\s*(\d+[.)]|[-•])\s/.test(linea)
                hijos.push(parrafo([texto(linea.trim())], { despues: 60, sangria: lista ? 360 : 0 }))
            }
            hijos.push(new Paragraph({ children: [], spacing: { after: 100 } }))
        } else {
            hijos.push(parrafo([texto(`${c.ordinal}: `, { bold: true }), texto(c.texto)]))
        }
    }
    hijos.push(vacio(), vacio(), vacio())
    hijos.push(new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [new TableRow({ children: [
            celdaFirma(["TRABAJADOR", d.firmas.trabajador.nombre, `RUT: ${d.firmas.trabajador.rut}`]),
            celdaFirma(["EMPLEADOR", d.firmas.empleador.nombre, `pp. ${d.firmas.empleador.representante}`, `RUT: ${d.firmas.empleador.rut}`])
        ] })]
    }))
    const documento = new Document({
        creator: "GestorRH",
        title: d.titulo,
        sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1000, bottom: 1000, left: 1000, right: 1000 } } }, children: hijos }]
    })
    return await Packer.toBuffer(documento)
}

module.exports = { wordAnexoPersonalizado }
