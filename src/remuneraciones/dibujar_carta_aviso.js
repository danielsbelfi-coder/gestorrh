const { dibujarLogo } = require("../shared/logo_empresa.js")
// Paquete BF: dibuja en PDF (pdfkit, tamaño carta) el contenido de armar_carta_aviso.js.
const MARGEN = 60
const ANCHO = 612 - MARGEN * 2
const ALTO = 792

const pesos = (monto) => `${monto < 0 ? "-" : ""}$${Math.abs(Math.round(Number(monto))).toLocaleString("es-CL")}`

function saltoSiFalta(doc, alto) {
    if (doc.y + alto > ALTO - MARGEN) doc.addPage()
}

function parrafo(doc, texto, opciones = {}) {
    doc.font("Helvetica").fontSize(10).text(texto, MARGEN, doc.y, { width: ANCHO, align: "justify", ...opciones })
    doc.moveDown(0.8)
}

function tabla(doc, filas, total) {
    const anchoMonto = 90
    const anchoConcepto = ANCHO - anchoMonto
    const fila = (concepto, monto, negrita) => {
        doc.font(negrita ? "Helvetica-Bold" : "Helvetica").fontSize(9)
        const alto = Math.max(doc.heightOfString(concepto, { width: anchoConcepto - 10 }), 10) + 8
        saltoSiFalta(doc, alto)
        const y = doc.y
        doc.lineWidth(0.5).rect(MARGEN, y, anchoConcepto, alto).stroke().rect(MARGEN + anchoConcepto, y, anchoMonto, alto).stroke()
        doc.text(concepto, MARGEN + 5, y + 4, { width: anchoConcepto - 10 })
        doc.text(monto, MARGEN + anchoConcepto + 5, y + 4, { width: anchoMonto - 10, align: "right" })
        doc.y = y + alto
    }
    fila("CONCEPTO", "MONTO", true)
    for (const [concepto, monto] of filas) fila(concepto, pesos(monto), false)
    fila(total.texto, pesos(total.monto), true)
    doc.moveDown(0.8)
}

// Paquete BL: logo de la empresa arriba a la derecha (opcional), junto al encabezado del empleador.
function dibujarCartaAviso(doc, c, { logo = null } = {}) {
    const anchoLogo = 140
    const altoLogo = dibujarLogo(doc, logo, { x: MARGEN + ANCHO - anchoLogo, y: MARGEN, anchoMax: anchoLogo, altoMax: 50, alinear: "derecha" })
    const anchoTexto = altoLogo ? ANCHO - anchoLogo - 10 : ANCHO
    doc.font("Helvetica-Bold").fontSize(10)
    c.encabezado.forEach((linea, i) => doc.font(i === 0 ? "Helvetica-Bold" : "Helvetica").text(linea, MARGEN, i === 0 ? MARGEN : doc.y, { width: anchoTexto }))
    if (altoLogo) doc.y = Math.max(doc.y, MARGEN + altoLogo)
    doc.moveDown(1.2)
    doc.font("Helvetica").fontSize(10).text(c.lugarFecha, MARGEN, doc.y, { width: ANCHO, align: "right" })
    doc.moveDown(1.2)
    c.destinatario.forEach((linea, i) => doc.font(i === 1 || i === c.destinatario.length - 1 ? "Helvetica-Bold" : "Helvetica").text(linea, MARGEN, doc.y, { width: ANCHO }))
    doc.moveDown(1)
    doc.font("Helvetica-Bold").fontSize(10).text(c.referencia, MARGEN + 150, doc.y, { width: ANCHO - 150, align: "justify" })
    doc.moveDown(1)
    parrafo(doc, c.saludo)
    parrafo(doc, c.introduccion)
    for (const clausula of c.clausulas) {
        saltoSiFalta(doc, 40)
        doc.font("Helvetica-Bold").fontSize(10).text(`${clausula.ordinal}: ${clausula.titulo}. `, MARGEN, doc.y, { width: ANCHO, align: "justify", continued: true })
        doc.font("Helvetica").text(clausula.texto, { width: ANCHO, align: "justify" })
        doc.moveDown(0.8)
        if (clausula.tabla?.length) tabla(doc, clausula.tabla, clausula.total)
        if (clausula.posterior) parrafo(doc, clausula.posterior)
    }
    parrafo(doc, c.despedida)

    saltoSiFalta(doc, 130)
    const y = doc.y + 55
    doc.lineWidth(0.5).moveTo(MARGEN + ANCHO / 2 - 120, y).lineTo(MARGEN + ANCHO / 2 + 120, y).stroke()
    doc.y = y + 5
    c.firma.forEach((linea, i) => doc.font(i === 0 || i === c.firma.length - 1 ? "Helvetica-Bold" : "Helvetica").fontSize(10).text(linea, MARGEN, doc.y, { width: ANCHO, align: "center" }))

    if (c.recepcion) {
        saltoSiFalta(doc, 170)
        doc.moveDown(2)
        doc.font("Helvetica-Bold").fontSize(10).text(c.recepcion.titulo, MARGEN, doc.y, { width: ANCHO })
        doc.moveDown(0.5)
        parrafo(doc, c.recepcion.texto)
        for (const campo of c.recepcion.campos) {
            doc.font("Helvetica").fontSize(10).text(`${campo}: ______________________________________________`, MARGEN, doc.y, { width: ANCHO })
            doc.moveDown(0.9)
        }
    }
}

module.exports = { dibujarCartaAviso }
