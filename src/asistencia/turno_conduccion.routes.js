const express = require("express")
const c = require("./turno_conduccion.controller.js")
const router = express.Router()

// Turnos de conducción del art. 25 (paquete V).
router.get("/", c.listar)
router.get("/trabajadores", c.trabajadores)
// Paquete AC: descansos compensatorios (rebajan el saldo de tiempo compensatorio).
router.post("/descansos", c.crearDescanso)
router.patch("/descansos/:id/aprobar", c.aprobarDescanso)
router.delete("/descansos/:id", c.eliminarDescanso)
router.post("/", c.crear)
router.post("/aprobar-mes", c.aprobarMes)
router.post("/lote", c.crearLote)
// Paquete CQ: importar desde el informe del GPS (vista previa con confirmar: false; importar con confirmar: true).
router.post("/importar-gps", async (req, res) => {
    const { importarGps } = require("./importacion_gps.service.js")
    res.status(200).json(await importarGps(req.body ?? {}, req.empresasPermitidas, req.usuario.id))
})
router.patch("/:id", c.actualizar)
router.patch("/:id/aprobar", c.aprobar)
router.delete("/:id", c.eliminar)

const tipos = express.Router()
tipos.get("/", c.listarTipos)
tipos.post("/", c.crearTipo)
tipos.patch("/:id", c.actualizarTipo)

module.exports = { turnos: router, tipos }
