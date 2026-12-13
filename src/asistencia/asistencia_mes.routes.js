// Paquete CI: /api/asistencia-mes (grilla de la asistencia del mes). Paquete CK: cierre y reapertura del mes.
const express = require("express")
const { mesAsistencia } = require("./asistencia_mes.service.js")
const { cerrarMes, reabrirMes } = require("./cierre_asistencia.service.js")
const router = express.Router()

router.get("/", async (req, res) => res.status(200).json(await mesAsistencia(req.query ?? {}, req.empresasPermitidas)))
router.post("/cerrar", async (req, res) => res.status(200).json(await cerrarMes(req.body ?? {}, req.empresasPermitidas, req.usuario.id)))
router.post("/reabrir", async (req, res) => res.status(200).json(await reabrirMes(req.body ?? {}, req.empresasPermitidas, req.usuario.id)))

module.exports = router
