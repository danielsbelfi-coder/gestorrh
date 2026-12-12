const { Asistencia } = require("../asistencia/asistencia.model");
const { AsistenciaCorreccion } = require("../asistencia/asistencia_correccion.model");
const { ContratoTrabajo } = require("../contratos/contrato.model");
const { ContratoAnexo } = require("../contratos/contrato_anexo.model");
const { Cargo } = require("../empresas/cargo.model");
const { Sucursal } = require("../empresas/sucursal.model.js");
const { CentroCosto, CentroCostoTrabajador, UsuarioCentroCosto } = require("../empresas/centro_costo.model.js");
const { Auditoria } = require("../informes/auditoria.model.js");
const { SueldoPactado } = require("../remuneraciones/sueldo_pactado.model.js");
const { Empresa } = require("../empresas/empresa.model");
const { Persona } = require("../trabajadores/persona.model");
const { Trabajador } = require("../trabajadores/trabajador.model");
const { Usuario } = require("../usuarios/usuario.model");
const { Sesion } = require("../auth/sesion.model.js")
const { CodigoRecuperacion } = require("../auth/codigo_recuperacion.model.js")
const { ParametroLegal } = require("../remuneraciones/parametro_legal.model");
const { PeriodoRemuneracion } = require("../remuneraciones/periodo_remuneracion.model");
const { PeriodoReapertura } = require("../remuneraciones/periodo_reapertura.model.js");
const { Liquidacion } = require("../remuneraciones/liquidacion.model");
const { UsuarioEmpresaRol } = require("../usuarios/usuario_empresa_rol.model")
const { Rol } = require("../usuarios/rol.model")
const { TramoImpuesto } = require("../remuneraciones/tramo_impuesto.model.js")
const { Afp } = require("../remuneraciones/afp.model.js")
const { Isapre } = require("../remuneraciones/isapre.model.js");
const { Cuenta } = require("../cuentas/cuenta.model.js");
const { Plan } = require("../cuentas/plan.model.js");
const { Eliminacion } = require("../eliminacion/eliminacion.model.js");
const { ConceptoRemuneracion } = require("../remuneraciones/concepto_remuneracion.model.js");
const { VariablePeriodo } = require("../remuneraciones/variable_periodo.model.js");
const { VariableRecurrente } = require("../remuneraciones/variable_recurrente.model.js");
const { ResumenAsistencia } = require("../asistencia/resumen_asistencia.model.js")
const { LiquidacionLinea } = require("../remuneraciones/liquidacion_linea.model.js")
const { Mutualidad } = require("../remuneraciones/mutualidad.model.js");
const { LicenciaMedica } = require("../asistencia/licencia_medica.model.js");
const { SituacionPrevisional } = require("../trabajadores/situacion_previsional.model.js");
const { PrevisionPersona } = require("../trabajadores/prevision_persona.model.js")
const { CargaFamiliar, TramoAsignacionPersona } = require("../trabajadores/carga_familiar.model.js")
const { AhorroVoluntario } = require("../trabajadores/ahorro_voluntario.model.js")
const { Finiquito } = require("../remuneraciones/finiquito.model.js");
const { CartaAviso } = require("../remuneraciones/carta_aviso.model.js")
const { EmpresaLogo } = require("../empresas/empresa_logo.model.js")
const { ProgramacionTurno } = require("../asistencia/programacion_turno.model.js")
const { PlantillaAnexo, AnexoPersonalizado } = require("../contratos/anexo_personalizado.model.js")
const { Anticipo } = require("../remuneraciones/anticipo.model.js")
const { PlantillaCarta, CartaAmonestacion } = require("../trabajadores/carta_amonestacion.model.js")
const { FiniquitoEliminado } = require("../remuneraciones/finiquito_eliminado.model.js")
const { LiquidacionEliminada } = require("../remuneraciones/liquidacion_eliminada.model.js")
const { FactorActualizacion } = require("../remuneraciones/factor_actualizacion.model.js")
const { Vacacion, VacacionSaldoInicial } = require("../asistencia/vacacion.model.js")
const { Jornada } = require("../contratos/jornada.model");
const { ParametroHistorial } = require("../remuneraciones/parametro_historial.model.js");
const { AccesoSoporte } = require("../soporte/acceso_soporte.model.js");
const { RegistroSoporte } = require("../soporte/registro_soporte.model.js");
const { TipoEspera } = require("../asistencia/tipo_espera.model.js")
const { TurnoConduccion } = require("../asistencia/turno_conduccion.model.js")

// Paquete V: turnos de conducción (art. 25) y tipos de espera de la empresa.
TipoEspera.belongsTo(Empresa, { foreignKey: "empresa_id" })
TurnoConduccion.belongsTo(Trabajador, { foreignKey: "trabajador_id" })
Trabajador.hasMany(TurnoConduccion, { foreignKey: "trabajador_id" })

// Paquete AG: ex-cajas de previsión (IPS, ex INP) y la previsión de la persona en una de ellas.
const { ExCajaRegimen, TasaExCaja } = require("../remuneraciones/ex_caja.model.js")
TasaExCaja.belongsTo(ExCajaRegimen, { foreignKey: "ex_caja_regimen_id" })
ExCajaRegimen.hasMany(TasaExCaja, { foreignKey: "ex_caja_regimen_id" })
PrevisionPersona.belongsTo(ExCajaRegimen, { foreignKey: "ex_caja_regimen_id" })

// Paquete AC: descansos compensatorios otorgados (rebajan el saldo de tiempo compensatorio).
const { DescansoCompensatorio } = require("../asistencia/descanso_compensatorio.model.js")
const { CompensacionHorasExtra } = require("../asistencia/compensacion_he.model.js")
const { PagoDiasAdicionales } = require("../asistencia/pago_adicionales.model.js")
PagoDiasAdicionales.belongsTo(PeriodoRemuneracion, { foreignKey: "periodo_id" })
CompensacionHorasExtra.belongsTo(Trabajador, { foreignKey: "trabajador_id" })
DescansoCompensatorio.belongsTo(Trabajador, { foreignKey: "trabajador_id" })
Trabajador.hasMany(DescansoCompensatorio, { foreignKey: "trabajador_id" })


Trabajador.belongsTo(Persona, {
    foreignKey: "persona_id"
})

Persona.hasMany(Trabajador, {
    foreignKey: "persona_id"
})

Trabajador.belongsTo(Empresa, {
    foreignKey: "empresa_id"
})

Empresa.hasMany(Trabajador, {
    foreignKey: "empresa_id"
})

Cargo.belongsTo(Empresa, {
    foreignKey: "empresa_id"
})

Empresa.hasMany(Cargo, {
    foreignKey: "empresa_id"
})

ContratoTrabajo.belongsTo(Trabajador, {
    foreignKey: "trabajador_id"
})

Trabajador.hasMany(ContratoTrabajo, {
    foreignKey: "trabajador_id"
})

Sucursal.belongsTo(Empresa, { foreignKey: "empresa_id" })
Empresa.hasMany(Sucursal, { foreignKey: "empresa_id" })
ContratoTrabajo.belongsTo(Sucursal, { foreignKey: "sucursal_id" })
Sucursal.hasMany(ContratoTrabajo, { foreignKey: "sucursal_id" })
// Paquete AR: centros de costo.
CentroCosto.belongsTo(Empresa, { foreignKey: "empresa_id" })
Empresa.hasMany(CentroCosto, { foreignKey: "empresa_id" })
CentroCostoTrabajador.belongsTo(Trabajador, { foreignKey: "trabajador_id" })
Trabajador.hasMany(CentroCostoTrabajador, { foreignKey: "trabajador_id" })
CentroCostoTrabajador.belongsTo(CentroCosto, { foreignKey: "centro_costo_id" })
// Paquete AW: centros de un usuario limitado.
UsuarioCentroCosto.belongsTo(CentroCosto, { foreignKey: "centro_costo_id" })
// Paquete BB: sueldo pactado.
SueldoPactado.belongsTo(Trabajador, { foreignKey: "trabajador_id" })
SueldoPactado.belongsTo(ConceptoRemuneracion, { foreignKey: "concepto_id" })
UsuarioCentroCosto.belongsTo(Usuario, { foreignKey: "usuario_id" })
Usuario.hasMany(UsuarioCentroCosto, { foreignKey: "usuario_id" })

ContratoTrabajo.belongsTo(Cargo, {
    foreignKey: "cargo_id"
})

Cargo.hasMany(ContratoTrabajo, {
    foreignKey: "cargo_id"
})
Jornada.belongsTo(Empresa, {
    foreignKey: "empresa_id"
})
Empresa.hasMany(Jornada, {
    foreignKey: "empresa_id"
})
ContratoTrabajo.belongsTo(Jornada, {
    foreignKey: "jornada_id"
})
Jornada.hasMany(ContratoTrabajo, {
    foreignKey: "jornada_id"
})
// Paquete BY: cartas de amonestación.
CartaAmonestacion.belongsTo(Trabajador, { foreignKey: "trabajador_id" })
Trabajador.hasMany(CartaAmonestacion, { foreignKey: "trabajador_id" })

// Paquete BV: anticipos.
Anticipo.belongsTo(Trabajador, { foreignKey: "trabajador_id" })
Trabajador.hasMany(Anticipo, { foreignKey: "trabajador_id" })

// Paquete BP: anexos personalizados del contrato.
AnexoPersonalizado.belongsTo(ContratoTrabajo, { foreignKey: "contrato_id" })
ContratoTrabajo.hasMany(AnexoPersonalizado, { foreignKey: "contrato_id" })

ContratoAnexo.belongsTo(ContratoTrabajo, {
    foreignKey: "contrato_id"
})
ContratoTrabajo.hasMany(ContratoAnexo, {
    foreignKey: "contrato_id"
})

ContratoAnexo.belongsTo(Usuario, {
    foreignKey: "usuario_creo_id"
})
Usuario.hasMany(ContratoAnexo, {
    foreignKey: "usuario_creo_id"
})
AsistenciaCorreccion.belongsTo(Usuario, {
    foreignKey: "usuario_solicito_id", as: "solicitante"
})
AsistenciaCorreccion.belongsTo(Usuario, {
    foreignKey: "aprobado_por_id", as: "aprobador"
})
Usuario.hasMany(AsistenciaCorreccion, {
    foreignKey: "usuario_solicito_id", as: "correccionesSolicitadas"
})
Usuario.hasMany(AsistenciaCorreccion, {
    foreignKey: "aprobado_por_id", as: "correccionesAprobadas"
})
Asistencia.belongsTo(Trabajador, {
    foreignKey: "trabajador_id"
})
Trabajador.hasMany(Asistencia, {
    foreignKey: "trabajador_id"
})
Asistencia.belongsTo(Usuario, {
    foreignKey: "usuario_registro_id"
})
Usuario.hasMany(Asistencia, {
    foreignKey: "usuario_registro_id"
})
AsistenciaCorreccion.belongsTo(Asistencia, {
    foreignKey: "asistencia_id"
})
Asistencia.hasMany(AsistenciaCorreccion, {
    foreignKey: "asistencia_id"
})
PeriodoRemuneracion.belongsTo(Empresa, {
    foreignKey: "empresa_id"
})
Empresa.hasMany(PeriodoRemuneracion, {
    foreignKey: "empresa_id"
})
PeriodoRemuneracion.hasMany(PeriodoReapertura, {
    foreignKey: "periodo_id",
    as: "reaperturas"
})
PeriodoReapertura.belongsTo(PeriodoRemuneracion, {
    foreignKey: "periodo_id"
})
PeriodoReapertura.belongsTo(Usuario, {
    foreignKey: "usuario_id",
    as: "usuario"
})
Liquidacion.belongsTo(PeriodoRemuneracion, {
    foreignKey: "periodo_id"
})
PeriodoRemuneracion.hasMany(Liquidacion, {
    foreignKey: "periodo_id"
})
Liquidacion.belongsTo(Trabajador, {
    foreignKey: "trabajador_id"
})
Trabajador.hasMany(Liquidacion, {
    foreignKey: "trabajador_id"
})
UsuarioEmpresaRol.belongsTo(Usuario, {
    foreignKey: "usuario_id"
})
Usuario.hasMany(UsuarioEmpresaRol, {
    foreignKey: "usuario_id"
})
UsuarioEmpresaRol.belongsTo(Empresa, {
    foreignKey: "empresa_id"
})
Empresa.hasMany(UsuarioEmpresaRol, {
    foreignKey: "empresa_id"
})
UsuarioEmpresaRol.belongsTo(Rol, {
    foreignKey: "rol_id"
})
Rol.hasMany(UsuarioEmpresaRol, {
    foreignKey: "rol_id"
})
Persona.belongsTo(Afp, {
    foreignKey: "afp_id"
})
Afp.hasMany(Persona, {
    foreignKey: "afp_id"
})
Persona.belongsTo(Isapre, {
    foreignKey: "isapre_id"
})
Isapre.hasMany(Persona, {
    foreignKey: "isapre_id"
})
Persona.belongsTo(Empresa, {
    foreignKey: "empresa_id"
})

Empresa.hasMany(Persona, {
    foreignKey: "empresa_id"
})
Empresa.belongsTo(Cuenta, {
    foreignKey: "cuenta_id"
})

Cuenta.hasMany(Empresa, {
    foreignKey: "cuenta_id"
})

Usuario.belongsTo(Cuenta, {
    foreignKey: "cuenta_id"
})

Cuenta.hasMany(Usuario, {
    foreignKey: "cuenta_id"
})
Cuenta.belongsTo(Plan, {
    foreignKey: "plan_id"
})

Plan.hasMany(Cuenta, {
    foreignKey: "plan_id"
})
ConceptoRemuneracion.belongsTo(Empresa, {
    foreignKey: "empresa_id"
})
Empresa.hasMany(ConceptoRemuneracion, {
    foreignKey: "empresa_id"
})

VariablePeriodo.belongsTo(PeriodoRemuneracion, {
    foreignKey: "periodo_id"
})

PeriodoRemuneracion.hasMany(VariablePeriodo, {
    foreignKey: "periodo_id"
})

VariablePeriodo.belongsTo(Trabajador, {
    foreignKey: "trabajador_id"
})
Trabajador.hasMany(VariablePeriodo, {
    foreignKey: "trabajador_id"
})

VariablePeriodo.belongsTo(ConceptoRemuneracion, {
    foreignKey: "concepto_id"
})
ConceptoRemuneracion.hasMany(VariablePeriodo, {
    foreignKey: "concepto_id"
})

VariableRecurrente.belongsTo(Trabajador, { foreignKey: "trabajador_id" })
Trabajador.hasMany(VariableRecurrente, { foreignKey: "trabajador_id" })
VariableRecurrente.belongsTo(ConceptoRemuneracion, { foreignKey: "concepto_id" })
VariablePeriodo.belongsTo(VariableRecurrente, { foreignKey: "recurrente_id" })
VariableRecurrente.hasMany(VariablePeriodo, { foreignKey: "recurrente_id" })

VariablePeriodo.belongsTo(Usuario, {
    foreignKey: "usuario_registro_id",
    as: "registrador"
})
VariablePeriodo.belongsTo(Usuario, {
    foreignKey: "aprobado_por_id",
    as: "aprobador"
})
ResumenAsistencia.belongsTo(PeriodoRemuneracion, {
    foreignKey: "periodo_id"
})
PeriodoRemuneracion.hasMany(ResumenAsistencia, {
    foreignKey: "periodo_id"
})

ResumenAsistencia.belongsTo(Trabajador, {
    foreignKey: "trabajador_id"
})
Trabajador.hasMany(ResumenAsistencia, {
    foreignKey: "trabajador_id"
})

ResumenAsistencia.belongsTo(Usuario, {
    foreignKey: "usuario_registro_id", as: "registrador"
})
ResumenAsistencia.belongsTo(Usuario, {
    foreignKey: "aprobado_por_id", as: "aprobador"
})
LiquidacionLinea.belongsTo(Liquidacion, {
    foreignKey: "liquidacion_id"
})
Liquidacion.hasMany(LiquidacionLinea, {
    foreignKey: "liquidacion_id"
})

LiquidacionLinea.belongsTo(ConceptoRemuneracion, {
    foreignKey: "concepto_id"
})
ConceptoRemuneracion.hasMany(LiquidacionLinea, {
    foreignKey: "concepto_id"
})

Liquidacion.belongsTo(Liquidacion, {
    foreignKey: "reemplaza_a_id",
    as: "versionAnterior"
})
Empresa.belongsTo(Mutualidad, {
    foreignKey: "mutualidad_id"
})
Mutualidad.hasMany(Empresa, {
    foreignKey: "mutualidad_id"
})
Liquidacion.belongsTo(Usuario, {
    foreignKey: "emitido_por_id",
    as: "emisor"
})
Usuario.hasMany(Liquidacion, {
    foreignKey: "emitido_por_id",
    as: "liquidacionesEmitidas"
})
LicenciaMedica.belongsTo(Trabajador, {
    foreignKey: "trabajador_id"
})
Trabajador.hasMany(LicenciaMedica, {
    foreignKey: "trabajador_id"
})
SituacionPrevisional.belongsTo(Persona, {
    foreignKey: "persona_id"
})
Persona.hasMany(SituacionPrevisional, {
    foreignKey: "persona_id"
})
PrevisionPersona.belongsTo(Persona, { foreignKey: "persona_id", onDelete: "CASCADE" })
Persona.hasMany(PrevisionPersona, { foreignKey: "persona_id" })
PrevisionPersona.belongsTo(Afp, { foreignKey: "afp_id" })
PrevisionPersona.belongsTo(Isapre, { foreignKey: "isapre_id" })
CargaFamiliar.belongsTo(Persona, { foreignKey: "persona_id", onDelete: "CASCADE" })
Persona.hasMany(CargaFamiliar, { foreignKey: "persona_id" })
TramoAsignacionPersona.belongsTo(Persona, { foreignKey: "persona_id", onDelete: "CASCADE" })
Persona.hasMany(TramoAsignacionPersona, { foreignKey: "persona_id" })
AhorroVoluntario.belongsTo(Persona, { foreignKey: "persona_id", onDelete: "CASCADE" })
Persona.hasMany(AhorroVoluntario, { foreignKey: "persona_id" })
Finiquito.belongsTo(Trabajador, {
    foreignKey: "trabajador_id"
})
Trabajador.hasOne(Finiquito, {
    foreignKey: "trabajador_id"
})
CartaAviso.belongsTo(Trabajador, { foreignKey: "trabajador_id" })
Trabajador.hasMany(CartaAviso, { foreignKey: "trabajador_id" })
ParametroHistorial.belongsTo(Usuario, {
    foreignKey: "usuario_id",
    as: "usuario"
})

AccesoSoporte.belongsTo(Empresa, { foreignKey: "empresa_id" })
AccesoSoporte.belongsTo(Cuenta, { foreignKey: "cuenta_id" })
AccesoSoporte.belongsTo(Usuario, { foreignKey: "autorizado_por_id", as: "autorizadoPor" })
AccesoSoporte.belongsTo(Usuario, { foreignKey: "revocado_por_id", as: "revocadoPor" })
RegistroSoporte.belongsTo(Usuario, { foreignKey: "usuario_id", as: "usuario" })
RegistroSoporte.belongsTo(Empresa, { foreignKey: "empresa_id" })

Sesion.belongsTo(Usuario, { foreignKey: "usuario_id", onDelete: "CASCADE" })
Usuario.hasMany(Sesion, { foreignKey: "usuario_id" })
CodigoRecuperacion.belongsTo(Usuario, { foreignKey: "usuario_id", onDelete: "CASCADE" })
Usuario.hasMany(CodigoRecuperacion, { foreignKey: "usuario_id" })

Vacacion.belongsTo(Trabajador, { foreignKey: "trabajador_id" })
Trabajador.hasMany(Vacacion, { foreignKey: "trabajador_id" })
VacacionSaldoInicial.belongsTo(Trabajador, { foreignKey: "trabajador_id" })

// Paquete AQ: rol privado (oculta a los trabajadores de rol privado a RRHH y al digitador en todas las consultas).
require("./rol_privado.js").instalarFiltroRolPrivado(require("./database.js").sequelize)

module.exports = {
    Sesion,
    CodigoRecuperacion,
    AccesoSoporte,
    RegistroSoporte,
    PeriodoReapertura,
    Empresa,
    Persona,
    Trabajador,
    Cargo,
    Sucursal,
    CentroCosto,
    CentroCostoTrabajador,
    UsuarioCentroCosto,
    Auditoria,
    SueldoPactado,
    ContratoTrabajo,
    ContratoAnexo,
    Usuario,
    Asistencia,
    AsistenciaCorreccion,
    ParametroLegal,
    PeriodoRemuneracion,
    Liquidacion,
    UsuarioEmpresaRol,
    Rol,
    TramoImpuesto,
    Afp,
    Mutualidad,
    Isapre,
    Cuenta,
    Plan,
    Eliminacion,
    ConceptoRemuneracion,
    VariablePeriodo,
    VariableRecurrente,
    ResumenAsistencia,
    LiquidacionLinea,
    LicenciaMedica,
    SituacionPrevisional,
    PrevisionPersona,
    CargaFamiliar,
    TramoAsignacionPersona,
    AhorroVoluntario,
    Finiquito,
    CartaAviso,
    EmpresaLogo,
    ProgramacionTurno,
    PlantillaAnexo,
    AnexoPersonalizado,
    Anticipo,
    PlantillaCarta,
    CartaAmonestacion,
    FiniquitoEliminado,
    LiquidacionEliminada,
    FactorActualizacion,
    Vacacion,
    VacacionSaldoInicial,
    Jornada,
    ParametroHistorial,
    TipoEspera,
    TurnoConduccion,
    DescansoCompensatorio,
    CompensacionHorasExtra,
    PagoDiasAdicionales,
    ExCajaRegimen,
    TasaExCaja
}