// Reglas legales de la jornada (función pura, sin base de datos).
// Una jornada guarda los días de su ciclo: { dia: 1..N, trabaja, entrada "HH:MM", salida "HH:MM", colacion: minutos }.
// Semanal: N = 7, del lunes (1) al domingo (7). Por ciclo (art. 22 bis, 39 y 38 inc. 7): el día 1 es inicio_ciclo.

const NOMBRES_DIA = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]

// Ley 21.561 (40 horas): 44 h hasta el 25-04-2026, 42 h desde el 26-04-2026 y 40 h desde el 26-04-2028.
function maximoSemanal(fecha) {
    if (fecha >= "2028-04-26") {
        return 40
    }
    if (fecha >= "2026-04-26") {
        return 42
    }
    return 44
}

const MAXIMO_DIARIO = 10
const DIAS_MINIMOS = 4
const DIAS_MAXIMOS = 6
const COLACION_MINIMA = 30

function minutosDe(hora) {
    const coincidencia = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hora ?? ""))
    return coincidencia ? Number(coincidencia[1]) * 60 + Number(coincidencia[2]) : null
}

function redondear(horas) {
    return Math.round(horas * 100) / 100
}

// Horas ordinarias de un día (salida − entrada − colación). Supone entrada y salida en el mismo día.
// Paquete U: un turno cuya salida es anterior a su entrada termina al día siguiente (20:00 a 8:00). El turno pertenece
// al día en que empieza.
function cruzaMedianoche(dia) {
    const desde = minutosDe(dia?.entrada)
    const hasta = minutosDe(dia?.salida)
    return desde !== null && hasta !== null && hasta < desde
}

// Minutos entre la entrada y la salida del turno (sumando 24 h si cruza la medianoche).
function minutosDelTurno(dia) {
    const desde = minutosDe(dia.entrada)
    const hasta = minutosDe(dia.salida)
    return hasta - desde + (hasta < desde ? 1440 : 0)
}

// Paquete AK: colación imputable a la jornada (por resolución de la DT o por acuerdo): se registra, pero cuenta como
// tiempo trabajado. Va en cada día de la jornada (colacion_imputable: true).
function colacionDescontable(dia) {
    return dia?.colacion_imputable === true ? 0 : Number(dia?.colacion ?? 0)
}

function horasDelDia(dia) {
    if (!dia?.trabaja) {
        return 0
    }
    return redondear((minutosDelTurno(dia) - colacionDescontable(dia)) / 60)
}

const TIPOS = ["semanal", "rotativa", "promedio", "bisemanal", "excepcional", "art25"]
// Art. 25 (choferes y auxiliares de la locomoción colectiva interurbana): 180 horas mensuales hasta el 25-04-2028;
// desde el 26-04-2028, 40 horas semanales promedio en cómputo mensual (Ley 21.561, se puede pactar antes).
const HORAS_MENSUALES_ART25 = 180
const INICIO_40_HORAS_ART25 = "2028-04-26"
const CICLOS_PROMEDIO = [14, 21, 28]
const MAXIMO_SEMANA_PROMEDIO = 45
const MAXIMO_DIARIO_EXCEPCIONAL = 12
const MAXIMO_CONTINUO_BISEMANAL = 14
const CICLO_MAXIMO = 56
// Un lunes: en la jornada semanal el día 1 del ciclo es el lunes.
const LUNES_REFERENCIA = "2024-01-01"

function diasEntre(desde, hasta) {
    return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86400000)
}

function esFecha(texto) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(texto ?? "")) && !Number.isNaN(Date.parse(`${texto}T00:00:00Z`))
}

function sumarAnios(fecha, anios) {
    return `${Number(fecha.slice(0, 4)) + anios}${fecha.slice(4)}`
}

// Número del día del ciclo (1..ciclo_dias) que corresponde a una fecha. Semanal: 1 = lunes … 7 = domingo.
function numeroDelCiclo(jornada, fecha) {
    const ciclo = Number(jornada?.ciclo_dias ?? 7) || 7
    const inicio = jornada?.tipo && jornada.tipo !== "semanal" && jornada.inicio_ciclo ? String(jornada.inicio_ciclo).slice(0, 10) : LUNES_REFERENCIA
    const desplazamiento = diasEntre(inicio, fecha)
    return ((desplazamiento % ciclo) + ciclo) % ciclo + 1
}

// El día de la plantilla que corresponde a una fecha (null si la jornada no tiene días).
function diaDelCiclo(jornada, fecha) {
    if (!Array.isArray(jornada?.dias)) {
        return null
    }
    const numero = numeroDelCiclo(jornada, fecha)
    return jornada.dias.find((d) => Number(d.dia) === numero) ?? null
}

function nombreDelDia(tipo, numero) {
    return tipo === "semanal" ? `El ${NOMBRES_DIA[numero - 1]}` : `El día ${numero} del ciclo`
}

// Mayor cantidad de días seguidos de trabajo, contando el ciclo como circular (el último día sigue con el primero).
function diasSeguidosDeTrabajo(dias) {
    if (dias.every((d) => d.trabaja)) {
        return Infinity
    }
    let maximo = 0
    let racha = 0
    for (const d of [...dias, ...dias]) {
        racha = d.trabaja ? racha + 1 : 0
        maximo = Math.max(maximo, racha)
    }
    return maximo
}

// Jornada del art. 25 (paquete V): sin calendario fijo (los turnos siguen la programación de los servicios), con un
// tope de horas mensuales. horasSemanales es la referencia para el contrato (horas mensuales × 7 / 30) y
// diasTrabajados los días por semana de referencia que indica la empresa (6 si no indica).
function validarArt25(fecha, opciones) {
    const errores = []
    const advertencias = []
    const horas = Number(opciones.horas_mensuales ?? HORAS_MENSUALES_ART25)
    const dias = Number(opciones.dias_trabajados ?? 6)
    if (!(horas > 0) || horas > HORAS_MENSUALES_ART25) {
        errores.push(`La jornada del art. 25 tiene un tope de ${HORAS_MENSUALES_ART25} horas mensuales`)
    }
    if (!Number.isFinite(dias) || dias < 1 || dias > 7) {
        errores.push("Indica los días de trabajo por semana de referencia (1 a 7)")
    }
    if (fecha >= INICIO_40_HORAS_ART25) {
        advertencias.push("Desde el 26-04-2028 la jornada del art. 25 es de 40 horas semanales promedio en cómputo mensual (Ley 21.561)")
    }
    return {
        dias: [],
        horasMensuales: redondear(horas),
        horasSemanales: redondear(horas * 7 / 30),
        diasTrabajados: redondear(dias),
        cicloDias: 7,
        errores,
        advertencias
    }
}

// Revisa una jornada. fecha: desde cuándo rige (para el máximo legal), en AAAA-MM-DD.
// opciones: { tipo, ciclo_dias, inicio_ciclo, colacion_imputable, resolucion_numero, resolucion_fecha, resolucion_vigencia_hasta }; sin
// opciones es una jornada semanal de lunes a domingo, como antes del paquete T.
// Devuelve { dias, horasSemanales, diasTrabajados (ambos promedio semanal del ciclo), cicloDias, errores, advertencias }.
function validarJornada(entrada, fecha, opciones = {}) {
    const errores = []
    const advertencias = []
    const tipo = opciones.tipo ?? "semanal"
    const vacio = (mensaje) => ({ dias: [], horasSemanales: 0, diasTrabajados: 0, cicloDias: 0, errores: [mensaje], advertencias })

    if (!TIPOS.includes(tipo)) {
        return vacio("El tipo de jornada debe ser semanal, semanal rotativa, promedio (art. 22 bis), bisemanal (art. 39), excepcional (art. 38) o de choferes interurbanos (art. 25)")
    }
    if (tipo === "art25") {
        return validarArt25(fecha, opciones)
    }
    const ciclo = tipo === "semanal" ? 7 : Number(opciones.ciclo_dias)

    if (tipo === "semanal" && (!Array.isArray(entrada) || entrada.length !== 7)) {
        return vacio("La jornada debe indicar los 7 días de la semana")
    }
    if (tipo === "promedio" && !CICLOS_PROMEDIO.includes(ciclo)) {
        return vacio("La jornada en promedio (art. 22 bis) se distribuye en ciclos de 2, 3 o 4 semanas (14, 21 o 28 días)")
    }
    if (tipo === "rotativa" && !CICLOS_PROMEDIO.includes(ciclo)) {
        return vacio("La jornada semanal rotativa se repite cada 2, 3 o 4 semanas (14, 21 o 28 días)")
    }
    if (!Number.isInteger(ciclo) || ciclo < 2 || ciclo > CICLO_MAXIMO) {
        return vacio(`El ciclo debe tener entre 2 y ${CICLO_MAXIMO} días`)
    }
    if (!Array.isArray(entrada) || entrada.length !== ciclo) {
        return vacio(`La jornada debe indicar los ${ciclo} días del ciclo`)
    }

    // Paquete AK: colación imputable para toda la jornada (opción), o la que ya traen los días.
    const imputable = opciones.colacion_imputable === undefined
        ? entrada.some((d) => d?.colacion_imputable === true)
        : opciones.colacion_imputable === true || opciones.colacion_imputable === "true"
    const dias = [...entrada]
        .map((d) => ({
            dia: Number(d.dia),
            trabaja: d.trabaja === true,
            entrada: d.trabaja === true ? String(d.entrada ?? "") : null,
            salida: d.trabaja === true ? String(d.salida ?? "") : null,
            colacion: d.trabaja === true ? Number(d.colacion ?? 0) : 0,
            ...(imputable ? { colacion_imputable: true } : {})
        }))
        .sort((a, b) => a.dia - b.dia)

    if (dias.some((d, i) => d.dia !== i + 1)) {
        return vacio(tipo === "semanal"
            ? "Los días deben ser del 1 (lunes) al 7 (domingo), una vez cada uno"
            : `Los días deben ser del 1 al ${ciclo}, una vez cada uno`)
    }

    // Paquete BO: el día 1 del ciclo de la jornada es opcional (referencia); el de cada trabajador va en su programación
    // de turnos.
    let inicio = null
    if (tipo !== "semanal" && String(opciones.inicio_ciclo ?? "").trim() !== "") {
        inicio = String(opciones.inicio_ciclo ?? "").slice(0, 10)
        if (!esFecha(inicio)) {
            errores.push("La fecha del día 1 del ciclo no es válida")
            inicio = null
        } else if ((tipo === "promedio" || tipo === "rotativa") && new Date(`${inicio}T00:00:00Z`).getUTCDay() !== 1) {
            errores.push(tipo === "promedio"
                ? "En la jornada en promedio (art. 22 bis) el ciclo se cuenta por semanas: debe empezar un lunes"
                : "La jornada semanal rotativa se cuenta por semanas: el ciclo debe empezar un lunes")
        }
    }

    const maximoDiario = tipo === "excepcional" ? MAXIMO_DIARIO_EXCEPCIONAL : MAXIMO_DIARIO
    for (const d of dias.filter((x) => x.trabaja)) {
        const nombre = nombreDelDia(tipo, d.dia)
        const desde = minutosDe(d.entrada)
        const hasta = minutosDe(d.salida)

        if (desde === null || hasta === null) {
            errores.push(`${nombre} debe tener hora de entrada y de salida (HH:MM)`)
            continue
        }
        if (hasta === desde) {
            errores.push(`${nombre}: la entrada y la salida no pueden ser a la misma hora`)
            continue
        }
        if (!Number.isInteger(d.colacion) || d.colacion < 0 || d.colacion >= minutosDelTurno(d)) {
            errores.push(`${nombre}: la colación debe ser un número de minutos menor que el tiempo entre entrada y salida`)
            continue
        }
        if (horasDelDia(d) > maximoDiario) {
            errores.push(`${nombre} supera las ${maximoDiario} horas ordinarias diarias (${horasDelDia(d)} h)`)
        }
        if (d.colacion < COLACION_MINIMA) {
            advertencias.push(`${nombre} tiene menos de ${COLACION_MINIMA} minutos de colación (art. 34 del Código del Trabajo)`)
        }
    }

    const trabajados = dias.filter((d) => d.trabaja).length
    const horasCiclo = dias.reduce((suma, d) => suma + horasDelDia(d), 0)
    const horasSemanales = redondear(horasCiclo * 7 / ciclo)
    const diasTrabajados = redondear(trabajados * 7 / ciclo)
    const maximo = maximoSemanal(fecha)

    if (trabajados === 0) {
        errores.push("La jornada debe tener al menos un día de trabajo")
    }

    if (tipo === "semanal") {
        if (trabajados < DIAS_MINIMOS || trabajados > DIAS_MAXIMOS) {
            errores.push(`La jornada debe distribuirse en ${DIAS_MINIMOS} a ${DIAS_MAXIMOS} días a la semana (tiene ${trabajados})`)
        }
        if (horasSemanales > maximo) {
            errores.push(`La jornada suma ${horasSemanales} horas semanales y el máximo legal desde ${fecha} es ${maximo}`)
        }
    }

    // Paquete AE: semanal rotativa (art. 22): cada semana del ciclo es una jornada semanal completa (4 a 6 días y hasta
    // el máximo semanal). Sirve, por ejemplo, para dar domingos libres alternados (art. 38 inc. 4°).
    if (tipo === "rotativa") {
        for (let s = 0; s < ciclo / 7; s++) {
            const semana = dias.slice(s * 7, s * 7 + 7)
            const horas = redondear(semana.reduce((suma, d) => suma + horasDelDia(d), 0))
            const trabajadosSemana = semana.filter((d) => d.trabaja).length
            if (trabajadosSemana < DIAS_MINIMOS || trabajadosSemana > DIAS_MAXIMOS) {
                errores.push(`La semana ${s + 1} del ciclo debe distribuirse en ${DIAS_MINIMOS} a ${DIAS_MAXIMOS} días (tiene ${trabajadosSemana})`)
            }
            if (horas > maximo) {
                errores.push(`La semana ${s + 1} del ciclo suma ${horas} horas y el máximo legal desde ${fecha} es ${maximo}: en la jornada semanal rotativa cada semana respeta el máximo`)
            }
        }
    }

    if (tipo === "promedio") {
        const semanas = []
        for (let s = 0; s < ciclo / 7; s++) {
            const semana = dias.slice(s * 7, s * 7 + 7)
            semanas.push({ numero: s + 1, horas: redondear(semana.reduce((suma, d) => suma + horasDelDia(d), 0)), dias: semana.filter((d) => d.trabaja).length })
        }
        for (const semana of semanas) {
            if (semana.horas > MAXIMO_SEMANA_PROMEDIO) {
                errores.push(`La semana ${semana.numero} del ciclo suma ${semana.horas} horas: en la jornada en promedio ninguna semana puede pasar de ${MAXIMO_SEMANA_PROMEDIO} horas ordinarias (art. 22 bis)`)
            }
            if (semana.dias > DIAS_MAXIMOS) {
                errores.push(`La semana ${semana.numero} del ciclo tiene ${semana.dias} días de trabajo: debe tener al menos un día de descanso`)
            }
        }
        let seguidas = 0
        for (const semana of semanas) {
            seguidas = semana.horas > maximo ? seguidas + 1 : 0
            if (seguidas > 2) {
                errores.push(`Hay más de dos semanas seguidas sobre ${maximo} horas: el art. 22 bis no lo permite`)
                break
            }
        }
        if (horasSemanales > maximo) {
            errores.push(`El ciclo promedia ${horasSemanales} horas semanales y el máximo legal desde ${fecha} es ${maximo}`)
        }
    }

    if (tipo === "bisemanal") {
        const seguidos = diasSeguidosDeTrabajo(dias)
        if (seguidos > MAXIMO_CONTINUO_BISEMANAL) {
            errores.push(`La jornada bisemanal permite hasta ${MAXIMO_CONTINUO_BISEMANAL} días seguidos de trabajo (art. 39); este ciclo tiene ${seguidos === Infinity ? "todos los días de trabajo" : `${seguidos} seguidos`}`)
        } else {
            const descanso = ciclo - trabajados
            const necesario = Math.ceil(seguidos / 7) + 1
            if (descanso < necesario) {
                advertencias.push(`Con ${seguidos} días seguidos de trabajo, el descanso debe cubrir los domingos y festivos del período más uno (art. 39): pueden ser hasta ${necesario} días y el ciclo tiene ${descanso}`)
            }
        }
        if (horasSemanales > maximo) {
            errores.push(`El ciclo promedia ${horasSemanales} horas semanales y el máximo legal desde ${fecha} es ${maximo}`)
        }
    }

    if (tipo === "excepcional") {
        const numero = String(opciones.resolucion_numero ?? "").trim()
        const fechaResolucion = String(opciones.resolucion_fecha ?? "").slice(0, 10)
        const vigencia = String(opciones.resolucion_vigencia_hasta ?? "").slice(0, 10)
        if (numero === "") {
            errores.push("El sistema excepcional necesita el número de la resolución de la Dirección del Trabajo que lo autoriza")
        }
        if (!esFecha(fechaResolucion) || !esFecha(vigencia)) {
            errores.push("Indica la fecha de la resolución y hasta cuándo está vigente")
        } else if (vigencia < fechaResolucion) {
            errores.push("La vigencia de la resolución no puede terminar antes de su fecha")
        } else {
            if (vigencia > sumarAnios(fechaResolucion, 3)) {
                errores.push("La resolución que autoriza un sistema excepcional rige por hasta tres años (art. 38 inc. 8)")
            }
            if (vigencia < fecha) {
                advertencias.push(`La resolución venció el ${vigencia}: el sistema excepcional necesita una renovación de la Dirección del Trabajo`)
            }
        }
        if (horasSemanales > maximo) {
            advertencias.push(`El ciclo promedia ${horasSemanales} horas semanales, sobre el máximo legal de ${maximo}: solo procede si la resolución lo autoriza (art. 38 inc. 8)`)
        }
    }

    return { dias, horasSemanales, diasTrabajados, cicloDias: ciclo, errores, advertencias }
}

function horaCorta(hora) {
    return hora.replace(/^0/, "")
}

// Texto de la distribución para el contrato: agrupa días seguidos con el mismo horario.
// Semanal: "Lunes a jueves de 8:00 a 18:00 horas; viernes de 8:00 a 17:00 horas, con 60 minutos de colación."
// Por ciclo (tipo distinto de semanal): "Días 1 a 7 de 8:00 a 20:00 horas; días 8 a 14 de descanso, con 60 minutos…".
function textoDistribucion(dias, tipo = "semanal") {
    const semanal = tipo === "semanal"
    const grupos = []
    for (const d of dias.filter((x) => x.trabaja || !semanal)) {
        const ultimo = grupos[grupos.length - 1]
        const igual = ultimo && ultimo.hasta === d.dia - 1 && ultimo.trabaja === d.trabaja
            && (!d.trabaja || (ultimo.entrada === d.entrada && ultimo.salida === d.salida && ultimo.colacion === d.colacion))
        if (igual) {
            ultimo.hasta = d.dia
        } else {
            grupos.push({ desde: d.dia, hasta: d.dia, trabaja: d.trabaja, entrada: d.entrada, salida: d.salida, colacion: d.colacion })
        }
    }

    const nombre = (g) => {
        if (semanal) {
            return g.desde === g.hasta ? NOMBRES_DIA[g.desde - 1] : `${NOMBRES_DIA[g.desde - 1]} a ${NOMBRES_DIA[g.hasta - 1]}`
        }
        return g.desde === g.hasta ? `día ${g.desde}` : `días ${g.desde} ${g.hasta === g.desde + 1 ? "y" : "a"} ${g.hasta}`
    }
    const tramos = grupos.map((g) => g.trabaja
        ? `${nombre(g)} de ${horaCorta(g.entrada)} a ${horaCorta(g.salida)} horas${cruzaMedianoche(g) ? " del día siguiente" : ""}`
        : `${nombre(g)} de descanso`)
    const trabajo = grupos.filter((g) => g.trabaja)
    const colaciones = [...new Set(trabajo.map((g) => g.colacion))]
    const imputable = dias.some((d) => d.colacion_imputable === true)
    const textoColacion = (colaciones.length === 1
        ? `, con ${colaciones[0]} minutos de colación diaria`
        : `, con la colación indicada para cada día (${trabajo.map((g) => `${g.colacion} min`).join(", ")})`)
        + (imputable ? ", imputable a la jornada de trabajo" : "")

    const texto = tramos.join("; ") + textoColacion
    return texto.charAt(0).toUpperCase() + texto.slice(1)
}

function fechaEnTextoSimple(fecha) {
    const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]
    const [anio, mes, dia] = String(fecha).slice(0, 10).split("-").map(Number)
    return `${dia} de ${MESES[mes - 1]} de ${anio}`
}

function numeroTexto(valor) {
    return String(Number(valor)).replace(".", ",")
}

// Paquete BS: texto breve de la jornada en los contratos y anexos: una línea por tramo del turno («Días 1 a 7: 7:00 a
// 19:00 horas»), la colación en una línea y lo mínimo del tipo legal (resolución del sistema excepcional, art. 22 bis,
// art. 39). Reemplaza los párrafos largos.
const fechaCortaTexto = (fecha) => String(fecha).slice(0, 10).split("-").reverse().join("-")

// Líneas del turno: «Lunes a viernes: 8:00 a 17:00 horas», «Días 8 a 14: descanso». Si la colación no es igual todos
// los días, va en cada línea («…, colación 60 minutos» / «…, sin colación»).
const colacionMixta = (dias) => new Set(dias.filter((d) => d.trabaja).map((d) => Number(d.colacion ?? 0))).size > 1
function lineasTurno(jornada) {
    const tipo = jornada.tipo ?? "semanal"
    if (tipo === "rotativa") {
        const lineas = []
        for (let n = 0; n < Number(jornada.ciclo_dias) / 7; n++) {
            const semana = jornada.dias.slice(n * 7, n * 7 + 7).map((d, i) => ({ ...d, dia: i + 1 }))
            lineas.push(...lineasTurno({ tipo: "semanal", dias: semana }).map((l) => `Semana ${n + 1}, ${l.charAt(0).toLowerCase()}${l.slice(1)}`))
        }
        return lineas
    }
    const semanal = tipo === "semanal"
    const grupos = []
    for (const d of jornada.dias.filter((x) => x.trabaja || !semanal)) {
        const ultimo = grupos[grupos.length - 1]
        if (ultimo && ultimo.hasta === d.dia - 1 && ultimo.trabaja === d.trabaja && (!d.trabaja || (ultimo.entrada === d.entrada && ultimo.salida === d.salida && ultimo.colacion === Number(d.colacion ?? 0)))) {
            ultimo.hasta = d.dia
        } else {
            grupos.push({ desde: d.dia, hasta: d.dia, trabaja: d.trabaja, entrada: d.entrada, salida: d.salida, colacion: Number(d.colacion ?? 0) })
        }
    }
    const nombre = (g) => semanal
        ? (g.desde === g.hasta ? NOMBRES_DIA[g.desde - 1] : `${NOMBRES_DIA[g.desde - 1]} a ${NOMBRES_DIA[g.hasta - 1]}`)
        : (g.desde === g.hasta ? `día ${g.desde}` : `días ${g.desde} ${g.hasta === g.desde + 1 ? "y" : "a"} ${g.hasta}`)
    const mixta = colacionMixta(jornada.dias)
    return grupos.map((g) => {
        const texto = g.trabaja
            ? `${nombre(g)}: ${horaCorta(g.entrada)} a ${horaCorta(g.salida)} horas${cruzaMedianoche(g) ? " del día siguiente" : ""}${mixta ? (g.colacion > 0 ? `, colación ${g.colacion} minutos` : ", sin colación") : ""}`
            : `${nombre(g)}: descanso`
        return texto.charAt(0).toUpperCase() + texto.slice(1)
    })
}

// «Colación: 60 minutos diarios, imputable a la jornada.» ("" si no hay colación).
function lineaColacion(dias) {
    const trabajo = dias.filter((d) => d.trabaja)
    const minutos = [...new Set(trabajo.map((d) => Number(d.colacion ?? 0)))]
    if (minutos.every((m) => m === 0)) return ""
    const imputable = dias.some((d) => d.colacion_imputable === true)
    return minutos.length === 1
        ? `Colación: ${minutos[0]} minutos diarios, ${imputable ? "imputable a la jornada" : "no imputable a la jornada"}.`
        : `La colación ${imputable ? "se imputa" : "no se imputa"} a la jornada.`
}

// Identificación breve del tipo legal (sin la distribución).
function tipoBreve(jornada) {
    const tipo = jornada.tipo ?? "semanal"
    // Sin número ni vigencia de la resolución (dato interno; se prorroga o renueva y no debe leerse como plazo del contrato).
    if (tipo === "excepcional") return "sistema excepcional, art. 38 del Código del Trabajo"
    if (tipo === "promedio") return "art. 22 bis del Código del Trabajo"
    if (tipo === "bisemanal") return "bisemanal, art. 39 del Código del Trabajo"
    if (tipo === "rotativa") return `turno rotativo de ${Number(jornada.ciclo_dias) / 7} semanas`
    return null
}

const conCiclo = (jornada) => (jornada.tipo ?? "semanal") !== "semanal"

// Líneas finales propias del tipo (días adicionales del D.S. 48, descanso del art. 39).
function notasTipo(jornada) {
    const notas = []
    if (jornada.tipo === "bisemanal") notas.push("Al término de cada período de trabajo: descanso por los domingos y festivos ocurridos en él, más un día.")
    if (jornada.tipo === "excepcional" && Number(jornada.dias_adicionales_feriado) > 0) {
        notas.push(`${numeroTexto(Number(jornada.dias_adicionales_feriado))} días adicionales de descanso al año (D.S. N° 48 de 2023).`)
    }
    return notas
}

// Cláusula de una jornada. horas: horas semanales (promedio) del contrato.
// Paquete CT: en el art. 25, el límite de manejo (5 horas continuas) es solo del chofer; conduce === false (cargo
// marcado como que no conduce: auxiliar u otro) lo omite. Sin indicar (null), como chofer. Para los dos: el descanso
// mínimo en tierra de 8 horas al llegar al terminal tras 8 o más horas en ruta (art. 25 del Código del Trabajo).
function clausulaDistribucion(jornada, horas, { conduce = null } = {}) {
    const tipo = jornada.tipo ?? "semanal"
    if (tipo === "art25") {
        const base = `La jornada ordinaria de trabajo será de ${numeroTexto(jornada.horas_mensuales ?? HORAS_MENSUALES_ART25)} horas mensuales, conforme al artículo 25 del Código del Trabajo, y se distribuirá según la programación de los servicios. El tiempo de los descansos a bordo o en tierra y de las esperas que corresponda cumplir entre turnos sin realizar labor no se imputará a la jornada, y su retribución o compensación se ajustará al acuerdo de las partes. El TRABAJADOR tendrá un descanso mínimo ininterrumpido de ocho horas dentro de cada veinticuatro horas y, cuando arribe a un terminal después de cumplir en la ruta una jornada de ocho o más horas, un descanso mínimo en tierra de ocho horas.`
        return conduce === false ? base : `${base} Asimismo, no manejará más de cinco horas continuas, después de las cuales tendrá un descanso de al menos dos horas.`
    }
    const ciclo = conCiclo(jornada)
    const promedio = ciclo ? " en promedio" : ""
    const tipoTexto = tipoBreve(jornada)
    const cicloTexto = ciclo && tipo !== "rotativa" ? `, en ciclos de ${Number(jornada.ciclo_dias)} días` : ""
    const desde = ciclo && jornada.inicio_ciclo ? `, desde el ${fechaCortaTexto(jornada.inicio_ciclo)}` : ""
    const lineas = [
        `La jornada ordinaria será de ${numeroTexto(horas)} horas semanales${promedio}${tipoTexto ? ` (${tipoTexto})` : ""}${cicloTexto}${desde}:`,
        ...lineasTurno(jornada).map((l) => `• ${l}`),
        lineaColacion(jornada.dias),
        ...notasTipo(jornada),
        ciclo && !jornada.inicio_ciclo ? `El día 1 del ${tipo === "rotativa" ? "turno" : "ciclo"} se informa por escrito en la programación de turnos.` : ""
    ]
    return lineas.filter(Boolean).join("\n")
}

// Paquete BQ/BS: varias jornadas pactadas (principal y alternativas) en una sola cláusula breve. Sin plazo de aviso: la
// programación puede informarse con menos anticipación por necesidades de la empresa.
function clausulaTurnos(jornadas, horas, opciones = {}) {
    if (jornadas.length === 1) return clausulaDistribucion(jornadas[0], horas, opciones)
    const colaciones = [...new Set(jornadas.map((j) => lineaColacion(j.dias)))]
    const unaColacion = colaciones.length === 1
    const lineas = [`La jornada ordinaria será de ${numeroTexto(horas)} horas semanales en promedio, en los siguientes turnos pactados:`]
    jornadas.forEach((j, i) => {
        const datos = [tipoBreve(j), conCiclo(j) && j.tipo !== "rotativa" ? `ciclo de ${Number(j.ciclo_dias)} días` : null].filter(Boolean).join("; ")
        lineas.push(`Turno «${j.nombre}»${i === 0 ? ", principal" : ""}${datos ? ` (${datos})` : ""}:`)
        lineas.push(...lineasTurno(j).map((l) => `• ${l}`))
        if (!unaColacion && lineaColacion(j.dias)) lineas.push(`• ${lineaColacion(j.dias)}`)
        lineas.push(...notasTipo(j).map((n) => `• ${n}`))
    })
    if (unaColacion && colaciones[0]) lineas.push(colaciones[0])
    lineas.push("El turno que rige y su día 1 se informan por escrito en la programación de turnos.")
    return lineas.join("\n")
}

module.exports = {
    NOMBRES_DIA,
    TIPOS,
    HORAS_MENSUALES_ART25,
    maximoSemanal,
    horasDelDia,
    colacionDescontable,
    cruzaMedianoche,
    minutosDelTurno,
    validarJornada,
    textoDistribucion,
    clausulaDistribucion,
    clausulaTurnos,
    lineasTurno,
    lineaColacion,
    numeroDelCiclo,
    diaDelCiclo
}
