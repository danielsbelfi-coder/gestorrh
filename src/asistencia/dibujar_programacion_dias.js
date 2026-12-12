// Paquete CG: calendario del mes de un chofer del art. 25 (PDF tamaño carta): qué días trabaja y cuáles descansa.
const { dibujarLogo } = require("../shared/logo_empresa.js")

const MARGEN = 50
const ANCHO = 612 - MARGEN * 2
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]
const SEMANA = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]

function dibujarCalendarioChofer(doc, { empresa, fila, anio, mes, dias }, { logo = null } = {}) {
    const anchoLogo = 130
    const altoLogo = dibujarLogo(doc, logo, { x: MARGEN + ANCHO - anchoLogo, y: MARGEN, anchoMax: anchoLogo, altoMax: 45, alinear: "derecha" })
    doc.font("Helvetica-Bold").fontSize(10).text(empresa.razon_social, MARGEN, MARGEN, { width: ANCHO - anchoLogo - 10 })
    doc.font("Helvetica").fontSize(9).text(`RUT ${empresa.rut}-${empresa.dv}`, { width: ANCHO - anchoLogo - 10 })
    doc.y = Math.max(doc.y, MARGEN + altoLogo) + 18
    doc.font("Helvetica-Bold").fontSize(14).text(`Programación de días de trabajo y descanso · ${MESES[mes - 1]} de ${anio}`, MARGEN, doc.y, { width: ANCHO, align: "center" })
    doc.moveDown(0.6)
    doc.font("Helvetica").fontSize(10).text(`Trabajador: ${fila.nombre} · RUT ${fila.rut}`, MARGEN, doc.y, { width: ANCHO, align: "center" })
    doc.fontSize(9).fillColor("#555").text("Jornada del artículo 25 del Código del Trabajo: las horas de cada día dependen de los servicios asignados.", MARGEN, doc.y + 2, { width: ANCHO, align: "center" }).fillColor("black")
    doc.moveDown(1.2)

    // Grilla semanal (lunes a domingo).
    const columna = ANCHO / 7
    const altoCelda = 54
    let y = doc.y
    SEMANA.forEach((nombre, i) => {
        doc.rect(MARGEN + i * columna, y, columna, 18).fillAndStroke("#e8eef5", "#999")
        doc.fillColor("black").font("Helvetica-Bold").fontSize(8).text(nombre, MARGEN + i * columna, y + 5, { width: columna, align: "center" })
    })
    y += 18
    const primero = dias[0].diaSemana
    let celda = primero - 1
    for (const d of dias) {
        const x = MARGEN + (celda % 7) * columna
        const yy = y + Math.floor(celda / 7) * altoCelda
        const prog = fila.dias.find((f) => f.fecha === d.fecha)
        const color = !prog?.aplica ? "#f2f2f2" : prog.trabaja === true ? "#dff3e4" : prog.trabaja === false ? "#fde8e8" : "#ffffff"
        doc.rect(x, yy, columna, altoCelda).fillAndStroke(color, "#999")
        doc.fillColor("black").font("Helvetica-Bold").fontSize(11).text(String(d.dia), x + 5, yy + 4)
        const texto = !prog?.aplica ? "—" : prog.trabaja === true ? "TRABAJA" : prog.trabaja === false ? "DESCANSA" : "Sin programar"
        doc.font(prog?.trabaja === null || !prog?.aplica ? "Helvetica" : "Helvetica-Bold").fontSize(9).text(texto, x, yy + 26, { width: columna, align: "center" })
        celda++
    }
    const semanas = Math.ceil((primero - 1 + dias.length) / 7)
    doc.y = y + semanas * altoCelda + 14
    doc.font("Helvetica").fontSize(9).text(`Días de trabajo: ${fila.trabaja} · Días de descanso: ${fila.descansa}${fila.sin_programar ? ` · Sin programar: ${fila.sin_programar}` : ""}`, MARGEN, doc.y, { width: ANCHO })
    doc.fontSize(8).fillColor("#555").text("La programación puede ajustarse por necesidades del servicio, informándose al trabajador. «—»: día fuera del contrato o sin jornada del art. 25.", MARGEN, doc.y + 4, { width: ANCHO }).fillColor("black")

    // Recepción
    doc.y = Math.max(doc.y + 40, 640)
    const xFirma = MARGEN + ANCHO / 2 - 110
    doc.moveTo(xFirma, doc.y).lineTo(xFirma + 220, doc.y).lineWidth(0.5).stroke()
    doc.font("Helvetica").fontSize(9).text("Recibí copia · firma del trabajador", xFirma, doc.y + 4, { width: 220, align: "center" })
    doc.text("Fecha: ____ / ____ / ________", xFirma, doc.y + 6, { width: 220, align: "center" })
}

module.exports = { dibujarCalendarioChofer }
