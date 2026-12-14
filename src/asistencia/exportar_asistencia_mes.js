// Paquete CR: «Asistencia del mes» descargable en Excel y PDF, con los mismos colores que la grilla de la pantalla y
// solo los trabajadores que deja el filtro. Funciones puras (los datos vienen de mesAsistencia).

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]

// Colores (fondo, letra) como en la pantalla (public/css/app.css, paquetes CI, CM y CN).
const COLORES = {
    T: ["DFF3E4", "116329"],
    T_especial: ["DFF3E4", "CF222E"],
    D: ["FDE8E8", "A40E26"],
    descanso_especial: ["FDE8E8", "CF222E"],
    F: ["CF222E", "FFFFFF"],
    P: ["E6F1FB", "0C447C"],
    S: ["FAEEDA", "633806"],
    V: ["E1F5EE", "085041"],
    L: ["EEEDFE", "3C3489"],
    A: ["FAEEDA", "633806"],
    fuera: ["EEEEEE", "999999"],
    sin_programar: ["FFFFFF", "999999"]
}
// Letra de una marca pendiente (hueca en pantalla): fondo blanco y la letra en su color (la F, en rojo).
const LETRA_PENDIENTE = { F: "CF222E", P: "0C447C", S: "633806", A: "633806", V: "085041", L: "3C3489" }

const esDomingo = (fecha) => new Date(`${fecha}T12:00:00Z`).getUTCDay() === 0

// Qué se muestra en el día: { texto, clave (para el color), pendiente }. Misma lógica que estadoDelDia en pantalla.
function claveDelDia(d) {
    const especial = Boolean(d.feriado) || esDomingo(d.fecha)
    if (d.esperado === "fuera_contrato") return { texto: "", clave: "fuera" }
    if (d.letra) {
        const pendiente = d.marca?.estado === "pendiente"
        return { texto: pendiente ? `${d.letra}*` : d.letra, clave: d.letra, pendiente }
    }
    const trabaja = d.programado === true || (d.programado !== false && !d.art25 && d.esperado !== "turnos" && !["libre", "feriado"].includes(d.esperado))
    const descansa = d.programado === false || (d.programado !== true && ["libre", "feriado"].includes(d.esperado))
    if (trabaja) return { texto: "T", clave: especial ? "T_especial" : "T" }
    if (descansa) return especial ? { texto: "•", clave: "descanso_especial" } : { texto: "D", clave: "D" }
    return { texto: "", clave: "sin_programar" }
}

function colorDe({ clave, pendiente }) {
    if (pendiente) return { fondo: "FFFFFF", letra: LETRA_PENDIENTE[clave] ?? "333333" }
    const [fondo, letra] = COLORES[clave] ?? COLORES.sin_programar
    return { fondo, letra }
}

const textoCierre = (t) => (t.cerrado ? "Cerrada" : t.totales.pendientes > 0 ? `${t.totales.pendientes} pend.` : "")
const feriadosDe = (datos) => datos.dias.map((_, i) => datos.trabajadores.map((t) => t.dias[i]?.feriado).find(Boolean) ?? null)

const LEYENDA = [
    ["T", "Trabaja (en rojo: domingo o feriado)"],
    ["D", "Descanso"],
    ["•", "Domingo o feriado de descanso"],
    ["F", "Falla"],
    ["P", "Permiso con goce"],
    ["S", "Permiso sin goce"],
    ["V", "Vacaciones"],
    ["L", "Licencia médica"],
    ["A", "Atraso"],
    ["*", "Pendiente de aprobación (por ejemplo F*)"],
    ["(vacío)", "Chofer art. 25 sin programar"],
    ["(gris)", "Fuera de contrato"]
]

function tituloDe(datos) {
    return `Asistencia de ${MESES[datos.mes - 1]} de ${datos.anio}`
}

// ---------- Excel ----------

function hojasExcel(datos, { empresa, filtro, generado }) {
    const feriados = feriadosDe(datos)
    const fijas = ["RUT", "Trabajador", "Cargo", "Centro de costo"]
    const totales = ["F", "P", "S", "V", "L", "Atraso (min)", "Cierre"]
    const encabezado = [...fijas, ...datos.dias.map((d) => `${d.dia} ${d.corto}`), ...totales]
    const celdas = []
    const filas = [encabezado, ...datos.trabajadores.map((t, i) => {
        celdas[i + 1] = t.dias.map(claveDelDia)
        return [
            t.rut, t.nombre, t.cargo ?? "", t.centro?.nombre ?? "",
            ...celdas[i + 1].map((c) => c.texto),
            t.totales.fallas || "", t.totales.permisos || "", t.totales.sin_goce || "", t.totales.vacaciones || "", t.totales.licencias || "",
            t.totales.minutos_atraso || "", textoCierre(t)
        ]
    })]
    const primerDia = fijas.length
    const ultimoDia = primerDia + datos.dias.length - 1
    const estiloCelda = (i, j) => {
        if (i === 0) {
            const indice = j - primerDia
            const especial = j >= primerDia && j <= ultimoDia && (feriados[indice] || datos.dias[indice].diaSemana === 7)
            return { negrita: true, centrado: j >= primerDia, fondo: "E8EEF5", letra: especial ? "CF222E" : undefined, borde: true }
        }
        if (j < primerDia || j > ultimoDia) return null
        return { ...colorDe(celdas[i][j - primerDia]), negrita: true, centrado: true, borde: true }
    }
    const info = [
        ["Dato", "Valor"],
        ["Empresa", `${empresa.razon_social} (RUT ${empresa.rut}-${empresa.dv})`],
        ["Mes", tituloDe(datos)],
        ["Filtro", filtro || "Todos los trabajadores"],
        ["Trabajadores", datos.trabajadores.length],
        ["Generado", generado],
        ...feriados.map((f, i) => (f ? ["Feriado", `${datos.dias[i].dia} de ${MESES[datos.mes - 1]}: ${f}`] : null)).filter(Boolean),
        ["", ""],
        ["Clave", "Significado"],
        ...LEYENDA
    ]
    return [
        { nombre: "Asistencia", filas, anchos: [12, 32, 20, 18, ...datos.dias.map(() => 5), 4, 4, 4, 4, 4, 11, 10], estiloCelda, columnasFijas: 2 },
        { nombre: "Información", filas: info, anchos: [16, 80] }
    ]
}

// ---------- PDF (carta horizontal) ----------

const PAGINA = { ancho: 792, alto: 612, margen: 28 }

function dibujarPdfAsistencia(doc, datos, { empresa, filtro, generado, logo = null, dibujarLogo = null }) {
    const { ancho, alto, margen } = PAGINA
    const util = ancho - margen * 2
    const anchoNombre = 150
    const columnasTotales = [["F", (t) => t.totales.fallas], ["P", (t) => t.totales.permisos], ["S", (t) => t.totales.sin_goce], ["V", (t) => t.totales.vacaciones], ["L", (t) => t.totales.licencias], ["Atr.", (t) => t.totales.minutos_atraso], ["Cierre", textoCierre]]
    const anchosTotales = [16, 16, 16, 16, 16, 24, 36]
    const anchoTotales = anchosTotales.reduce((s, a) => s + a, 0)
    const anchoDia = Math.min(18, (util - anchoNombre - anchoTotales) / datos.dias.length)
    const altoFila = 15
    const feriados = feriadosDe(datos)
    const hex = (c) => `#${c}`

    const encabezadoPagina = () => {
        let altoLogo = 0
        if (logo && dibujarLogo) altoLogo = dibujarLogo(doc, logo, { x: ancho - margen - 110, y: margen, anchoMax: 110, altoMax: 34, alinear: "derecha" })
        doc.fillColor("black").font("Helvetica-Bold").fontSize(9).text(empresa.razon_social, margen, margen, { width: util - 120 })
        doc.font("Helvetica").fontSize(8).text(`RUT ${empresa.rut}-${empresa.dv}`, { width: util - 120 })
        doc.font("Helvetica-Bold").fontSize(12).text(tituloDe(datos), margen, Math.max(doc.y, margen + altoLogo) + 4, { width: util })
        doc.font("Helvetica").fontSize(7.5).fillColor("#555")
            .text(`${filtro ? `Filtro: ${filtro} · ` : ""}${datos.trabajadores.length} trabajador(es) · Generado el ${generado}`, { width: util })
            .fillColor("black")
        let y = doc.y + 5
        // Encabezado de la tabla.
        doc.rect(margen, y, util, altoFila * 1.6).fill("#e8eef5")
        doc.fillColor("black").font("Helvetica-Bold").fontSize(7).text("Trabajador", margen + 3, y + 7, { width: anchoNombre - 6 })
        datos.dias.forEach((d, i) => {
            const x = margen + anchoNombre + i * anchoDia
            const especial = feriados[i] || d.diaSemana === 7
            doc.fillColor(especial ? "#cf222e" : "black").font("Helvetica-Bold").fontSize(6.5)
                .text(String(d.dia), x, y + 3, { width: anchoDia, align: "center" })
                .font("Helvetica").fontSize(5.5).text(d.corto, x, y + 12, { width: anchoDia, align: "center" })
        })
        let x = margen + anchoNombre + datos.dias.length * anchoDia
        columnasTotales.forEach(([titulo], k) => {
            doc.fillColor("black").font("Helvetica-Bold").fontSize(6.5).text(titulo, x, y + 7, { width: anchosTotales[k], align: "center" })
            x += anchosTotales[k]
        })
        return y + altoFila * 1.6
    }

    const leyenda = (y) => {
        doc.font("Helvetica-Bold").fontSize(7).fillColor("black").text("Claves:", margen, y)
        let x = margen + 34
        for (const [clave, texto] of LEYENDA) {
            const ancho = doc.widthOfString(`${clave} ${texto}`) + 12
            if (x + ancho > margen + util) {
                x = margen + 34
                y += 10
            }
            doc.font("Helvetica-Bold").text(clave, x, y, { continued: true }).font("Helvetica").text(` ${texto}`)
            x += ancho
        }
        const lista = feriados.map((f, i) => (f ? `${datos.dias[i].dia}: ${f}` : null)).filter(Boolean)
        if (lista.length) doc.font("Helvetica").fontSize(7).text(`Feriados: ${lista.join(" · ")}`, margen, y + 11, { width: util })
    }

    let pagina = 1
    // El número de página va en el margen inferior: sin margen abajo mientras se escribe, para que pdfkit no agregue hoja.
    const pie = () => {
        const margenAbajo = doc.page.margins.bottom
        doc.page.margins.bottom = 0
        doc.font("Helvetica").fontSize(7).fillColor("#777").text(`Página ${pagina}`, margen, alto - margen + 6, { width: util, align: "right", lineBreak: false }).fillColor("black")
        doc.page.margins.bottom = margenAbajo
    }
    let y = encabezadoPagina()
    datos.trabajadores.forEach((t, fila) => {
        if (y + altoFila > alto - margen - 34) {
            pie()
            doc.addPage({ size: "LETTER", layout: "landscape", margin: margen })
            pagina++
            y = encabezadoPagina()
        }
        if (fila % 2 === 1) doc.rect(margen, y, util, altoFila).fill("#f7f9fb")
        doc.fillColor("black").font("Helvetica").fontSize(6.8)
            .text(t.nombre, margen + 3, y + 2, { width: anchoNombre - 6, height: 8, ellipsis: true, lineBreak: false })
        doc.fontSize(5.3).fillColor("#666").text([t.rut, t.cargo].filter(Boolean).join(" · "), margen + 3, y + 9, { width: anchoNombre - 6, height: 6, ellipsis: true, lineBreak: false })
        t.dias.forEach((d, i) => {
            const c = claveDelDia(d)
            const { fondo, letra } = colorDe(c)
            const x = margen + anchoNombre + i * anchoDia + 0.8
            doc.lineWidth(c.pendiente ? 0.8 : 0.3).rect(x, y + 1.5, anchoDia - 1.6, altoFila - 3)
            if (c.pendiente) doc.dash(1.2, { space: 1 }).fillAndStroke(hex(fondo), hex(letra)).undash()
            else doc.fillAndStroke(hex(fondo), "#c8c8c8")
            if (c.texto) doc.fillColor(hex(letra)).font("Helvetica-Bold").fontSize(6.5).text(c.texto, x, y + 4.5, { width: anchoDia - 1.6, align: "center", lineBreak: false })
        })
        let x = margen + anchoNombre + datos.dias.length * anchoDia
        columnasTotales.forEach(([, valor], k) => {
            const v = valor(t)
            doc.fillColor(k === 6 && t.cerrado ? "#116329" : "black").font("Helvetica").fontSize(6.5).text(v ? String(v) : "", x, y + 4.5, { width: anchosTotales[k], align: "center", lineBreak: false })
            x += anchosTotales[k]
        })
        y += altoFila
    })
    doc.lineWidth(0.5).moveTo(margen, y + 2).lineTo(margen + util, y + 2).stroke("#999")
    if (y + 40 > alto - margen) {
        pie()
        doc.addPage({ size: "LETTER", layout: "landscape", margin: margen })
        pagina++
        y = margen
    }
    leyenda(y + 8)
    pie()
}

module.exports = { claveDelDia, colorDe, hojasExcel, dibujarPdfAsistencia, tituloDe }
