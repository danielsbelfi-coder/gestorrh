const { Asistencia, AsistenciaCorreccion, Trabajador } = require("../shared/associations.js")
const { sequelize } = require("../shared/database.js")
const { NotFoundError, ConflictError, ValidationError, ForbiddenError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")

async function crearCorreccion(datos, empresasPermitidas, usuarioId) {
    const CAMPOS_MODIFICABLES = [
        "hora_entrada",
        "hora_salida",
        "tipo",
        "recargo_hora_extra",
        "observaciones"
    ]

    const asistencia = await Asistencia.findByPk(datos.asistencia_id, {
        include: [Trabajador]
    })

    if (asistencia === null) {
        throw new NotFoundError("Asistencia no encontrada")
    }
    if (!empresasPermitidas.includes(asistencia.Trabajador.empresa_id)) {
        throw new NotFoundError("Asistencia no encontrada")
    }

    await exigirRol(usuarioId, asistencia.Trabajador.empresa_id, PERMISOS.SOLICITAR_CORRECCION)

    if (!CAMPOS_MODIFICABLES.includes(datos.campo_modificado)) {
        throw new ValidationError("Existen parámetros que no pueden ser modificados")
    }
    if (datos.campo_modificado === "recargo_hora_extra" && !["50", "100"].includes(String(datos.valor_nuevo))) {
        throw new ValidationError("Las horas extra van al 50 % o al 100 %")
    }

    return await AsistenciaCorreccion.create({
        ...datos, valor_anterior: asistencia[
            datos.campo_modificado
        ]
    }, {
        fields: [
            "asistencia_id",
            "campo_modificado",
            "valor_anterior",
            "valor_nuevo",
            "motivo",
            "usuario_solicito_id"
        ]
    })
}

async function aprobarCorreccion(id, empresasPermitidas, usuarioId) {
    const correccion = await AsistenciaCorreccion.findByPk(id)
    if (correccion === null) {
        throw new NotFoundError("Corrección no encontrada")
    }
    const asistencia = await Asistencia.findByPk(correccion.asistencia_id, {
        include: [Trabajador]
    })
    if (!empresasPermitidas.includes(asistencia.Trabajador.empresa_id)) {
        throw new NotFoundError("Corrección no encontrada")
    }

    await exigirRol(usuarioId, asistencia.Trabajador.empresa_id, PERMISOS.APROBAR_CORRECCION)
    // Paquete CK: no se corrige una marca de un mes con la asistencia cerrada.
    const { exigirAsistenciaAbierta } = require("./asistencia.service.js")
    await exigirAsistenciaAbierta(asistencia.trabajador_id, asistencia.Trabajador.empresa_id, asistencia.fecha)

    if (correccion.estado_aprobacion !== "pendiente") {
        throw new ConflictError("Modificacion ya fue procesada")
    }


    await sequelize.transaction(async (t) => {
        await asistencia.update({
            [correccion.campo_modificado]: correccion.valor_nuevo
        },
            {
                transaction: t
            },
        )
        await correccion.update({
            estado_aprobacion: "aprobada",
            fecha_aprobacion: new Date(),
            aprobado_por_id: usuarioId
        },
            {
                transaction: t
            }
        )
    })
    return correccion
}

module.exports = {
    crearCorreccion,
    aprobarCorreccion
}