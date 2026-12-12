// Paquete CC: la cuenta decide si exige la verificación en dos pasos (2FA) a todos sus usuarios.
// Sin exigirla, solo los administradores de cuenta están obligados; los demás (RRHH, JEFE_RRHH, digitador) entran
// con su contraseña aunque vean sueldos, cuentas bancarias y licencias médicas. La pantalla lo advierte.
const { Cuenta, Usuario } = require("../shared/associations.js")
const { ValidationError } = require("../shared/errors.js")
const { exigirCuentaActiva } = require("../shared/permisos.js")

async function estadoSeguridad(cuentaId) {
    const cuenta = await Cuenta.findByPk(cuentaId)
    const usuarios = await Usuario.findAll({
        where: { cuenta_id: cuentaId, estado: "activo" },
        attributes: ["id", "nombre", "email", "es_admin_cuenta", "totp_activo"],
        order: [["nombre", "ASC"]]
    })
    const sin2fa = usuarios.filter((u) => u.totp_activo !== true).map((u) => ({ id: u.id, nombre: u.nombre, email: u.email, es_admin_cuenta: u.es_admin_cuenta === true }))
    return {
        exigir_2fa: cuenta.exigir_2fa === true,
        usuarios_activos: usuarios.length,
        con_2fa: usuarios.length - sin2fa.length,
        sin_2fa: sin2fa
    }
}

async function cambiarExigencia(cuentaId, datos) {
    await exigirCuentaActiva(cuentaId)
    if (typeof datos?.exigir_2fa !== "boolean") {
        throw new ValidationError("Indica si la cuenta exige la verificación en dos pasos (sí o no)")
    }
    await Cuenta.update({ exigir_2fa: datos.exigir_2fa }, { where: { id: cuentaId } })
    return estadoSeguridad(cuentaId)
}

module.exports = { estadoSeguridad, cambiarExigencia }
