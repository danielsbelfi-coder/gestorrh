// Paquete BC: /api/importar-condiciones/pactados y /api/importar-condiciones/permanentes (carga masiva).
const express = require("express")
const { NotFoundError } = require("../shared/errors.js")
const servicio = require("./importacion_condiciones.service.js")

const router = express.Router()
const TIPOS = ["pactados", "permanentes"]

router.param("tipo", (req, res, next, tipo) => (TIPOS.includes(tipo) ? next() : next(new NotFoundError("Carga masiva no encontrada"))))

router.get("/:tipo/guia", async (req, res) => {
    res.status(200).json(await servicio.guia(req.params.tipo, req.query.empresa_id, req.empresasPermitidas))
})
router.get("/:tipo/plantilla.xlsx", async (req, res) => {
    const { nombre, archivo } = await servicio.plantilla(req.params.tipo, req.query.empresa_id, req.empresasPermitidas)
    res.attachment(nombre)
    res.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    res.send(archivo)
})
router.post("/:tipo", async (req, res) => {
    const importar = req.params.tipo === "pactados" ? servicio.importarPactados : servicio.importarPermanentes
    res.status(200).json(await importar(req.body ?? {}, req.empresasPermitidas, req.usuario.id))
})

module.exports = router
