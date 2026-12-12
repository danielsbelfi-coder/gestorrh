// Limitador de intentos fallidos. Sirve para frenar la adivinación de contraseñas y de códigos.
//
// Cuenta los fallos de una clave (un email, una IP, un usuario) dentro de una ventana de tiempo. Al llegar al máximo,
// la clave queda bloqueada un rato. Un acierto borra el contador de esa clave.
//
// Paquete CB: los contadores se guardan en la base de datos (tabla intentos_acceso), no en la memoria del servidor.
// Así sobreviven a un deploy o reinicio y valen igual con varias instancias. Las pruebas usan el almacén en memoria,
// que sigue exactamente las mismas reglas.
// La clave se guarda como hash (no el email ni la IP en claro): la tabla no guarda datos personales.
// Los tiempos se guardan en milisegundos (como Date.now()) para poder probar con un reloj simulado.

// Estado siguiente de una clave tras un fallo. registro: { desde, fallos, bloqueadoHasta } o null.
function trasFallo(registro, ahora, { maxIntentos, ventanaMs, bloqueoMs }) {
    const vigente = registro && ahora - registro.desde <= ventanaMs
    const desde = vigente ? registro.desde : ahora
    const fallos = vigente ? registro.fallos + 1 : 1
    const bloqueadoHasta = fallos >= maxIntentos ? ahora + bloqueoMs : (vigente ? registro.bloqueadoHasta : null)
    return { desde, fallos, bloqueadoHasta }
}

function faltaParaDesbloquear(registro, ahora) {
    if (!registro || registro.bloqueadoHasta === null || registro.bloqueadoHasta === undefined) {
        return 0
    }
    return Math.max(0, registro.bloqueadoHasta - ahora)
}

// Para las pruebas: mismas reglas, en un Map.
function almacenEnMemoria() {
    const registros = new Map()
    return {
        registros,
        async leer(clave) {
            return registros.get(clave) ?? null
        },
        async fallo(clave, ahora, reglas) {
            const nuevo = trasFallo(registros.get(clave) ?? null, ahora, reglas)
            registros.set(clave, nuevo)
            return nuevo
        },
        async borrar(clave) {
            registros.delete(clave)
        },
        async limpiar() {}
    }
}

// En la base. El fallo se registra con una sola sentencia (INSERT … ON CONFLICT), así dos intentos simultáneos no
// se pisan. El cálculo es el mismo de trasFallo.
function almacenEnBase() {
    const consultar = async (sql, replacements) => {
        const { sequelize } = require("../shared/database.js")
        const [filas] = await sequelize.query(sql, { replacements })
        return filas
    }
    const aRegistro = (fila) => fila ? { desde: Number(fila.desde), fallos: Number(fila.fallos), bloqueadoHasta: fila.bloqueado_hasta === null ? null : Number(fila.bloqueado_hasta) } : null

    return {
        async leer(clave) {
            const filas = await consultar(`SELECT desde, fallos, bloqueado_hasta FROM intentos_acceso WHERE clave = :clave`, { clave })
            return aRegistro(filas[0])
        },
        async fallo(clave, ahora, { maxIntentos, ventanaMs, bloqueoMs }) {
            const filas = await consultar(`
                INSERT INTO intentos_acceso AS i (clave, desde, fallos, bloqueado_hasta, vence)
                VALUES (:clave, :ahora, 1, CASE WHEN 1 >= :max THEN :ahora + :bloqueo END, :ahora + GREATEST(:ventana, :bloqueo))
                ON CONFLICT (clave) DO UPDATE SET
                    desde = CASE WHEN :ahora - i.desde <= :ventana THEN i.desde ELSE :ahora END,
                    fallos = CASE WHEN :ahora - i.desde <= :ventana THEN i.fallos + 1 ELSE 1 END,
                    bloqueado_hasta = CASE
                        WHEN (CASE WHEN :ahora - i.desde <= :ventana THEN i.fallos + 1 ELSE 1 END) >= :max THEN :ahora + :bloqueo
                        WHEN :ahora - i.desde <= :ventana THEN i.bloqueado_hasta
                        ELSE NULL END,
                    vence = :ahora + GREATEST(:ventana, :bloqueo)
                RETURNING desde, fallos, bloqueado_hasta`,
            { clave, ahora, max: maxIntentos, ventana: ventanaMs, bloqueo: bloqueoMs })
            return aRegistro(filas[0])
        },
        async borrar(clave) {
            await consultar(`DELETE FROM intentos_acceso WHERE clave = :clave`, { clave })
        },
        // Borra contadores que ya no sirven (ventana y bloqueo terminados), de a pocos para no cargar la base.
        async limpiar(ahora) {
            await consultar(`DELETE FROM intentos_acceso WHERE clave IN (SELECT clave FROM intentos_acceso WHERE vence < :ahora LIMIT 200)`, { ahora })
        }
    }
}

class LimitadorIntentos {
    constructor({ nombre, maxIntentos, ventanaMs, bloqueoMs, ahora = () => Date.now(), almacen = almacenEnBase() }) {
        this.nombre = nombre
        this.reglas = { maxIntentos, ventanaMs, bloqueoMs }
        this.ahora = ahora
        this.almacen = almacen
    }

    #clave(clave) {
        const hash = require("crypto").createHash("sha256").update(String(clave)).digest("hex").slice(0, 40)
        return `${this.nombre}:${hash}`
    }

    // Milisegundos que faltan para que termine el bloqueo (0 si no está bloqueada).
    async bloqueadoPorMs(clave) {
        return faltaParaDesbloquear(await this.almacen.leer(this.#clave(clave)), this.ahora())
    }

    // Registra el fallo y devuelve cuánto falta para desbloquear (0 si con este fallo no quedó bloqueada).
    async registrarFallo(clave) {
        const ahora = this.ahora()
        const registro = await this.almacen.fallo(this.#clave(clave), ahora, this.reglas)
        await this.almacen.limpiar(ahora)
        return faltaParaDesbloquear(registro, ahora)
    }

    async reiniciar(clave) {
        await this.almacen.borrar(this.#clave(clave))
    }
}

module.exports = { LimitadorIntentos, trasFallo, faltaParaDesbloquear, almacenEnMemoria, almacenEnBase }
