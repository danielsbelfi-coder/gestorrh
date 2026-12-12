// Paquete CC: /api/cuenta/seguridad (solo administradores de cuenta; ver app.js).
const express = require("express")
const servicio = require("./seguridad_cuenta.service.js")
const router = express.Router()

router.get("/", async (req, res) => {
    res.status(200).json(await servicio.estadoSeguridad(req.usuario.cuenta_id))
})

router.patch("/", async (req, res) => {
    res.status(200).json(await servicio.cambiarExigencia(req.usuario.cuenta_id, req.body ?? {}))
})

module.exports = router
