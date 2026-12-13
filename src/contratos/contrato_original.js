// El contrato firmado es inamovible: sus cambios constan en anexos. La fila del contrato guarda las condiciones
// vigentes (para el cálculo), así que el documento del contrato se arma con los valores originales, que son el
// valor anterior del primer anexo firmado de cada campo. Funciones puras.
const { expandirAnexos } = require("./anexo_sucursal.js")

function ordenFirma(a, b) {
    return String(a.fecha_firma ?? "").localeCompare(String(b.fecha_firma ?? "")) || a.id - b.id
}

function contratoOriginal(contrato, anexos) {
    const original = { ...contrato }
    // El anexo de sucursal se mira como tres anexos (sucursal, lugar y comuna).
    // Paquete BQ: la jornada alternativa no es un campo del contrato.
    const firmados = expandirAnexos(anexos.filter((anexo) => anexo.estado_firma === "firmado" && anexo.campo_modificado !== "jornada_alternativa")).sort(ordenFirma)
    const vistos = new Set()
    for (const anexo of firmados) {
        if (!vistos.has(anexo.campo_modificado)) {
            vistos.add(anexo.campo_modificado)
            original[anexo.campo_modificado] = anexo.valor_anterior
        }
    }
    return original
}

// Un contrato que pasó a indefinido por anexo ya no tiene fecha de término vigente (la del plazo fijo queda en el original).
function fechaTerminoVigente(contrato) {
    return contrato.tipo_contrato === "indefinido" ? null : contrato.fecha_termino ?? null
}

// Paquete CO: el último día de la relación. Un finiquito anticipado (fecha de término del trabajador) corta antes
// que el término pactado de un plazo fijo, así que manda la fecha más temprana de las dos.
function terminoEfectivo(contrato, trabajador) {
    const fechas = [fechaTerminoVigente(contrato), trabajador?.fecha_termino]
        .filter(Boolean)
        .map((f) => String(f).slice(0, 10))
        .sort()
    return fechas[0] ?? null
}

module.exports = { contratoOriginal, fechaTerminoVigente, terminoEfectivo }
