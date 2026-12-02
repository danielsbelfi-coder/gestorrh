// Paquete BB: /api/sueldos-pactados (por trabajador).
const express = require("express")
const servicio = require("./sueldo_pactado.service.js")

const router = express.Router()

router.get("/trabajador/:trabajadorId", async (req, res) => {
    res.status(200).json(await servicio.historialPactado(req.params.trabajadorId, req.empresasPermitidas))
})
router.post("/trabajador/:trabajadorId", async (req, res) => {
    res.status(201).json(await servicio.guardarPactado(req.params.trabajadorId, req.body ?? {}, req.empresasPermitidas, req.usuario.id))
})
router.delete("/:id", async (req, res) => {
    res.status(200).json(await servicio.eliminarPactado(req.params.id, req.empresasPermitidas, req.usuario.id))
})

module.exports = router
