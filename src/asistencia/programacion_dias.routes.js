// Paquete CG: /api/programacion-dias (días de trabajo y descanso de los choferes del art. 25).
const express = require("express")
const PDFDocument = require("pdfkit")
const servicio = require("./programacion_dias.service.js")
const { dibujarCalendarioChofer } = require("./dibujar_programacion_dias.js")
const { logoDeEmpresa } = require("../shared/logo_empresa.js")
const router = express.Router()

router.get("/", async (req, res) => res.status(200).json(await servicio.mesProgramacion(req.query ?? {}, req.empresasPermitidas)))
router.put("/", async (req, res) => res.status(200).json(await servicio.guardarDias(req.body ?? {}, req.empresasPermitidas, req.usuario.id)))
router.post("/patron", async (req, res) => res.status(200).json(await servicio.aplicarPatron(req.body ?? {}, req.empresasPermitidas, req.usuario.id)))
router.post("/planilla", async (req, res) => res.status(200).json(await servicio.importarPlanilla(req.body ?? {}, req.empresasPermitidas, req.usuario.id)))
router.get("/excel", async (req, res) => {
    const { archivo, nombre } = await servicio.excelMes(req.query ?? {}, req.empresasPermitidas)
    res.attachment(nombre)
    res.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").send(archivo)
})
router.get("/pdf", async (req, res) => {
    const datos = await servicio.calendarioChofer(req.query ?? {}, req.empresasPermitidas)
    const logo = await logoDeEmpresa(datos.empresa.id)
    const doc = new PDFDocument({ size: "LETTER", margin: 50 })
    res.attachment(`programacion-${datos.fila.rut}-${datos.anio}-${String(datos.mes).padStart(2, "0")}.pdf`)
    res.type("application/pdf")
    doc.pipe(res)
    dibujarCalendarioChofer(doc, datos, { logo })
    doc.end()
})

module.exports = router
