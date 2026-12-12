const { ValidationError } = require("./errors.js")

// Paquete CB: un identificador que llega en la URL o en el cuerpo debe ser un entero positivo. Sin esta revisión,
// un dato vacío o con letras llega a la base como NaN y termina en «error interno» (500) en vez de un 400 claro.
function enteroPositivo(valor, campo = "id") {
    const texto = String(valor ?? "").trim()
    if (!/^[1-9]\d{0,9}$/.test(texto) || Number(texto) > 2147483647) {
        throw new ValidationError(`Falta ${campo} o no es un número válido`)
    }
    return Number(texto)
}

module.exports = { enteroPositivo }
