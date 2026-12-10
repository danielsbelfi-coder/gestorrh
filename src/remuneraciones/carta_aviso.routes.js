// Paquete BF: /api/cartas-aviso (cartas de aviso de término, art. 162).
const express = require("express")
const PDFDocument = require("pdfkit")
const servicio = require("./carta_aviso.service.js")
const { dibujarCartaAviso } = require("./dibujar_carta_aviso.js")
const { wordCartaAviso } = require("./word_carta_aviso.js")
const { logoDeEmpresa } = require("../shared/logo_empresa.js")

const router = express.Router()

router.get("/trabajador/:id", async (req, res) => {
    res.status(200).json(await servicio.borradorCarta(req.params.id, req.empresasPermitidas, req.usuario.id))
})
router.post("/", async (req, res) => {
    const resultado = await servicio.generarCarta(req.body ?? {}, req.empresasPermitidas, req.usuario.id)
    res.status(resultado.confirmado ? 201 : 200).json(resultado)
})
router.get("/:id/pdf", async (req, res) => {
    const { contenido, nombre, empresaId } = await servicio.documentoCarta(req.params.id, req.empresasPermitidas, req.usuario.id)
    const logo = await logoDeEmpresa(empresaId)
    const doc = new PDFDocument({ size: "LETTER", margin: 60, info: { Title: "Carta de aviso de término de contrato" } })
    res.attachment(`${nombre}.pdf`)
    doc.pipe(res)
    dibujarCartaAviso(doc, contenido, { logo })
    doc.end()
})
router.get("/:id/word", async (req, res) => {
    const { contenido, nombre, empresaId } = await servicio.documentoCarta(req.params.id, req.empresasPermitidas, req.usuario.id)
    const logo = await logoDeEmpresa(empresaId)
    res.attachment(`${nombre}.docx`)
    res.type("application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    res.send(await wordCartaAviso(contenido, { logo }))
})
router.patch("/:id/entrega", async (req, res) => {
    res.status(200).json(await servicio.registrarEntrega(req.params.id, req.body ?? {}, req.empresasPermitidas, req.usuario.id))
})
router.patch("/:id/anular", async (req, res) => {
    res.status(200).json(await servicio.anularCarta(req.params.id, req.body ?? {}, req.empresasPermitidas, req.usuario.id))
})

module.exports = router
