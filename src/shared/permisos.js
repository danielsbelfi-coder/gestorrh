const { UsuarioEmpresaRol, Rol, Empresa, Cuenta } = require("./associations");
const { ForbiddenError } = require("./errors");

// Roles que hoy se pueden asignar y que dan acceso a una empresa. SUPERVISOR (ver solo a su equipo) y
// LECTURA (portal del trabajador: su asistencia, sus liquidaciones y sus contratos) quedan para más adelante:
// existen en la tabla de roles, pero no se asignan y un vínculo antiguo con ellos no da acceso.
// ASISTENCIA (paquete AO, «Digitador de asistencia»): solo ingresa asistencia, sin aprobar; ver rol_asistencia.js.
const ROLES_ASIGNABLES = ["ADMIN", "JEFE_RRHH", "RRHH", "ASISTENCIA"]

const PERMISOS = {
    REGISTRAR_ASISTENCIA: ["ADMIN", "JEFE_RRHH", "RRHH", "ASISTENCIA"],
    SOLICITAR_CORRECCION: ["ADMIN", "JEFE_RRHH", "RRHH", "ASISTENCIA"],
    APROBAR_CORRECCION: ["ADMIN", "JEFE_RRHH"],
    GESTIONAR_FICHAS: ["ADMIN", "JEFE_RRHH", "RRHH"],
    CREAR_ANEXO: ["ADMIN", "JEFE_RRHH", "RRHH"],
    FIRMAR_ANEXO: ["ADMIN", "JEFE_RRHH"],
    FIRMAR_CONTRATO: ["ADMIN", "JEFE_RRHH"],
    GESTIONAR_PERIODO: ["ADMIN", "JEFE_RRHH"],
    REABRIR_PERIODO: ["ADMIN"],
    CALCULAR_LIQUIDACION: ["ADMIN", "JEFE_RRHH", "RRHH"],
    EMITIR_LIQUIDACION: ["ADMIN", "JEFE_RRHH"],
    CONFIGURAR_CONCEPTOS: ["ADMIN", "JEFE_RRHH"],
    EDITAR_EMPRESA: ["ADMIN"],
    REGISTRAR_VARIABLES: ["ADMIN", "JEFE_RRHH", "RRHH"],
    APROBAR_VARIABLES: ["ADMIN", "JEFE_RRHH"],
    GENERAR_PREVIRED: ["ADMIN", "JEFE_RRHH"],
    GENERAR_LRE: ["ADMIN", "JEFE_RRHH"],
    GENERAR_DJ: ["ADMIN", "JEFE_RRHH"],
    GESTIONAR_FINIQUITOS: ["ADMIN", "JEFE_RRHH"],
    APROBAR_ASISTENCIA: ["ADMIN", "JEFE_RRHH"],
    SOLICITAR_VACACIONES: ["ADMIN", "JEFE_RRHH", "RRHH"],
    APROBAR_VACACIONES: ["ADMIN", "JEFE_RRHH"],
    // Paquete AQ: marcar o quitar el rol privado de un contrato.
    MARCAR_ROL_PRIVADO: ["ADMIN", "JEFE_RRHH"],
    // Paquete AR: crear y editar los centros de costo (asignarlos a un trabajador: GESTIONAR_FICHAS).
    GESTIONAR_CENTROS_COSTO: ["ADMIN", "JEFE_RRHH"],
    // Paquete BA: informe de auditoría.
    VER_AUDITORIA: ["ADMIN", "JEFE_RRHH"],
    // Paquete CF (auditoría, segunda vuelta; decisión de Daniel): lo que afecta a todos los contratos o tiene efecto
    // disciplinario queda para ADMIN y JEFE_RRHH. Plantillas de jornada (crear, editar, desactivar, reactivar),
    // cargos existentes (editar, desactivar; RRHH sigue pudiendo crear uno nuevo) y cartas de amonestación (emitir y
    // anular una emitida; RRHH sigue redactando borradores, eliminándolos y registrando la entrega).
    GESTIONAR_JORNADAS: ["ADMIN", "JEFE_RRHH"],
    GESTIONAR_CARGOS: ["ADMIN", "JEFE_RRHH"],
    EMITIR_CARTAS: ["ADMIN", "JEFE_RRHH"]
}

async function exigirRol(usuarioId, empresaId, rolesPermitidos) {
    const vinculo = await UsuarioEmpresaRol.findOne({
        where: { usuario_id: usuarioId, empresa_id: empresaId, estado: "activo" },
        include: [Rol]
    })

    if (vinculo === null || !rolesPermitidos.includes(vinculo.Rol.codigo)) {
        throw new ForbiddenError("No tienes permisos para realizar esta acción")
    }

    const empresa = await Empresa.findByPk(empresaId, {
        include: [Cuenta]
    })

    if (empresa.Cuenta.estado !== "activa") {
        throw new ForbiddenError("La cuenta no está activa: solo se permite consultar información")
    }

    if (empresa.estado !== "activa") {
        throw new ForbiddenError("La empresa está inactiva: solo se permite consultar información")
    }
}

// Paquete CJ: como exigirRol, pero responde sí o no (sin revisar la cuenta: se usa después de exigirRol).
async function tieneRol(usuarioId, empresaId, rolesPermitidos) {
    const vinculo = await UsuarioEmpresaRol.findOne({
        where: { usuario_id: usuarioId, empresa_id: empresaId, estado: "activo" },
        include: [Rol]
    })
    return vinculo !== null && rolesPermitidos.includes(vinculo.Rol.codigo)
}

async function exigirCuentaActiva(cuentaId) {
    const cuenta = await Cuenta.findByPk(cuentaId)

    if (cuenta.estado !== "activa") {
        throw new ForbiddenError("La cuenta no está activa: solo se permite consultar información")
    }
}

module.exports = {
    tieneRol,
    ROLES_ASIGNABLES,
    PERMISOS,
    exigirRol,
    exigirCuentaActiva
}