const express = require("express")
const helmet = require("helmet")
const path = require("path")
const app = express()
const empresaRoutes = require("./empresas/empresa.routes")
const personaRoutes = require("./trabajadores/persona.routes")
const trabajadorRoutes = require("./trabajadores/trabajador.routes")
const contratoRoutes = require("./contratos/contrato.routes")
const manejarErrores = require("./shared/middlewares/error.middleware")
const cargoRoutes = require("./empresas/cargo.routes.js")
const asistenciaRoutes = require('./asistencia/asistencia.routes.js')
const parametrosRoutes = require('./remuneraciones/parametro_legal.routes.js')
const periodoRemuneracionRoutes = require('./remuneraciones/periodo_remuneracion.routes.js')
const authRoutes = require("./auth/auth.routes.js")
const afpRoutes = require("./remuneraciones/afp.routes.js")
const exCajaRoutes = require("./remuneraciones/ex_caja.routes.js")
const isapreRoutes = require("./remuneraciones/isapre.routes.js")
const cuentaRoutes = require("./cuentas/cuenta.routes.js")
const verificarSesion = require("./shared/middlewares/auth.middleware")
const requiereSoporte = require("./shared/middlewares/requiere-soporte.middleware.js")
const requiereComercial = require("./shared/middlewares/requiere-comercial.middleware.js")
const usuarioCuentaRoutes = require("./usuarios/usuario_cuenta.routes.js")
const requiereAdminCuenta = require("./shared/middlewares/requiere-admin-cuenta.middleware.js")
const empresaCuentaRouter = require("./empresas/empresa_cuenta.routes.js")
const consumoCuentaRoutes = require("./cuentas/consumo_cuenta.routes.js")
const seguridadCuentaRoutes = require("./cuentas/seguridad_cuenta.routes.js")
const planRoutes = require("./cuentas/plan.routes.js")
const conceptoRoutes = require("./remuneraciones/concepto_remuneracion.routes.js")
const variableRoutes = require("./remuneraciones/variable_periodo.routes.js")
const variableRecurrenteRoutes = require("./remuneraciones/variable_recurrente.routes.js")
const importacionCondicionesRoutes = require("./remuneraciones/importacion_condiciones.routes.js")
const cartaAvisoRoutes = require("./remuneraciones/carta_aviso.routes.js")
const programacionTurnoRoutes = require("./asistencia/programacion_turno.routes.js")
const anexoPersonalizadoRoutes = require("./contratos/anexo_personalizado.routes.js")
const anticipoRoutes = require("./remuneraciones/anticipo.routes.js")
const cartaAmonestacionRoutes = require("./trabajadores/carta_amonestacion.routes.js")
const resumenAsistenciaRoutes = require("./asistencia/resumen_asistencia.routes.js")
const licenciaMedicaRoutes = require("./asistencia/licencia_medica.routes.js")
const finiquitoRoutes = require("./remuneraciones/finiquito.routes.js")
const mutualidadRoutes = require("./remuneraciones/mutualidad.routes.js")
const jornadaRoutes = require("./contratos/jornada.routes")
const turnoConduccionRoutes = require("./asistencia/turno_conduccion.routes")
const feriadoRoutes = require("./calendario/feriado.routes")
const soporteRoutes = require("./soporte/soporte.routes")
const accesoCuentaRoutes = require("./soporte/acceso_cuenta.routes")
const pendienteRoutes = require("./pendientes/pendiente.routes")
const factorActualizacionRoutes = require("./remuneraciones/factor_actualizacion.routes")
const dj1887Routes = require("./remuneraciones/dj1887.routes")
const vacacionRoutes = require("./asistencia/vacacion.routes")
const centroCostoRoutes = require("./empresas/centro_costo.routes")
const informeCostoRoutes = require("./remuneraciones/informe_costo.routes")
const informesRoutes = require("./informes/informes.routes")
const sueldoPactadoRoutes = require("./remuneraciones/sueldo_pactado.routes")

// Detrás de un proxy (Render, Railway, Nginx...) la IP real del cliente viene en X-Forwarded-For.
// TRUST_PROXY = cuántos proxies hay delante del servidor (normalmente 1). Sin definir, se ignora esa cabecera.
if (process.env.TRUST_PROXY) {
    app.set("trust proxy", Number(process.env.TRUST_PROXY))
}

app.use(helmet())
// Paquete CQ: el informe del GPS (un .xls en base64) puede pasar de 1 MB; solo esa ruta acepta hasta 12 MB.
app.use("/api/turnos-conduccion/importar-gps", express.json({ limit: "12mb" }))
app.use(express.json({ limit: "1mb" }));

// Para que el hosting compruebe que el servidor está vivo. No requiere sesión ni toca la base de datos.
// "ip" es la IP con que el servidor ve a quien consulta (la suya propia): sirve para comprobar TRUST_PROXY al desplegar.
// Paquete CS: con ?base=1 mide también cuánto demora un viaje a la base de datos (mejor de 5 intentos, en ms): si pasa
// de unos 10 ms, la app y la base están lejos (regiones distintas) y las pantallas que hacen muchas consultas se ponen lentas.
app.get("/api/salud", async (req, res) => {
    const respuesta = { estado: "ok", ip: req.ip }
    if (req.query.base === "1") {
        const { sequelize } = require("./shared/database.js")
        const tiempos = []
        try {
            for (let i = 0; i < 5; i++) {
                const inicio = process.hrtime.bigint()
                await sequelize.query("SELECT 1")
                tiempos.push(Number(process.hrtime.bigint() - inicio) / 1e6)
            }
            respuesta.base_ms = Math.round(Math.min(...tiempos) * 10) / 10
            respuesta.base_ms_primera = Math.round(tiempos[0] * 10) / 10
        } catch {
            respuesta.base = "sin conexión"
        }
    }
    res.status(200).json(respuesta)
})

// Las respuestas de la API traen datos de personas: el navegador no debe guardarlas en su caché
// (en un computador compartido, otra persona podría verlas después de cerrar sesión).
app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store")
    next()
})

app.use("/api/empresas", verificarSesion, empresaRoutes)
app.use("/api/personas", verificarSesion, personaRoutes)
app.use("/api/trabajadores", verificarSesion, trabajadorRoutes)
app.use("/api/contratos", verificarSesion, contratoRoutes)
app.use("/api/cargos", verificarSesion, cargoRoutes)
app.use("/api/asistencias", verificarSesion, asistenciaRoutes)
app.use("/api/parametros-legales", verificarSesion, parametrosRoutes)
app.use("/api/periodos-remuneracion", verificarSesion, periodoRemuneracionRoutes)
app.use("/api/soporte", verificarSesion, requiereSoporte, soporteRoutes)
app.use("/api/cuenta/accesos-soporte", verificarSesion, requiereAdminCuenta, accesoCuentaRoutes)
app.use("/api/auth", authRoutes)
app.use("/api/afps", verificarSesion, afpRoutes)
app.use("/api/ex-cajas", verificarSesion, exCajaRoutes)
app.use("/api/isapres", verificarSesion, isapreRoutes)
app.use("/api/cuentas", verificarSesion, requiereComercial, cuentaRoutes)
app.use("/api/cuenta/usuarios", verificarSesion, requiereAdminCuenta, usuarioCuentaRoutes)
app.use("/api/cuenta/empresas", verificarSesion, requiereAdminCuenta, empresaCuentaRouter)
app.use("/api/cuenta/consumo", verificarSesion, requiereAdminCuenta, consumoCuentaRoutes)
app.use("/api/cuenta/seguridad", verificarSesion, requiereAdminCuenta, seguridadCuentaRoutes)
app.use("/api/planes", verificarSesion, requiereComercial, planRoutes)
app.use("/api/conceptos", verificarSesion, conceptoRoutes)
app.use("/api/variables-recurrentes", verificarSesion, variableRecurrenteRoutes)
app.use("/api/variables", verificarSesion, variableRoutes)
app.use("/api/resumenes-asistencia", verificarSesion, resumenAsistenciaRoutes)
app.use("/api/licencias-medicas", verificarSesion, licenciaMedicaRoutes)
app.use("/api/finiquitos", verificarSesion, finiquitoRoutes)
app.use("/api/mutualidades", verificarSesion, mutualidadRoutes)
app.use("/api/jornadas", verificarSesion, jornadaRoutes)
app.use("/api/turnos-conduccion", verificarSesion, turnoConduccionRoutes.turnos)
app.use("/api/tipos-espera", verificarSesion, turnoConduccionRoutes.tipos)
app.use("/api/feriados", verificarSesion, feriadoRoutes)
app.use("/api/pendientes", verificarSesion, pendienteRoutes)
app.use("/api/factores-actualizacion", verificarSesion, factorActualizacionRoutes)
app.use("/api/dj1887", verificarSesion, dj1887Routes)
app.use("/api/vacaciones", verificarSesion, vacacionRoutes)
app.use("/api/centros-costo", verificarSesion, centroCostoRoutes)
app.use("/api/informes-costo", verificarSesion, informeCostoRoutes)
app.use("/api/informes", verificarSesion, informesRoutes)
app.use("/api/sueldos-pactados", verificarSesion, sueldoPactadoRoutes)
app.use("/api/importar-condiciones", verificarSesion, importacionCondicionesRoutes)
app.use("/api/cartas-aviso", verificarSesion, cartaAvisoRoutes)
app.use("/api/programacion-turnos", verificarSesion, programacionTurnoRoutes)
app.use("/api/anexos-personalizados", verificarSesion, anexoPersonalizadoRoutes)
app.use("/api/anticipos", verificarSesion, anticipoRoutes)
app.use("/api/cartas-amonestacion", verificarSesion, cartaAmonestacionRoutes)
app.use("/api/programacion-dias", verificarSesion, require("./asistencia/programacion_dias.routes.js"))
app.use("/api/asistencia-mes", verificarSesion, require("./asistencia/asistencia_mes.routes.js"))
// Catálogo de bancos para la ficha de la persona y la nómina bancaria.
app.get("/api/bancos", verificarSesion, (req, res) => {
    const { BANCOS } = require("./shared/bancos.js")
    res.status(200).json(Object.entries(BANCOS).map(([codigo, nombre]) => ({ codigo, nombre })))
})

app.use(express.static(path.join(__dirname, "../public")))
app.use(manejarErrores)

module.exports = {
    app
}