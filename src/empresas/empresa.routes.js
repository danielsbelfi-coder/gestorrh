const requiereAdminCuenta = require("../shared/middlewares/requiere-admin-cuenta.middleware")
const { crear, listar, obtenerPorId, actualizar, desactivar, reactivar } = require("./empresa.controller")
const express = require("express")
const router = express.Router()
const sucursalRoutes = require("./sucursal.routes.js")


router.use("/:empresaId/sucursales", sucursalRoutes)
router.get("/", listar)
router.post("/", requiereAdminCuenta, crear)
router.get("/:id", obtenerPorId)

// Paquete BL: logo de la empresa para sus documentos.
const logos = require("./empresa_logo.service.js")
router.get("/:id/logo", async (req, res) => {
    const logo = await logos.obtenerLogo(req.params.id, req.empresasPermitidas)
    res.set("Cache-Control", "private, no-cache")
    res.type(logo.tipo === "png" ? "image/png" : "image/jpeg").send(logo.datos)
})
router.put("/:id/logo", async (req, res) => {
    res.status(200).json(await logos.guardarLogo(req.params.id, req.body ?? {}, req.empresasPermitidas, req.usuario.id))
})
router.delete("/:id/logo", async (req, res) => {
    res.status(200).json(await logos.quitarLogo(req.params.id, req.empresasPermitidas, req.usuario.id))
})
router.patch("/:id", actualizar)
router.patch("/:id/desactivar", requiereAdminCuenta, desactivar)
router.patch("/:id/reactivar", requiereAdminCuenta, reactivar)

module.exports = router