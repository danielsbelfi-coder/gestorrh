// Paquete BY: carta de amonestación en PDF (pdfkit, tamaño carta) y en Word (docx).
const { dibujarLogo, ajustar } = require("../shared/logo_empresa.js")

const MARGEN = 60
const ANCHO = 612 - MARGEN * 2
const ALTO = 792

function saltoSiFalta(doc, alto) {
    if (doc.y + alto > ALTO - MARGEN) doc.addPage()
}

function dibujarCartaAmonestacion(doc, c, { logo = null } = {}) {
    const anchoLogo = 140
    const altoLogo = dibujarLogo(doc, logo, { x: MARGEN + ANCHO - anchoLogo, y: MARGEN, anchoMax: anchoLogo, altoMax: 50, alinear: "derecha" })
    const anchoTexto = altoLogo ? ANCHO - anchoLogo - 10 : ANCHO
    c.encabezado.forEach((linea, i) => doc.font(i === 0 ? "Helvetica-Bold" : "Helvetica").fontSize(9).text(linea, MARGEN, i === 0 ? MARGEN : doc.y, { width: anchoTexto }))
    if (altoLogo) doc.y = Math.max(doc.y, MARGEN + altoLogo)
    doc.moveDown(1.5)
    doc.font("Helvetica-Bold").fontSize(13).text(c.titulo, MARGEN, doc.y, { width: ANCHO, align: "center" })
    doc.moveDown(1)
    doc.font("Helvetica").fontSize(10).text(c.lugarFecha, MARGEN, doc.y, { width: ANCHO, align: "right" })
    doc.moveDown(1)
    c.destinatario.forEach((linea, i) => doc.font(i === 1 ? "Helvetica-Bold" : "Helvetica").fontSize(10).text(linea, MARGEN, doc.y, { width: ANCHO }))
    doc.moveDown(1)
    doc.font("Helvetica-Bold").fontSize(10).text(c.asunto, MARGEN + 150, doc.y, { width: ANCHO - 150 })
    doc.moveDown(1)
    for (const p of c.parrafos) {
        saltoSiFalta(doc, 30)
        doc.font("Helvetica").fontSize(10).text(p, MARGEN, doc.y, { width: ANCHO, align: "justify" })
        doc.moveDown(0.8)
    }
    // Firma del empleador
    saltoSiFalta(doc, 150)
    doc.moveDown(3)
    const xFirma = MARGEN + ANCHO / 2 - 110
    doc.moveTo(xFirma, doc.y).lineTo(xFirma + 220, doc.y).lineWidth(0.5).stroke()
    doc.moveDown(0.3)
    for (const [i, linea] of [c.firma.empresa, c.firma.representante ? `pp. ${c.firma.representante}` : null, `RUT ${c.firma.rut}`].filter(Boolean).entries()) {
        doc.font(i === 0 ? "Helvetica-Bold" : "Helvetica").fontSize(9).text(linea, xFirma, doc.y, { width: 220, align: "center" })
    }
    doc.moveDown(1.5)
    doc.font("Helvetica").fontSize(8).text(`c.c.: ${c.copias.join("; ")}`, MARGEN, doc.y, { width: ANCHO })
    // Recepción
    saltoSiFalta(doc, 110)
    doc.moveDown(1.5)
    const y = doc.y
    doc.lineWidth(0.5).rect(MARGEN, y, ANCHO, 90).stroke()
    doc.font("Helvetica-Bold").fontSize(9).text("RECEPCIÓN DEL TRABAJADOR", MARGEN + 8, y + 8, { width: ANCHO - 16 })
    if (c.recepcion) {
        doc.font("Helvetica").fontSize(9).text(c.recepcion, MARGEN + 8, y + 24, { width: ANCHO - 16 })
    } else {
        doc.font("Helvetica").fontSize(9).text(`Recibí copia de esta carta: ${c.trabajador.nombre}, RUT ${c.trabajador.rut}.`, MARGEN + 8, y + 24, { width: ANCHO - 16 })
        doc.text("Firma: ______________________________        Fecha: ____ / ____ / ________", MARGEN + 8, y + 48, { width: ANCHO - 16 })
        doc.fontSize(8).text("Si el trabajador se niega a firmar: nombre, RUT y firma del testigo ____________________________________________", MARGEN + 8, y + 68, { width: ANCHO - 16 })
    }
    doc.y = y + 96
}

async function wordCartaAmonestacion(c, { logo = null } = {}) {
    const { Document, Packer, Paragraph, TextRun, AlignmentType, ImageRun, BorderStyle } = require("docx")
    const FUENTE = { font: "Arial", size: 20 }
    const t = (texto, extra = {}) => new TextRun({ text: texto, ...FUENTE, ...extra })
    const p = (runs, { alineacion = AlignmentType.JUSTIFIED, despues = 160, indent } = {}) => new Paragraph({ children: runs, alignment: alineacion, spacing: { after: despues }, indent })
    const hijos = []
    if (logo?.datos) {
        const { ancho, alto } = ajustar(logo, 170, 60)
        hijos.push(new Paragraph({ alignment: AlignmentType.RIGHT, children: [new ImageRun({ type: logo.tipo === "png" ? "png" : "jpg", data: Buffer.from(logo.datos), transformation: { width: Math.round(ancho), height: Math.round(alto) } })] }))
    }
    c.encabezado.forEach((linea, i) => hijos.push(p([t(linea, { bold: i === 0, size: 18 })], { alineacion: AlignmentType.LEFT, despues: 0 })))
    hijos.push(p([t(c.titulo, { bold: true, size: 26 })], { alineacion: AlignmentType.CENTER, despues: 240 }))
    hijos.push(p([t(c.lugarFecha)], { alineacion: AlignmentType.RIGHT, despues: 240 }))
    c.destinatario.forEach((linea, i) => hijos.push(p([t(linea, { bold: i === 1 })], { alineacion: AlignmentType.LEFT, despues: 0 })))
    hijos.push(p([t(c.asunto, { bold: true })], { alineacion: AlignmentType.LEFT, despues: 240, indent: { left: 3000 } }))
    for (const parrafo of c.parrafos) hijos.push(p(parrafo.split("\n").flatMap((linea, i) => (i === 0 ? [t(linea)] : [t(linea, { break: 1 })]))))
    hijos.push(p([]), p([]), p([]))
    hijos.push(p([t("______________________________")], { alineacion: AlignmentType.CENTER, despues: 0 }))
    for (const [i, linea] of [c.firma.empresa, c.firma.representante ? `pp. ${c.firma.representante}` : null, `RUT ${c.firma.rut}`].filter(Boolean).entries()) {
        hijos.push(p([t(linea, { bold: i === 0, size: 18 })], { alineacion: AlignmentType.CENTER, despues: 0 }))
    }
    hijos.push(p([]), p([t(`c.c.: ${c.copias.join("; ")}`, { size: 16 })], { alineacion: AlignmentType.LEFT }))
    const borde = { style: BorderStyle.SINGLE, size: 4, color: "000000" }
    const caja = (runs) => new Paragraph({ children: runs, border: { top: borde, bottom: borde, left: borde, right: borde }, spacing: { after: 0 } })
    hijos.push(caja([t("RECEPCIÓN DEL TRABAJADOR", { bold: true, size: 18 })]))
    if (c.recepcion) hijos.push(caja([t(c.recepcion, { size: 18 })]))
    else {
        hijos.push(caja([t(`Recibí copia de esta carta: ${c.trabajador.nombre}, RUT ${c.trabajador.rut}.`, { size: 18 })]))
        hijos.push(caja([t("Firma: ______________________________        Fecha: ____ / ____ / ________", { size: 18 })]))
        hijos.push(caja([t("Si el trabajador se niega a firmar: nombre, RUT y firma del testigo ______________________________", { size: 16 })]))
    }
    const documento = new Document({ creator: "GestorRH", title: c.titulo, sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1100, bottom: 1100, left: 1200, right: 1200 } } }, children: hijos }] })
    return await Packer.toBuffer(documento)
}

module.exports = { dibujarCartaAmonestacion, wordCartaAmonestacion }
