// Documento del anexo de contrato: deja constancia de la modificación sin tocar el contrato original.
const { pesosEnPalabras } = require("../shared/numero_en_palabras.js")
const { formatearRut } = require("../shared/rut.js")
const { fechaEnTexto, fechaISO } = require("../shared/fechas.js")
const { COMUNAS } = require("../shared/comunas_lre.js")
const { textoDistribucion, clausulaDistribucion } = require("./jornada_legal.js")
const { leerValorLugar } = require("./anexo_sucursal.js")

const TIPOS = { indefinido: "indefinido", plazo_fijo: "a plazo fijo", obra_faena: "por obra o faena" }
const JORNADAS = { completa: "completa", parcial: "parcial", excluido_limitacion: "excluida de la limitación de jornada (art. 22 inciso segundo del Código del Trabajo)" }
const SISTEMAS = { mensual: "mensual", diario: "diario", semanal: "semanal", hora: "por hora" }
const PERIODICIDADES = { mensual: "mensual", quincenal: "quincenal", semanal: "semanal" }

const nombreComuna = (codigo) => (codigo && COMUNAS[codigo] ? COMUNAS[codigo].nombre : codigo)
const miles = (monto) => Math.round(Number(monto)).toLocaleString("es-CL")

// Cláusula de la modificación según el campo.
function textoModificacion(anexo, jornadaNueva, empresa = null) {
    const desde = `a contar del ${fechaEnTexto(anexo.fecha_vigencia)}`
    const nuevo = anexo.valor_nuevo
    switch (anexo.campo_modificado) {
        case "tipo_contrato":
            return `Por el presente instrumento, las partes acuerdan que, ${desde}, el contrato de trabajo individual pasa a ser de duración indefinida, pudiendo cualquiera de ellas ponerle término en las condiciones y por las causales establecidas en la ley. Se mantiene la antigüedad del TRABAJADOR desde su fecha de ingreso.`
        case "fecha_termino":
            // Renovación: el término que se prorroga (el que tenía el contrato antes del anexo) y desde cuándo rige.
            {
                const anterior = anexo.valor_anterior ? fechaISO(anexo.valor_anterior) : null
                const vigencia = fechaISO(anexo.fecha_vigencia)
                const pactado = anterior ? `, cuyo término estaba pactado para el ${fechaEnTexto(anterior)}` : ""
                const rige = anterior === vigencia ? "a contar de esa fecha" : `a contar del ${fechaEnTexto(vigencia)}`
                return `Las partes acuerdan prorrogar el contrato de trabajo${pactado}, de modo que, ${rige}, continuará vigente hasta el ${fechaEnTexto(nuevo)}, pudiendo cualquiera de ellas ponerle término en las condiciones y por las causales establecidas en la ley.`
            }
        case "obra_faena_descripcion":
            return `Las partes acuerdan que, ${desde}, el contrato por obra o faena durará hasta: ${nuevo}. Se mantienen la antigüedad del TRABAJADOR y las demás condiciones del contrato.`
        case "sueldo_base":
            return `Las partes acuerdan que, ${desde}, el sueldo base del TRABAJADOR será de $${miles(nuevo)} (${pesosEnPalabras(Math.round(Number(nuevo)))}).`
        case "horas_semanales":
            return `Las partes acuerdan que, ${desde}, la jornada ordinaria de trabajo será de ${Number(nuevo)} horas semanales.`
        case "dias_trabajados":
            return `Las partes acuerdan que, ${desde}, la jornada ordinaria se distribuirá en ${nuevo} días a la semana.`
        case "tipo_jornada":
            return `Las partes acuerdan que, ${desde}, la jornada de trabajo será ${JORNADAS[nuevo] ?? nuevo}.`
        case "jornada_id":
            if (jornadaNueva?.dias && (jornadaNueva.tipo ?? "semanal") !== "semanal") {
                // Cambio a una jornada por ciclo: la cláusula completa con su base legal.
                const clausula = clausulaDistribucion(jornadaNueva, jornadaNueva.horas_semanales)
                return `Las partes acuerdan que, ${desde}, ${clausula.charAt(0).toLowerCase()}${clausula.slice(1)}`
            }
            return jornadaNueva?.dias
                ? `Las partes acuerdan que, ${desde}, la jornada ordinaria se distribuirá de la siguiente manera: ${textoDistribucion(jornadaNueva.dias)}.`
                : `Las partes acuerdan modificar, ${desde}, la distribución de la jornada ordinaria de trabajo.`
        case "jornada_alternativa": {
            // Paquete BQ: agrega una distribución alternativa de igual duración; la programación de turnos dice cuál rige.
            if (!jornadaNueva?.dias) return `Las partes acuerdan, ${desde}, una distribución alternativa de la jornada ordinaria de trabajo.`
            const texto = require("./jornadas_alternativas.js").clausulaAlternativas([jornadaNueva], jornadaNueva.horas_semanales, empresa?.dias_aviso_turnos ?? 7)
                .replace("Asimismo, las partes acuerdan las siguientes distribuciones alternativas", `Las partes acuerdan que, ${desde}, además de la distribución vigente, se pacta la siguiente distribución alternativa`)
                .replace(": a) ", ": ")
                .replace("en cualquiera de las cuales podrá desempeñarse", "en la que podrá desempeñarse")
            return `${texto} Se mantienen la duración de la jornada y las demás condiciones del contrato.`
        }
        case "funciones":
            return `Las partes acuerdan que, ${desde}, las funciones del TRABAJADOR serán: ${nuevo}.`
        case "lugar_prestacion_servicios":
            return `Las partes acuerdan que, ${desde}, el TRABAJADOR prestará sus servicios en ${nuevo}.`
        case "comuna_prestacion":
            return `Las partes acuerdan que, ${desde}, el TRABAJADOR prestará sus servicios en la comuna de ${nombreComuna(nuevo)}.`
        case "sucursal": {
            const lugar = leerValorLugar(nuevo) ?? {}
            const comuna = nombreComuna(lugar.comuna_prestacion)
            return `Las partes acuerdan que, ${desde}, el TRABAJADOR prestará sus servicios en ${lugar.lugar_prestacion_servicios ?? ""}${comuna ? `, comuna de ${comuna}` : ""}.`
        }
        case "sistema_remuneracion":
            return `Las partes acuerdan que, ${desde}, el sistema de remuneración será ${SISTEMAS[nuevo] ?? nuevo}.`
        case "periodicidad_pago":
            return `Las partes acuerdan que, ${desde}, la remuneración se pagará en forma ${PERIODICIDADES[nuevo] ?? nuevo}.`
        default:
            return `Las partes acuerdan modificar, ${desde}, ${anexo.campo_modificado}: «${anexo.valor_anterior ?? ""}» pasa a «${nuevo}».`
    }
}

function armarAnexo({ anexo, contrato, tipoOriginal, persona, empresa, cargo, jornadaNueva = null }) {
    const nombre = [persona.nombres, persona.apellido_paterno, persona.apellido_materno].filter(Boolean).join(" ")
    const rutTrabajador = formatearRut(persona.rut, persona.dv)
    const rutEmpresa = formatearRut(empresa.rut, empresa.dv)
    const tratamiento = persona.sexo_genero === "femenino" ? "doña" : persona.sexo_genero === "masculino" ? "don" : "don(ña)"
    const comunaEmpresa = nombreComuna(empresa.comuna)
    // Sin firma, la fecha es la de creación (un Date): String(Date) daba "Mon Nov 16" y la fecha salía con «undefined».
    // El anexo se fecha con su vigencia (la fecha desde la que rige el cambio), firmado o pendiente: es la fecha
    // de implementación que el trabajador puede invocar, por ejemplo para reclamar un retroactivo (criterio de Daniel).
    // La fecha en que se firmó en el sistema queda como registro (fecha_firma), no en el documento.
    const fechaSuscripcion = fechaISO(anexo.fecha_vigencia)

    const clausulas = [
        `Las partes celebraron con fecha ${fechaEnTexto(contrato.fecha_inicio)} un contrato de trabajo ${TIPOS[tipoOriginal] ?? ""}, en virtud del cual el TRABAJADOR se desempeña como ${cargo.toUpperCase()}.`.replace("  ", " "),
        textoModificacion(anexo, jornadaNueva, empresa),
        "En todo lo no modificado por el presente anexo, rige íntegramente el contrato de trabajo individual y sus anexos anteriores, los que se entienden formar un solo todo con este instrumento.",
        "El presente anexo se firma en dos ejemplares de igual tenor y fecha, quedando uno en poder de cada parte."
    ]
    const ORDINALES = ["PRIMERO", "SEGUNDO", "TERCERO", "CUARTO"]

    return {
        titulo: "ANEXO DE CONTRATO DE TRABAJO" + (anexo.estado_firma === "rechazado" ? " (SIN EFECTO)" : ""),
        lugarFecha: `En ${comunaEmpresa ?? "____________"}, a ${fechaEnTexto(fechaSuscripcion)}`,
        empleador: `${empresa.razon_social}, RUT N° ${rutEmpresa}, representada por ${empresa.representante_legal_nombre}, cédula de identidad N° ${empresa.representante_legal_rut}, ambos con domicilio en ${empresa.direccion}${comunaEmpresa ? `, comuna de ${comunaEmpresa}` : ""}, en adelante el "EMPLEADOR".`,
        trabajador: `${tratamiento.charAt(0).toUpperCase()}${tratamiento.slice(1)} ${nombre}, cédula de identidad N° ${rutTrabajador}, con domicilio en ${persona.direccion}, en adelante el "TRABAJADOR".`,
        introduccion: "Entre las partes individualizadas se acuerda el siguiente anexo de contrato de trabajo:",
        clausulas: clausulas.map((texto, i) => ({ ordinal: ORDINALES[i], texto })),
        firmas: {
            trabajador: { nombre, rut: rutTrabajador },
            empleador: { nombre: empresa.razon_social, representante: empresa.representante_legal_nombre, rut: rutEmpresa }
        }
    }
}

module.exports = { armarAnexo, textoModificacion }
