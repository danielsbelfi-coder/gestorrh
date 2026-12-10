const { crearLiquidacion, listarLiquidaciones, obtenerLiquidacionPorId, recalcularLiquidacion, emitirLiquidacion, emitirLiquidacionesPeriodo } = require("./liquidacion.service");
const PDFDocument = require("pdfkit")
const { documentoLiquidacion, documentosPeriodo } = require("./documento_liquidacion.service")
const { dibujarLiquidacion, TAMANO_PAGINA } = require("./dibujar_liquidacion")


async function crear(req, res) {
    const resultado = await crearLiquidacion(
        req.params.periodoId,
        req.body?.trabajador_id,
        req.empresasPermitidas,
        req.usuario.id
    )
    res.status(resultado.reemplazada ? 200 : 201).json(resultado)
}

async function listar(req, res) {
    const listaLiquidacion = await listarLiquidaciones(req.params.periodoId, req.empresasPermitidas)
    res.status(200).json(listaLiquidacion)
}

async function obtenerPorId(req, res) {
    const obtenerIdLiquidacion = await obtenerLiquidacionPorId(req.params.id, req.empresasPermitidas)
    res.status(200).json(obtenerIdLiquidacion)
}

async function recalcular(req, res) {
    const resultado = await recalcularLiquidacion(
        req.params.periodoId,
        req.params.id,
        req.body?.motivo,
        req.empresasPermitidas,
        req.usuario.id
    )
    res.status(201).json(resultado)
}

async function emitir(req, res) {
    const liquidacion = await emitirLiquidacion(
        req.params.periodoId,
        req.params.id,
        req.empresasPermitidas,
        req.usuario.id
    )
    res.status(200).json(liquidacion)
}

async function emitirPeriodo(req, res) {
    const resultado = await emitirLiquidacionesPeriodo(
        req.params.periodoId,
        req.empresasPermitidas,
        req.usuario.id
    )
    res.status(resultado.problemas.length > 0 ? 409 : 200).json(resultado)
}

function sufijoPeriodo(periodo) {
    return `${periodo.anio}-${String(periodo.mes).padStart(2, "0")}`
}

async function enviarPdf(res, nombreArchivo, documentos, conAportes) {
    // Paquete BL: logo de la empresa (todas las liquidaciones de un PDF son de la misma empresa).
    const logo = await require("../shared/logo_empresa.js").logoDeEmpresa(documentos[0]?.empresaId)
    const doc = new PDFDocument({ size: TAMANO_PAGINA, margin: 40 })

    res.attachment(nombreArchivo)
    doc.pipe(res)

    documentos.forEach((datos, indice) => {
        if (indice > 0) {
            doc.addPage()
        }
        dibujarLiquidacion(doc, datos, { conAportes, logo })
    })

    doc.end()
}

async function documento(req, res) {
    const { periodo, documentos } = await documentoLiquidacion(req.params.periodoId, req.params.id, req.empresasPermitidas)
    await enviarPdf(res, `liquidacion-${req.params.id}-${sufijoPeriodo(periodo)}.pdf`, documentos, req.query.con_aportes === "1")
}

// Lo mismo que muestra el PDF (secciones y totales), para el detalle en pantalla.
async function detalle(req, res) {
    const { documentos } = await documentoLiquidacion(req.params.periodoId, req.params.id, req.empresasPermitidas)
    res.status(200).json(documentos[0])
}

// Paquete AR: ?centro_costo_id=<id> o =sin.
function filtroCentroDe(query) {
    const { leerFiltroCentro } = require("../empresas/centros_costo.js")
    const filtro = leerFiltroCentro(query?.centro_costo_id)
    if (filtro === "invalido") {
        const { ValidationError } = require("../shared/errors.js")
        throw new ValidationError("Centro de costo inválido")
    }
    return filtro
}

async function documentoPeriodo(req, res) {
    const { periodo, documentos } = await documentosPeriodo(req.params.periodoId, req.empresasPermitidas, { filtroCentro: filtroCentroDe(req.query) })
    await enviarPdf(res, `liquidaciones-${sufijoPeriodo(periodo)}.pdf`, documentos, req.query.con_aportes === "1")
}

async function eliminar(req, res) {
    const { eliminarLiquidacion } = require("./liquidacion.service.js")
    res.status(200).json(await eliminarLiquidacion(req.params.periodoId, req.params.id, req.body?.motivo, req.empresasPermitidas, req.usuario.id))
}

module.exports = {
    eliminar,
    crear,
    listar,
    obtenerPorId,
    recalcular,
    emitir,
    emitirPeriodo,
    documento,
    detalle,
    documentoPeriodo
}