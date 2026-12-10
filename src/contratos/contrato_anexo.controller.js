const PDFDocument = require("pdfkit")
const { crearAnexo, corregirAnexo, descartarAnexo, corregirFechaFirmaAnexo, firmarAnexo, listarAnexos, documentoAnexo } = require("./contrato_anexo.service");
const { dibujarContrato } = require("./dibujar_contrato.js")

async function crear(req, res) {
    const nuevoAnexo = await crearAnexo({
        ...req.body,
        contrato_id: req.params.contratoId,
        usuario_creo_id: req.usuario.id
    }, req.empresasPermitidas,
        req.usuario.id
    );

    res.status(201).json(nuevoAnexo)
}

async function corregir(req, res) {
    const anexo = await corregirAnexo(req.params.contratoId, req.params.id, req.body, req.empresasPermitidas, req.usuario.id)
    res.status(200).json(anexo)
}

async function anular(req, res) {
    const { anularAnexo } = require("./contrato_anexo.service.js")
    res.status(200).json(await anularAnexo(req.params.contratoId, req.params.id, req.body?.motivo, req.empresasPermitidas, req.usuario.id))
}

async function descartar(req, res) {
    const anexo = await descartarAnexo(req.params.contratoId, req.params.id, req.empresasPermitidas, req.usuario.id)
    res.status(200).json(anexo)
}

async function fechaFirma(req, res) {
    const anexo = await corregirFechaFirmaAnexo(req.params.contratoId, req.params.id, req.body?.fecha_firma, req.empresasPermitidas, req.usuario.id)
    res.status(200).json(anexo)
}

async function firmar(req, res) {
    const anexoFirmado = await firmarAnexo(req.params.id, req.empresasPermitidas, req.usuario.id, req.body?.fecha_firma)
    res.status(200).json(anexoFirmado)
}


async function listar(req, res) {
    const anexos = await listarAnexos(req.params.contratoId, req.empresasPermitidas)
    res.status(200).json(anexos)
}

async function documento(req, res) {
    const datos = await documentoAnexo(req.params.contratoId, req.params.id, req.empresasPermitidas)
    const logo = await require("../shared/logo_empresa.js").logoDeEmpresa(datos.empresaId)
    const doc = new PDFDocument({ size: "LETTER", margin: 50 })
    res.attachment(`anexo-${req.params.id}-contrato-${req.params.contratoId}.pdf`)
    doc.pipe(res)
    dibujarContrato(doc, datos, { logo })
    doc.end()
}

module.exports = {
    anular,
    documento,
    crear,
    corregir,
    descartar,
    fechaFirma,
    firmar,
    listar
}