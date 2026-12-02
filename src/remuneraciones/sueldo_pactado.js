// Paquete BB: sueldo pactado por trabajador (funciones puras). Ver «Paquete BB» en el SPEC.
// Un pactado líquido o imponible, mensual, con un concepto que lo completa (un bono, un viático…). No va en el
// contrato: es una condición de cálculo. Decisiones de Daniel:
// - cuenta solo lo FIJO: sueldo base, gratificación y las variables permanentes (haberes). Horas extra, bonos del mes,
//   comisiones, semana corrida, art. 71, asignación familiar y demás van encima;
// - el líquido pactado es después de los descuentos LEGALES (AFP, salud 7 %, seguro de cesantía, impuesto). El
//   adicional de isapre, APV, préstamos, anticipos y demás descuentos se restan después;
// - proporcional a los días pagados (pactado × días / 30).
// El completador se busca con el mismo cálculo de la liquidación (búsqueda binaria en pesos enteros): con un concepto
// imponible y tributable, cada peso de más sube las cotizaciones, la gratificación (si es base) y el impuesto.

const { DIAS_MES_COMERCIAL } = require("./dias_pago.js")
const { CODIGOS_VARIABLES_ART71 } = require("../asistencia/vacaciones.js")

const TIPOS = ["liquido", "imponible"]

// Valida la configuración: tipo, monto entero > 0 y un concepto haber que se pueda usar (no del sistema). Para el
// imponible, el concepto debe ser imponible (si no, no mueve la renta imponible).
function validarPactado({ tipo, monto, concepto }) {
    const errores = []
    if (!TIPOS.includes(tipo)) errores.push("El pactado debe ser líquido o imponible")
    if (!Number.isInteger(Number(monto)) || Number(monto) <= 0) errores.push("El monto pactado debe ser un entero mayor que cero")
    if (!concepto) errores.push("Elige el concepto que completa el pactado")
    else {
        if (concepto.tipo !== "haber") errores.push("El concepto que completa el pactado debe ser un haber")
        if (concepto.calculado_por_sistema) errores.push("El concepto que completa el pactado no puede ser uno que calcula el sistema")
        if (concepto.activo === false) errores.push("El concepto que completa el pactado está inactivo")
        if (tipo === "imponible" && !concepto.imponible) errores.push("Para un pactado imponible, el concepto que lo completa debe ser imponible")
        // Paquete BC: un concepto que el sistema trata como variable inflaría el pactado: el art. 71 lo promediaría en
        // las vacaciones (comisiones, tratos…) o generaría semana corrida (devengo diario).
        if (CODIGOS_VARIABLES_ART71.includes(Number(concepto.codigo_lre))) errores.push(`«${concepto.nombre}» es una remuneración variable (se promedia en las vacaciones, art. 71): elige un bono fijo, viático u otro concepto`)
        if (concepto.devengo_diario) errores.push(`«${concepto.nombre}» es de devengo diario (genera semana corrida): elige otro concepto`)
    }
    return errores
}

// Lo fijo del mes: sin variables del mes (solo haberes permanentes), sin semana corrida ni art. 71, sin atrasos, sin
// asignación familiar y sin descuentos no legales (adicional de isapre, APV, saldo de pago en exceso).
function escenarioFijo(datos) {
    return {
        ...datos,
        variables: (datos.variables ?? []).filter((v) => v.fuente === "recurrente" && v.concepto?.tipo === "haber"),
        semanaCorrida: null,
        remuneracionVacaciones: null,
        minutosAtraso: 0,
        asignacionFamiliar: { monto: 0, cargas: 0 },
        saldoPendiente: 0,
        ahorros: [],
        depositoConvenidoAcumulado: 0,
        planSaludUF: 0
    }
}

const medir = (resultado, tipo) => (tipo === "imponible" ? resultado.rentaImponible : resultado.liquidoAPagar)

// Completador del mes: { monto, objetivo, alcanzado, avisos }. calcular = calcularLiquidacionPorLineas.
function completarPactado(datos, { tipo, monto, concepto }, calcular) {
    const objetivo = Math.round(Number(monto) * Number(datos.diasPagados ?? DIAS_MES_COMERCIAL) / DIAS_MES_COMERCIAL)
    const fijo = escenarioFijo(datos)
    const con = (completador) => medir(calcular({
        ...fijo,
        variables: [...fijo.variables, { concepto, cantidad: null, monto: completador, fuente: "pactado", mes_origen: null }]
    }), tipo)
    const avisos = []
    const sinCompletar = con(0)
    if (sinCompletar >= objetivo) {
        if (sinCompletar > objetivo) {
            avisos.push(`Lo fijo del mes ya da $${sinCompletar.toLocaleString("es-CL")} de ${tipo === "liquido" ? "líquido" : "imponible"}, más que el pactado proporcional ($${objetivo.toLocaleString("es-CL")}): el «${concepto.nombre}» queda en $0`)
        }
        return { monto: 0, objetivo, alcanzado: sinCompletar, avisos }
    }
    // Tope superior: se duplica hasta pasar el objetivo (si no sube, el concepto no sirve para este pactado).
    let alto = Math.max(1, objetivo - sinCompletar)
    let vueltas = 0
    while (con(alto) < objetivo) {
        alto *= 2
        vueltas += 1
        if (vueltas > 40) {
            throw new Error(`El concepto «${concepto.nombre}» no permite llegar al pactado ${tipo}`)
        }
    }
    let bajo = 0
    while (alto - bajo > 1) {
        const medio = Math.floor((bajo + alto) / 2)
        if (con(medio) >= objetivo) alto = medio
        else bajo = medio
    }
    const alcanzado = con(alto)
    return { monto: alto, objetivo, alcanzado, avisos }
}

// Pactado vigente en el mes: el último con vigente_desde ≤ fin del mes (o el término, si terminó antes). Una fila con
// tipo "sin_pactado" corta el pactado desde esa fecha.
function pactadoDelMes(historial, anio, mes, fechaTermino = null) {
    const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate()
    const fin = `${anio}-${String(mes).padStart(2, "0")}-${String(ultimo).padStart(2, "0")}`
    const termino = fechaTermino ? String(fechaTermino).slice(0, 10) : null
    const corte = termino && termino < fin ? termino : fin
    const vigente = historial
        .filter((p) => String(p.vigente_desde).slice(0, 10) <= corte)
        .sort((a, b) => String(b.vigente_desde).localeCompare(String(a.vigente_desde)))[0]
    return vigente && vigente.tipo !== "sin_pactado" ? vigente : null
}

module.exports = { TIPOS, validarPactado, escenarioFijo, completarPactado, pactadoDelMes }
