// Paquete BO: /api/programacion-turnos (día 1 del ciclo de cada trabajador en las jornadas por turnos).
const express = require("express")
const servicio = require("./programacion_turno.service.js")

const router = express.Router()

router.get("/", async (req, res) => {
    res.status(200).json(await servicio.listarEmpresa(req.query ?? {}, req.empresasPermitidas, req.usuario.id))
})
router.post("/varios", async (req, res) => {
    res.status(201).json(await servicio.registrarVarios(req.body ?? {}, req.empresasPermitidas, req.usuario.id))
})
router.get("/trabajador/:id", async (req, res) => {
    res.status(200).json(await servicio.historialTrabajador(req.params.id, req.empresasPermitidas, req.usuario.id))
})
router.post("/trabajador/:id", async (req, res) => {
    res.status(201).json(await servicio.registrarTrabajador(req.params.id, req.body ?? {}, req.empresasPermitidas, req.usuario.id))
})
router.delete("/:id", async (req, res) => {
    res.status(200).json(await servicio.eliminarProgramacion(req.params.id, req.empresasPermitidas, req.usuario.id))
})

module.exports = router
