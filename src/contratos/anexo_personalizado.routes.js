// Paquete BP: /api/anexos-personalizados (plantillas de la empresa y anexos de los contratos).
const express = require("express")
const PDFDocument = require("pdfkit")
const servicio = require("./anexo_personalizado.service.js")
const { dibujarContrato } = require("./dibujar_contrato.js")
const { wordAnexoPersonalizado } = require("./word_anexo_personalizado.js")
const { logoDeEmpresa } = require("../shared/logo_empresa.js")

const router = express.Router()

router.get("/campos", (req, res) => res.status(200).json(servicio.campos()))
router.get("/plantillas", async (req, res) => res.status(200).json(await servicio.listarPlantillas(req.query.empresa_id, req.empresasPermitidas)))
router.post("/plantillas", async (req, res) => res.status(201).json(await servicio.guardarPlantilla(null, req.body ?? {}, req.empresasPermitidas, req.usuario.id)))
router.put("/plantillas/:id", async (req, res) => res.status(200).json(await servicio.guardarPlantilla(req.params.id, req.body ?? {}, req.empresasPermitidas, req.usuario.id)))
router.delete("/plantillas/:id", async (req, res) => res.status(200).json(await servicio.eliminarPlantilla(req.params.id, req.empresasPermitidas, req.usuario.id)))
router.get("/vista-previa", async (req, res) => res.status(200).json(await servicio.vistaPrevia(req.query, req.empresasPermitidas)))

router.get("/", async (req, res) => res.status(200).json(await servicio.listarDeContrato(req.query.contrato_id, req.empresasPermitidas)))
router.post("/", async (req, res) => res.status(201).json(await servicio.crearAnexo(req.body ?? {}, req.empresasPermitidas, req.usuario.id)))
router.put("/:id", async (req, res) => res.status(200).json(await servicio.corregirAnexo(req.params.id, req.body ?? {}, req.empresasPermitidas, req.usuario.id)))
router.patch("/:id/firmar", async (req, res) => res.status(200).json(await servicio.firmarAnexo(req.params.id, req.body ?? {}, req.empresasPermitidas, req.usuario.id)))
router.patch("/:id/anular", async (req, res) => res.status(200).json(await servicio.anularAnexo(req.params.id, req.body?.motivo, req.empresasPermitidas, req.usuario.id)))
router.delete("/:id", async (req, res) => res.status(200).json(await servicio.descartarAnexo(req.params.id, req.empresasPermitidas, req.usuario.id)))

router.get("/:id/documento", async (req, res) => {
    const datos = await servicio.documentoAnexo(req.params.id, req.empresasPermitidas)
    const logo = await logoDeEmpresa(datos.empresaId)
    const doc = new PDFDocument({ size: "LETTER", margin: 50 })
    res.attachment(`${datos.archivo}.pdf`)
    doc.pipe(res)
    dibujarContrato(doc, datos, { logo })
    doc.end()
})
router.get("/:id/word", async (req, res) => {
    const datos = await servicio.documentoAnexo(req.params.id, req.empresasPermitidas)
    const logo = await logoDeEmpresa(datos.empresaId)
    res.attachment(`${datos.archivo}.docx`)
    res.type("application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    res.send(await wordAnexoPersonalizado(datos, { logo }))
})

module.exports = router
