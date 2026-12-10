// Paquete BL: subir, ver y quitar el logo de la empresa.
const { EmpresaLogo } = require("./empresa_logo.model.js")
const { NotFoundError, ValidationError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { leerLogo } = require("../shared/logo_empresa.js")

function exigirEmpresa(id, empresasPermitidas) {
    const empresaId = Number(id)
    if (!Number.isInteger(empresaId) || !empresasPermitidas.includes(empresaId)) {
        throw new NotFoundError("Empresa no encontrada")
    }
    return empresaId
}

async function obtenerLogo(id, empresasPermitidas) {
    const empresaId = exigirEmpresa(id, empresasPermitidas)
    const logo = await EmpresaLogo.findByPk(empresaId)
    if (logo === null) throw new NotFoundError("La empresa no tiene logo")
    return logo
}

async function guardarLogo(id, entrada, empresasPermitidas, usuarioId) {
    const empresaId = exigirEmpresa(id, empresasPermitidas)
    await exigirRol(usuarioId, empresaId, PERMISOS.EDITAR_EMPRESA)
    const leido = leerLogo(entrada?.imagen)
    if (leido.error) throw new ValidationError(leido.error)
    const datos = { datos: leido.datos, tipo: leido.tipo, ancho: leido.ancho, alto: leido.alto, usuario_registro_id: usuarioId }
    const existente = await EmpresaLogo.findByPk(empresaId)
    if (existente) await existente.update(datos)
    else await EmpresaLogo.create({ empresa_id: empresaId, ...datos })
    return { empresa_id: empresaId, tipo: leido.tipo, ancho: leido.ancho, alto: leido.alto, bytes: leido.datos.length }
}

async function quitarLogo(id, empresasPermitidas, usuarioId) {
    const empresaId = exigirEmpresa(id, empresasPermitidas)
    await exigirRol(usuarioId, empresaId, PERMISOS.EDITAR_EMPRESA)
    const eliminados = await EmpresaLogo.destroy({ where: { empresa_id: empresaId } })
    if (eliminados === 0) throw new NotFoundError("La empresa no tiene logo")
    return { empresa_id: empresaId }
}

module.exports = { obtenerLogo, guardarLogo, quitarLogo }
