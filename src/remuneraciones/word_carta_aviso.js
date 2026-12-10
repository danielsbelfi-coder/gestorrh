// Paquete BF: la carta de aviso en Word (.docx, librería docx), con el mismo contenido que el PDF, para retocarla
// antes de firmar si hace falta.
const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType, ImageRun } = require("docx")
const { ajustar } = require("../shared/logo_empresa.js")

const pesos = (monto) => `${monto < 0 ? "-" : ""}$${Math.abs(Math.round(Number(monto))).toLocaleString("es-CL")}`
const FUENTE = { font: "Arial", size: 21 }

const texto = (contenido, opciones = {}) => new TextRun({ text: contenido, ...FUENTE, ...opciones })
const linea = (contenido, { negrita = false, alineacion, despues = 0 } = {}) =>
    new Paragraph({ children: [texto(contenido, { bold: negrita })], alignment: alineacion, spacing: { after: despues } })
const parrafo = (runs, despues = 200) => new Paragraph({ children: runs, alignment: AlignmentType.JUSTIFIED, spacing: { after: despues } })
const vacio = () => new Paragraph({ children: [] })

function celda(contenido, { negrita = false, derecha = false, ancho }) {
    return new TableCell({
        width: { size: ancho, type: WidthType.PERCENTAGE },
        margins: { top: 60, bottom: 60, left: 100, right: 100 },
        children: [new Paragraph({ alignment: derecha ? AlignmentType.RIGHT : AlignmentType.LEFT, children: [texto(contenido, { bold: negrita, size: 19 })] })]
    })
}

function tabla(filas, total) {
    const fila = (concepto, monto, negrita) => new TableRow({ children: [celda(concepto, { negrita, ancho: 78 }), celda(monto, { negrita, derecha: true, ancho: 22 })] })
    return new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [fila("CONCEPTO", "MONTO", true), ...filas.map(([c, m]) => fila(c, pesos(m), false)), fila(total.texto, pesos(total.monto), true)]
    })
}

// Paquete BL: logo de la empresa arriba a la derecha (opcional).
async function wordCartaAviso(c, { logo = null } = {}) {
    const hijos = []
    if (logo?.datos) {
        const { ancho, alto } = ajustar(logo, 190, 66)
        hijos.push(new Paragraph({ alignment: AlignmentType.RIGHT, children: [new ImageRun({ type: logo.tipo === "png" ? "png" : "jpg", data: Buffer.from(logo.datos), transformation: { width: Math.round(ancho), height: Math.round(alto) } })] }))
    }
    c.encabezado.forEach((l, i) => hijos.push(linea(l, { negrita: i === 0 })))
    hijos.push(vacio(), linea(c.lugarFecha, { alineacion: AlignmentType.RIGHT, despues: 240 }))
    c.destinatario.forEach((l, i) => hijos.push(linea(l, { negrita: i === 1 || i === c.destinatario.length - 1 })))
    hijos.push(vacio())
    hijos.push(new Paragraph({ children: [texto(c.referencia, { bold: true })], alignment: AlignmentType.JUSTIFIED, indent: { left: 2880 }, spacing: { after: 240 } }))
    hijos.push(parrafo([texto(c.saludo)]), parrafo([texto(c.introduccion)]))
    for (const clausula of c.clausulas) {
        hijos.push(parrafo([texto(`${clausula.ordinal}: ${clausula.titulo}. `, { bold: true }), texto(clausula.texto)]))
        if (clausula.tabla?.length) hijos.push(tabla(clausula.tabla, clausula.total), vacio())
        if (clausula.posterior) hijos.push(parrafo([texto(clausula.posterior)]))
    }
    hijos.push(parrafo([texto(c.despedida)]), vacio(), vacio(), vacio())
    hijos.push(linea("______________________________________", { alineacion: AlignmentType.CENTER }))
    c.firma.forEach((l, i) => hijos.push(linea(l, { negrita: i === 0 || i === c.firma.length - 1, alineacion: AlignmentType.CENTER })))
    if (c.recepcion) {
        hijos.push(vacio(), vacio(), linea(c.recepcion.titulo, { negrita: true, despues: 120 }), parrafo([texto(c.recepcion.texto)]))
        for (const campo of c.recepcion.campos) hijos.push(linea(`${campo}: ______________________________________________`, { despues: 200 }))
    }
    const documento = new Document({
        creator: "GestorRH",
        title: "Carta de aviso de término de contrato",
        sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1200, bottom: 1200, left: 1300, right: 1300 } } }, children: hijos }]
    })
    return await Packer.toBuffer(documento)
}

module.exports = { wordCartaAviso }
