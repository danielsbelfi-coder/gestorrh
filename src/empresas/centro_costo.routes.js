// Paquete AR: /api/centros-costo (centros de la empresa y el centro de cada trabajador).
const express = require("express")
const servicio = require("./centro_costo.service.js")
const { ValidationError } = require("../shared/errors.js")

const router = express.Router()

router.get("/", async (req, res) => {
    if (req.query.empresa_id === undefined) {
        throw new ValidationError("Indique la empresa (empresa_id)")
    }
    res.status(200).json(await servicio.listarCentros(req.query.empresa_id, req.empresasPermitidas, req.usuario.id))
})

// Centro vigente hoy de cada trabajador (para las listas).
router.get("/actuales", async (req, res) => {
    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
    res.status(200).json(await servicio.centrosActuales(req.query.empresa_id, req.empresasPermitidas, hoy))
})

router.post("/", async (req, res) => {
    res.status(201).json(await servicio.crearCentro(req.body, req.empresasPermitidas, req.usuario.id))
})

router.patch("/:id", async (req, res) => {
    res.status(200).json(await servicio.actualizarCentro(req.params.id, req.body, req.empresasPermitidas, req.usuario.id))
})

router.get("/trabajador/:trabajadorId", async (req, res) => {
    res.status(200).json(await servicio.historialTrabajador(req.params.trabajadorId, req.empresasPermitidas))
})

router.post("/trabajador/:trabajadorId", async (req, res) => {
    res.status(201).json(await servicio.asignarCentro(req.params.trabajadorId, req.body, req.empresasPermitidas, req.usuario.id))
})

router.delete("/asignaciones/:id", async (req, res) => {
    res.status(200).json(await servicio.eliminarAsignacion(req.params.id, req.empresasPermitidas, req.usuario.id))
})

module.exports = router
