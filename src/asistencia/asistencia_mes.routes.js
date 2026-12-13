// Paquete CI: /api/asistencia-mes (grilla de la asistencia del mes; solo lectura).
const express = require("express")
const { mesAsistencia } = require("./asistencia_mes.service.js")
const router = express.Router()

router.get("/", async (req, res) => res.status(200).json(await mesAsistencia(req.query ?? {}, req.empresasPermitidas)))

module.exports = router
