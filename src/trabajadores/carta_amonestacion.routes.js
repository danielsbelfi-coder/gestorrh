// Paquete BY: /api/cartas-amonestacion.
const express = require("express")
const PDFDocument = require("pdfkit")
const servicio = require("./carta_amonestacion.service.js")
const { dibujarCartaAmonestacion, wordCartaAmonestacion } = require("./dibujar_carta_amonestacion.js")
const { logoDeEmpresa } = require("../shared/logo_empresa.js")

const router = express.Router()

router.get("/plantillas", async (req, res) => res.status(200).json(await servicio.listarPlantillas(req.query.empresa_id, req.empresasPermitidas)))
router.post("/plantillas", async (req, res) => res.status(201).json(await servicio.guardarPlantilla(null, req.body ?? {}, req.empresasPermitidas, req.usuario.id)))
router.put("/plantillas/:id", async (req, res) => res.status(200).json(await servicio.guardarPlantilla(req.params.id, req.body ?? {}, req.empresasPermitidas, req.usuario.id)))
router.delete("/plantillas/:id", async (req, res) => res.status(200).json(await servicio.eliminarPlantilla(req.params.id, req.empresasPermitidas, req.usuario.id)))
router.post("/vista-previa", async (req, res) => res.status(200).json(await servicio.vistaPrevia(req.body ?? {}, req.empresasPermitidas)))

router.get("/", async (req, res) => res.status(200).json(await servicio.listarCartas(req.query ?? {}, req.empresasPermitidas)))
router.post("/", async (req, res) => res.status(201).json(await servicio.crearCarta(req.body ?? {}, req.empresasPermitidas, req.usuario.id)))
router.put("/:id", async (req, res) => res.status(200).json(await servicio.corregirCarta(req.params.id, req.body ?? {}, req.empresasPermitidas, req.usuario.id)))
router.patch("/:id/emitir", async (req, res) => res.status(200).json(await servicio.emitirCarta(req.params.id, req.empresasPermitidas, req.usuario.id)))
router.patch("/:id/entrega", async (req, res) => res.status(200).json(await servicio.registrarEntrega(req.params.id, req.body ?? {}, req.empresasPermitidas, req.usuario.id)))
router.patch("/:id/anular", async (req, res) => res.status(200).json(await servicio.anularCarta(req.params.id, req.body?.motivo, req.empresasPermitidas, req.usuario.id)))

router.get("/:id/documento", async (req, res) => {
    const datos = await servicio.documentoCarta(req.params.id, req.empresasPermitidas)
    const logo = await logoDeEmpresa(datos.empresaId)
    const doc = new PDFDocument({ size: "LETTER", margin: 60 })
    res.attachment(`${datos.archivo}.pdf`)
    doc.pipe(res)
    dibujarCartaAmonestacion(doc, datos, { logo })
    doc.end()
})
router.get("/:id/word", async (req, res) => {
    const datos = await servicio.documentoCarta(req.params.id, req.empresasPermitidas)
    const logo = await logoDeEmpresa(datos.empresaId)
    res.attachment(`${datos.archivo}.docx`)
    res.type("application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    res.send(await wordCartaAmonestacion(datos, { logo }))
})

module.exports = router
