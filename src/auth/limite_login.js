const { LimitadorIntentos, almacenEnBase } = require("./limitador_intentos.js")
const { TooManyRequestsError } = require("../shared/errors.js")

const QUINCE_MINUTOS = 15 * 60 * 1000

// Por cuenta (email): 5 fallos en 15 minutos bloquean 15 minutos. Protege cada cuenta aunque el atacante cambie de IP.
// Por IP: 30 fallos en 15 minutos. Más holgado a propósito: una oficina entera puede salir con la misma IP.
// El bloqueo por email vale también para emails que no existen, así no se descubre qué cuentas hay.
// Paquete CB: los contadores viven en la base (ver limitador_intentos.js); las pruebas pasan un almacén en memoria.
function crearLimiteLogin(ahora = () => Date.now(), almacen = almacenEnBase()) {
    const porEmail = new LimitadorIntentos({ nombre: "login-email", maxIntentos: 5, ventanaMs: QUINCE_MINUTOS, bloqueoMs: QUINCE_MINUTOS, ahora, almacen })
    const porIp = new LimitadorIntentos({ nombre: "login-ip", maxIntentos: 30, ventanaMs: QUINCE_MINUTOS, bloqueoMs: QUINCE_MINUTOS, ahora, almacen })

    const claveEmail = (email) => String(typeof email === "string" ? email : "").trim().toLowerCase().slice(0, 200)
    const claveIp = (ip) => String(ip ?? "desconocida")

    return {
        // Lanza 429 si la cuenta o la IP están bloqueadas.
        async exigirPermitido(ip, email) {
            const falta = Math.max(await porEmail.bloqueadoPorMs(claveEmail(email)), await porIp.bloqueadoPorMs(claveIp(ip)))
            if (falta > 0) {
                const minutos = Math.ceil(falta / 60000)
                throw new TooManyRequestsError(`Demasiados intentos fallidos. Vuelve a intentarlo en ${minutos} minuto${minutos === 1 ? "" : "s"}.`, Math.ceil(falta / 1000))
            }
        },
        async registrarFallo(ip, email) {
            await porEmail.registrarFallo(claveEmail(email))
            await porIp.registrarFallo(claveIp(ip))
        },
        async registrarExito(email) {
            await porEmail.reiniciar(claveEmail(email))
        }
    }
}

module.exports = { crearLimiteLogin, limiteLogin: crearLimiteLogin() }
