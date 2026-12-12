// Paquete BV: /api/anticipos.
const express = require("express")
const servicio = require("./anticipo.service.js")

const router = express.Router()

router.get("/", async (req, res) => res.status(200).json(await servicio.anticiposDelMes(req.query ?? {}, req.empresasPermitidas, req.usuario.id)))
router.post("/", async (req, res) => res.status(200).json(await servicio.registrarAnticipos(req.body ?? {}, req.empresasPermitidas, req.usuario.id)))
router.post("/montos", async (req, res) => res.status(200).json(await servicio.importarMontos(req.body ?? {}, req.empresasPermitidas, req.usuario.id)))
router.get("/nomina-bancaria", async (req, res) => res.status(200).json(await servicio.nominaAnticipos(req.query ?? {}, req.empresasPermitidas, req.usuario.id)))
router.get("/informe.xlsx", async (req, res) => {
    const { archivo, nombre } = await servicio.excelAnticipos(req.query ?? {}, req.empresasPermitidas, req.usuario.id)
    res.attachment(nombre)
    res.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    res.status(200).send(archivo)
})
router.delete("/:id", async (req, res) => res.status(200).json(await servicio.eliminarAnticipo(req.params.id, req.empresasPermitidas, req.usuario.id)))

module.exports = router
