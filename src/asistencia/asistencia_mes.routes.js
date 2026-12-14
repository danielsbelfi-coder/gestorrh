// Paquete CI: /api/asistencia-mes (grilla de la asistencia del mes). Paquete CK: cierre y reapertura del mes.
// Paquete CR: descarga en Excel y PDF de lo que muestra la grilla (los trabajadores del filtro).
const express = require("express")
const PDFDocument = require("pdfkit")
const { mesAsistencia } = require("./asistencia_mes.service.js")
const { cerrarMes, reabrirMes } = require("./cierre_asistencia.service.js")
const { hojasExcel, dibujarPdfAsistencia } = require("./exportar_asistencia_mes.js")
const { Empresa } = require("../shared/associations.js")
const { logoDeEmpresa, dibujarLogo } = require("../shared/logo_empresa.js")
const router = express.Router()

// Datos de la grilla con solo los trabajadores pedidos (?ids=1,2,3, en el orden de la pantalla) y la descripción del
// filtro (?filtro=…), para el título del archivo.
async function datosParaDescargar(consulta, empresasPermitidas) {
    const datos = await mesAsistencia(consulta, empresasPermitidas)
    if (consulta.ids) {
        const ids = String(consulta.ids).split(",").map(Number).filter(Number.isInteger)
        const porId = new Map(datos.trabajadores.map((t) => [t.trabajador_id, t]))
        datos.trabajadores = ids.map((id) => porId.get(id)).filter(Boolean)
    }
    const empresa = await Empresa.findByPk(datos.empresa_id)
    const ahora = new Date().toLocaleString("es-CL", { timeZone: "America/Santiago", dateStyle: "short", timeStyle: "short" })
    return { datos, opciones: { empresa, filtro: String(consulta.filtro ?? "").slice(0, 300), generado: ahora } }
}

const nombreArchivo = (datos, extension) => `asistencia-${datos.anio}-${String(datos.mes).padStart(2, "0")}.${extension}`

router.get("/", async (req, res) => res.status(200).json(await mesAsistencia(req.query ?? {}, req.empresasPermitidas)))
router.get("/excel", async (req, res) => {
    const { crearXlsx } = require("../shared/xlsx_minimo.js")
    const { datos, opciones } = await datosParaDescargar(req.query ?? {}, req.empresasPermitidas)
    res.attachment(nombreArchivo(datos, "xlsx"))
    res.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").send(await crearXlsx(hojasExcel(datos, opciones)))
})
router.get("/pdf", async (req, res) => {
    const { datos, opciones } = await datosParaDescargar(req.query ?? {}, req.empresasPermitidas)
    const logo = await logoDeEmpresa(datos.empresa_id)
    const doc = new PDFDocument({ size: "LETTER", layout: "landscape", margin: 28 })
    res.attachment(nombreArchivo(datos, "pdf"))
    res.type("application/pdf")
    doc.pipe(res)
    dibujarPdfAsistencia(doc, datos, { ...opciones, logo, dibujarLogo })
    doc.end()
})
router.post("/cerrar", async (req, res) => res.status(200).json(await cerrarMes(req.body ?? {}, req.empresasPermitidas, req.usuario.id)))
router.post("/reabrir", async (req, res) => res.status(200).json(await reabrirMes(req.body ?? {}, req.empresasPermitidas, req.usuario.id)))

module.exports = router
