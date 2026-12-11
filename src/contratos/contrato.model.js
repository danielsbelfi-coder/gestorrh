const { DataTypes } = require("sequelize")
const { sequelize } = require("../shared/database.js")

const ContratoTrabajo = sequelize.define("ContratoTrabajo", {
    trabajador_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    tipo_contrato: {
        type: DataTypes.ENUM("indefinido", "plazo_fijo", "obra_faena"),
        allowNull: false
    },
    fecha_inicio: {
        type: DataTypes.DATEONLY,
        allowNull: false
    },
    fecha_termino: {
        type: DataTypes.DATEONLY,
        allowNull: true
    },
    causal_plazo_fijo: {
        type: DataTypes.STRING,
        allowNull: true
    },
    obra_faena_descripcion: {
        type: DataTypes.STRING,
        allowNull: true
    },
    cargo_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    jornada_id: {
        type: DataTypes.INTEGER,
        allowNull: true
    },
    // Paquete BQ: ids de jornadas alternativas pactadas (misma duración semanal); la programación de turnos elige.
    jornadas_alternativas: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: []
    },
    // Opcional: si está vacío, el contrato indica solo el cargo.
    funciones: {
        type: DataTypes.TEXT,
        allowNull: true
    },
    lugar_prestacion_servicios: {
        type: DataTypes.STRING,
        allowNull: false
    },
    comuna_prestacion: {
        type: DataTypes.STRING(5),
        allowNull: true
    },
    // Sucursal donde presta servicios (null = casa matriz u otro lugar escrito a mano). El lugar y la comuna se copian de ella.
    sucursal_id: {
        type: DataTypes.INTEGER,
        allowNull: true
    },
    tipo_jornada: {
        type: DataTypes.ENUM("completa", "parcial", "excluido_limitacion"),
        allowNull: false
    },
    horas_semanales: {
        type: DataTypes.DECIMAL,
        allowNull: false
    },
    dias_trabajados: {
        type: DataTypes.STRING,
        allowNull: false
    },
    sistema_remuneracion: {
        type: DataTypes.ENUM("mensual", "diario", "semanal", "hora"),
        allowNull: false
    },
    sueldo_base: {
        type: DataTypes.DECIMAL,
        allowNull: false
    },
    periodicidad_pago: {
        type: DataTypes.ENUM("mensual", "quincenal", "semanal"),
        allowNull: false
    },
    // Paquete AE: descanso dominical (art. 38). Datos de gestión: se cambian sin anexo.
    art38_causal: {
        type: DataTypes.ENUM("ninguna", "n2", "n7", "otra"),
        allowNull: false,
        defaultValue: "ninguna"
    },
    solo_fin_semana: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
    },
    recargo_domingo: {
        type: DataTypes.DECIMAL(5, 2),
        allowNull: true
    },
    // Paquete AF: art. 38 bis (N° 7): año de los 7 domingos y acuerdo escrito para cambiar hasta 3 por sábados.
    domingos_38bis_anio: {
        type: DataTypes.ENUM("contrato", "calendario"),
        allowNull: false,
        defaultValue: "contrato"
    },
    // Paquete AM: fecha del pacto escrito para compensar horas extra con días adicionales de feriado (art. 32 inc. 4°).
    pacto_compensacion_he: { type: DataTypes.DATEONLY, allowNull: true },
    // Paquete AQ: rol privado: el trabajador solo lo ven ADMIN y JEFE_RRHH (ver shared/rol_privado.js).
    rol_privado: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    pacto_sabados_38bis: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
    },
    estado_firma: {
        type: DataTypes.ENUM("pendiente", "firmado", "rechazado"),
        defaultValue: "pendiente"
    },
    fecha_firma: {
        type: DataTypes.DATEONLY,
        allowNull: true
    },
    estado: {
        type: DataTypes.ENUM("vigente", "terminado", "anulado"),
        defaultValue: "vigente"
    },
    motivo_anulacion: {
        type: DataTypes.TEXT,
        allowNull: true
    },
    fecha_anulacion: {
        type: DataTypes.DATEONLY,
        allowNull: true
    }
}, {
    tableName: "contratos_trabajo"
})

module.exports = {
    ContratoTrabajo
}