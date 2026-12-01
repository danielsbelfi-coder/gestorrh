// Compensación de horas extra con días adicionales de feriado (art. 32 inc. 4°, Ley 21.561; paquete AM). Cálculo puro.
//
// - Pacto escrito. Cada mes se elige cuántas horas extra al 50 % se compensan: no se pagan en el mes y dan feriado con
//   el mismo recargo de su pago, 1 hora extra = 1,5 horas de feriado (Dict. DT 199/05).
// - Tope: 5 días hábiles de feriado por anualidad del contrato (desde el inicio de la relación).
// - Se usan con una solicitud (48 horas de anticipación) dentro de los 6 meses siguientes al mes en que se trabajaron;
//   las que no se usan se pagan en la remuneración del mes siguiente al vencimiento (criterio de Daniel: como horas
//   extra al 50 %, al valor hora del mes de origen, sin duplicarse). Al término de la relación se paga lo pendiente.
// ganados: [{ mes: "AAAA-MM", horas, minutos }] (minutos de feriado). usos: [{ id, fecha, minutos }].

const FACTOR = 1.5
const DIAS_TOPE = 5
const MESES_PLAZO = 6

function sumarMeses(mes, n) {
    const [a, m] = mes.split("-").map(Number)
    const total = a * 12 + (m - 1) + n
    return `${Math.floor(total / 12)}-${String(total % 12 + 1).padStart(2, "0")}`
}

function ultimoDia(mes) {
    const [a, m] = mes.split("-").map(Number)
    return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10)
}

// Último día para usarlas: fin del 6.° mes siguiente al de origen.
function venceDe(mes) {
    return ultimoDia(sumarMeses(mes, MESES_PLAZO))
}

// Mes en que se pagan si no se usaron: el siguiente al vencimiento.
function mesDePago(mes) {
    return sumarMeses(mes, MESES_PLAZO + 1)
}

// Paquete AN: también las horas al 100 % (1 h = 2 h de feriado): el factor es 1 + recargo / 100.
const factorDe = (recargo = 50) => 1 + Number(recargo) / 100

function minutosFeriado(horas, recargo = 50) {
    return Math.round(Number(horas) * factorDe(recargo) * 60)
}

// Horas extra (de su recargo) que corresponden a minutos de feriado sin usar.
function horasExtraDe(minutos, recargo = 50) {
    return Math.round(minutos / factorDe(recargo) / 60 * 100) / 100
}

// Reparte los usos (por fecha) entre los ganados, del más antiguo al más nuevo: un uso solo toma de meses ya
// terminados antes de su fecha y no vencidos en ella. Devuelve los ganados con usado/restante y los usos sin cubrir.
function repartir(ganados, usos) {
    const filas = [...ganados].sort((a, b) => a.mes.localeCompare(b.mes) || Number(a.recargo ?? 50) - Number(b.recargo ?? 50))
        .map((g) => ({ ...g, vence: venceDe(g.mes), mesPago: mesDePago(g.mes), usado: 0, restante: Number(g.minutos) }))
    const sinCubrir = []
    for (const uso of [...usos].sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.id ?? 0) - (b.id ?? 0))) {
        let resto = Number(uso.minutos)
        for (const g of filas) {
            if (resto <= 0) {
                break
            }
            if (ultimoDia(g.mes) >= uso.fecha || g.vence < uso.fecha || g.restante <= 0) {
                continue
            }
            const parte = Math.min(g.restante, resto)
            g.usado += parte
            g.restante -= parte
            resto -= parte
        }
        if (resto > 0) {
            sinCubrir.push({ ...uso, faltan: resto })
        }
    }
    return { ganados: filas, sinCubrir }
}

// Saldo a una fecha: disponible (no vencido), por vencer en los próximos 30 días, vencido (por pagar o pagado).
function saldoCompensacion({ ganados, usos, referencia }) {
    const { ganados: filas, sinCubrir } = repartir(ganados, usos)
    const vigentes = filas.filter((g) => g.vence >= referencia)
    const disponible = vigentes.reduce((suma, g) => suma + g.restante, 0)
    const en30 = new Date(`${referencia}T00:00:00Z`)
    en30.setUTCDate(en30.getUTCDate() + 30)
    const limite = en30.toISOString().slice(0, 10)
    const porVencer = vigentes.filter((g) => g.restante > 0 && g.vence <= limite)
    const avisos = porVencer.map((g) => `${horasTexto(g.restante)} de feriado por horas extra de ${mesTexto(g.mes)} vencen el ${g.vence.split("-").reverse().join("-")}: si no se usan, se pagan como horas extra en ${mesTexto(g.mesPago)}`)
    return { ganados: filas, disponible, sinCubrir, avisos }
}

// Tope de la anualidad: minutos de feriado ya ganados en la anualidad del mes y los que caben.
function topeAnualidad({ ganados, mes, inicioRelacion, horasDia, excluirMes = null }) {
    const inicio = String(inicioRelacion).slice(0, 10)
    const referencia = `${mes}-01`
    let desde = inicio
    while (true) {
        const siguiente = new Date(`${desde}T00:00:00Z`)
        siguiente.setUTCFullYear(siguiente.getUTCFullYear() + 1)
        const s = siguiente.toISOString().slice(0, 10)
        if (s > referencia) {
            break
        }
        desde = s
    }
    const hasta = new Date(`${desde}T00:00:00Z`)
    hasta.setUTCFullYear(hasta.getUTCFullYear() + 1)
    hasta.setUTCDate(hasta.getUTCDate() - 1)
    const hastaTexto = hasta.toISOString().slice(0, 10)
    const tope = Math.round(DIAS_TOPE * Number(horasDia) * 60)
    const usados = ganados
        .filter((g) => g.mes !== excluirMes && `${g.mes}-01` >= desde && `${g.mes}-01` <= hastaTexto)
        .reduce((suma, g) => suma + Number(g.minutos), 0)
    return { desde, hasta: hastaTexto, tope, usados, disponible: Math.max(0, tope - usados) }
}

function horasTexto(minutos) {
    return `${Math.floor(minutos / 60)}:${String(Math.round(minutos % 60)).padStart(2, "0")} h`
}

function mesTexto(mes) {
    return mes.split("-").reverse().join("-")
}

module.exports = { factorDe, FACTOR, DIAS_TOPE, MESES_PLAZO, sumarMeses, venceDe, mesDePago, minutosFeriado, horasExtraDe, repartir, saldoCompensacion, topeAnualidad, horasTexto }
