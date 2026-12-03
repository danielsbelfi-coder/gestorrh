// Paquete AY: /api/informes/... (sección Informes).
const express = require("express")
const servicio = require("./informes.service.js")

const router = express.Router()
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

async function enviarExcel(res, promesa) {
    const { archivo, nombre } = await promesa
    res.attachment(nombre)
    res.type(XLSX)
    res.status(200).send(archivo)
}

router.get("/ausentismo", async (req, res) => {
    res.status(200).json(await servicio.informeAusentismo(req.query ?? {}, req.empresasPermitidas, req.usuario.id))
})
router.get("/ausentismo/excel", async (req, res) => enviarExcel(res, servicio.excelAusentismo(req.query ?? {}, req.empresasPermitidas, req.usuario.id)))

router.get("/vacaciones", async (req, res) => {
    res.status(200).json(await servicio.informeVacaciones(req.query ?? {}, req.empresasPermitidas, req.usuario.id))
})
router.get("/vacaciones/excel", async (req, res) => enviarExcel(res, servicio.excelVacaciones(req.query ?? {}, req.empresasPermitidas, req.usuario.id)))

// Paquete BG: libro de remuneraciones detallado.
const libro = require("./libro_remuneraciones.service.js")
router.get("/libro-remuneraciones", async (req, res) => {
    res.status(200).json(await libro.libroEnPantalla(req.query ?? {}, req.empresasPermitidas, req.usuario.id))
})
router.get("/libro-remuneraciones/excel", async (req, res) => enviarExcel(res, libro.excelLibro(req.query ?? {}, req.empresasPermitidas, req.usuario.id)))

// Paquete BK: nómina de trabajadores (datos de la ficha).
const nomina = require("./nomina_trabajadores.service.js")
router.get("/trabajadores", async (req, res) => {
    res.status(200).json(await nomina.nominaEnPantalla(req.query ?? {}, req.empresasPermitidas, req.usuario.id))
})
router.get("/trabajadores/excel", async (req, res) => enviarExcel(res, nomina.excelNomina(req.query ?? {}, req.empresasPermitidas, req.usuario.id)))

// Paquete AZ: comparación entre periodos.
router.get("/comparacion", async (req, res) => {
    res.status(200).json(await servicio.informeComparacion(req.query ?? {}, req.empresasPermitidas, req.usuario.id))
})
router.get("/comparacion/excel", async (req, res) => enviarExcel(res, servicio.excelComparacion(req.query ?? {}, req.empresasPermitidas, req.usuario.id)))

// Paquete BA: auditoría (ADMIN y JEFE_RRHH).
router.get("/auditoria", async (req, res) => {
    res.status(200).json(await servicio.informeAuditoria(req.query ?? {}, req.empresasPermitidas, req.usuario.id))
})
router.get("/auditoria/excel", async (req, res) => enviarExcel(res, servicio.excelAuditoria(req.query ?? {}, req.empresasPermitidas, req.usuario.id)))

module.exports = router
