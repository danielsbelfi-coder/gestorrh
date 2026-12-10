const { crearContrato, listarContratos, obtenerContratoPorId, firmarContrato, documentoContrato, corregirContrato, anularContrato } = require("./contrato.service");
const PDFDocument = require("pdfkit")
const { dibujarContrato } = require("./dibujar_contrato.js")

async function crear(req, res) {
    const nuevoContrato = await crearContrato(req.body, req.empresasPermitidas, req.usuario.id);
    res.status(201).json(nuevoContrato)
}

async function listar(req, res) {
    const listaContrato = await listarContratos(req.empresasPermitidas)
    res.status(200).json(listaContrato)
}

async function obtenerPorId(req, res) {
    const obtenerIdContrato = await obtenerContratoPorId(req.params.id, req.empresasPermitidas)
    res.status(200).json(obtenerIdContrato)
}
async function firmar(req, res) {
    const contrato = await firmarContrato(req.params.id, req.body?.fecha_firma, req.empresasPermitidas, req.usuario.id)
    res.status(200).json(contrato)
}

async function corregir(req, res) {
    const contrato = await corregirContrato(req.params.id, req.body ?? {}, req.empresasPermitidas, req.usuario.id)
    res.status(200).json(contrato)
}

async function anular(req, res) {
    const contrato = await anularContrato(req.params.id, req.body?.motivo, req.empresasPermitidas, req.usuario.id)
    res.status(200).json(contrato)
}

async function reemplazar(req, res) {
    res.status(201).json(await require("./contrato.service").reemplazarContrato(req.params.id, req.body ?? {}, req.empresasPermitidas, req.usuario.id))
}

async function rolPrivado(req, res) {
    res.status(200).json(await require("./contrato.service").actualizarRolPrivado(req.params.id, req.body ?? {}, req.empresasPermitidas, req.usuario.id))
}

async function compensacionHe(req, res) {
    res.status(200).json(await require("./contrato.service").actualizarCompensacionHe(req.params.id, req.body ?? {}, req.empresasPermitidas, req.usuario.id))
}

async function domingos(req, res) {
    res.status(200).json(await require("./contrato.service").actualizarDomingos(req.params.id, req.body ?? {}, req.empresasPermitidas, req.usuario.id))
}

async function documento(req, res) {
    const datos = await documentoContrato(req.params.id, req.empresasPermitidas)
    const logo = await require("../shared/logo_empresa.js").logoDeEmpresa(datos.empresaId)
    const doc = new PDFDocument({ size: "LETTER", margin: 50 })

    res.attachment(`contrato-${req.params.id}.pdf`)
    doc.pipe(res)
    dibujarContrato(doc, datos, { logo })
    doc.end()
}

module.exports = {
    crear,
    listar,
    obtenerPorId,
    firmar,
    documento,
    corregir,
    anular,
    domingos,
    compensacionHe,
    rolPrivado,
    reemplazar
}