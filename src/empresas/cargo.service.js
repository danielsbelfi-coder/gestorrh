const { Cargo } = require("../shared/associations.js")
const { Op } = require("sequelize")
const { ConflictError, NotFoundError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")

// Paquete CT: «¿Conduce vehículos?» del cargo: true (chofer), false (no conduce: auxiliar u otro) o null (sin indicar).
function conConduce(datos) {
    if (!datos || !("conduce" in datos)) return datos
    const v = datos.conduce
    const conduce = v === true || v === "true" || v === "si" ? true : v === false || v === "false" || v === "no" ? false : null
    return { ...datos, conduce }
}

async function crearCargo(datos, empresasPermitidas, usuarioId) {
    try {

        if (!empresasPermitidas.includes(Number(datos.empresa_id))) {
            throw new NotFoundError("Empresa no encontrada")
        }

        await exigirRol(usuarioId, Number(datos.empresa_id), PERMISOS.GESTIONAR_FICHAS)

        return await Cargo.create(conConduce(datos), {
            fields: [
                "empresa_id",
                "nombre",
                "departamento_id",
                "descripcion",
                "conduce"
            ]
        })
    } catch (error) {
        if (error.name === "SequelizeUniqueConstraintError") {
            throw new ConflictError("Ya existe un cargo con ese nombre")
        }
        throw error
    }
}

async function listarCargos(empresasPermitidas) {
    return await Cargo.findAll({
        where: {
            empresa_id: { [Op.in]: empresasPermitidas }
        }
    })
}

async function obtenerCargoPorId(id, empresasPermitidas) {
    const cargo = await Cargo.findByPk(id)

    if (cargo === null || !empresasPermitidas.includes(cargo.empresa_id)) {
        throw new NotFoundError("Cargo no encontrado")
    }
    return cargo

}

async function actualizarCargo(id, datos, empresasPermitidas, usuarioId) {
    const cargo = await obtenerCargoPorId(id, empresasPermitidas)

    await exigirRol(usuarioId, cargo.empresa_id, PERMISOS.GESTIONAR_CARGOS)

    const actualizar = await cargo.update(conConduce(datos), {
        fields: ["departamento_id", "nombre", "descripcion", "estado", "conduce"]
    })

    return actualizar


}

async function desactivarCargo(id, empresasPermitidas, usuarioId) {
    const cargoDesactivado = await actualizarCargo(id, { estado: "inactivo" }, empresasPermitidas, usuarioId)

    return cargoDesactivado
}

module.exports = {
    crearCargo,
    listarCargos,
    obtenerCargoPorId,
    actualizarCargo,
    desactivarCargo
}