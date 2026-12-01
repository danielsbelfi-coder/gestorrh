const express = require("express")
const { listar, guardar, aprobar, devolver, generar } = require("./resumen_asistencia.controller.js")

const router = express.Router()

router.get("/", listar)
router.put("/", guardar)
router.patch("/:id/aprobar", aprobar)
router.patch("/:id/devolver", devolver)
router.post("/generar", generar)
// Paquete AM: horas extra compensadas con feriado (art. 32 inc. 4°).
router.get("/compensacion-he", async (req, res) => res.status(200).json(await require("./compensacion_he.service.js").listarCompensaciones(req.query.periodo_id, req.empresasPermitidas)))
router.put("/compensacion-he", async (req, res) => res.status(200).json(await require("./compensacion_he.service.js").registrarCompensacion(req.body ?? {}, req.empresasPermitidas, req.usuario.id)))

module.exports = router