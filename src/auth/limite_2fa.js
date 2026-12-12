const { LimitadorIntentos, almacenEnBase } = require("./limitador_intentos.js")
const { TooManyRequestsError } = require("../shared/errors.js")
const { INTENTOS_MAXIMOS, VENTANA_INTENTOS_MIN, BLOQUEO_MIN } = require("../shared/constantes.js")

const MINUTO = 60 * 1000

// Intentos fallidos del código de verificación, por usuario: 5 fallos en 15 minutos bloquean 15 minutos.
// Mismo limitador que el login (ver limitador_intentos.js): desde el paquete CB, guardado en la base.
// Sin esto, un código de 6 dígitos se podría adivinar probando muchas veces.
function crearLimite2fa(ahora = () => Date.now(), almacen = almacenEnBase()) {
    const porUsuario = new LimitadorIntentos({
        nombre: "2fa",
        maxIntentos: INTENTOS_MAXIMOS,
        ventanaMs: VENTANA_INTENTOS_MIN * MINUTO,
        bloqueoMs: BLOQUEO_MIN * MINUTO,
        ahora,
        almacen
    })

    return {
        // Lanza 429 si el usuario está bloqueado.
        async exigirPermitido(usuarioId) {
            const falta = await porUsuario.bloqueadoPorMs(usuarioId)
            if (falta > 0) {
                const minutos = Math.ceil(falta / MINUTO)
                throw new TooManyRequestsError(`Demasiados códigos incorrectos. Vuelve a intentarlo en ${minutos} minuto${minutos === 1 ? "" : "s"}.`, Math.ceil(falta / 1000))
            }
        },
        // Devuelve true si con este fallo el usuario quedó bloqueado (para borrar la sesión pendiente).
        async registrarFallo(usuarioId) {
            return (await porUsuario.registrarFallo(usuarioId)) > 0
        },
        async registrarExito(usuarioId) {
            await porUsuario.reiniciar(usuarioId)
        }
    }
}

module.exports = { crearLimite2fa, limite2fa: crearLimite2fa() }
