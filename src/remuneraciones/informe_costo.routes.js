// Paquete AX: /api/informes-costo?empresa_id=&desde=AAAA-MM&hasta=AAAA-MM (y .xlsx).
const express = require("express")
const { informeCosto, excelInformeCosto } = require("./informe_costo.service.js")

const router = express.Router()

router.get("/", async (req, res) => {
    res.status(200).json(await informeCosto(req.query ?? {}, req.empresasPermitidas, req.usuario.id))
})

router.get("/excel", async (req, res) => {
    const { archivo, nombre } = await excelInformeCosto(req.query ?? {}, req.empresasPermitidas, req.usuario.id)
    res.attachment(nombre)
    res.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    res.status(200).send(archivo)
})

module.exports = router
