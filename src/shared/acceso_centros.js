// Paquete AW: acceso por centro de costo. Un usuario RRHH o digitador (ASISTENCIA) con centros asignados en una
// empresa solo ve, en esa empresa, a los trabajadores cuyo centro vigente HOY es uno de los suyos, más los
// postulantes (todavía sin contrato ni centro). Los sin centro no los ve. ADMIN y JEFE_RRHH ven todo, y un usuario
// sin centros asignados también. Se oculta con el mismo mecanismo del rol privado (shared/rol_privado.js), y a
// diferencia de este, también en la asistencia: el digitador de una obra solo marca a los de su obra.

const { Op } = require("sequelize")
const { centroEnFecha } = require("../empresas/centros_costo.js")
const { ROLES_QUE_NO_VEN } = require("./rol_privado.js")

// Puro. trabajadores: [{ id, persona_id, estado }] de UNA empresa; historial: [{ trabajador_id, centro_costo_id,
// vigente_desde }]; permitidos: Set de centros. Devuelve los trabajadores ocultos y las personas cuyas relaciones
// (en esa empresa) quedan todas ocultas.
function fueraDeSusCentros({ trabajadores, historial, permitidos, hoy }) {
    const porTrabajador = new Map()
    for (const fila of historial) {
        porTrabajador.set(fila.trabajador_id, [...(porTrabajador.get(fila.trabajador_id) ?? []), fila])
    }
    const ocultos = new Set()
    for (const t of trabajadores) {
        if (t.estado === "postulante") {
            continue
        }
        const centro = centroEnFecha(porTrabajador.get(t.id) ?? [], hoy)
        if (centro === null || !permitidos.has(centro)) {
            ocultos.add(t.id)
        }
    }
    const visiblesPorPersona = new Map()
    for (const t of trabajadores) {
        visiblesPorPersona.set(t.persona_id, (visiblesPorPersona.get(t.persona_id) ?? 0) + (ocultos.has(t.id) ? 0 : 1))
    }
    const personas = [...visiblesPorPersona.entries()].filter(([, visibles]) => visibles === 0).map(([persona]) => persona)
    return { trabajadores: [...ocultos], personas }
}

// Une dos conjuntos de ocultos (rol privado y centros). null si ambos son null.
function unirOcultos(a, b) {
    if (!a) return b ?? null
    if (!b) return a
    const unir = (x, y) => [...new Set([...(x ?? []), ...(y ?? [])])]
    return { trabajadores: unir(a.trabajadores, b.trabajadores), personas: unir(a.personas, b.personas), contratos: unir(a.contratos, b.contratos) }
}

// Centros asignados al usuario en las empresas indicadas: Map empresa_id → Set de centros (solo las que tienen).
async function centrosDelUsuario(usuarioId, empresas) {
    const { UsuarioCentroCosto, CentroCosto } = require("./associations.js")
    const resultado = new Map()
    if (empresas.length === 0) {
        return resultado
    }
    const filas = await UsuarioCentroCosto.findAll({
        where: { usuario_id: usuarioId },
        include: [{ model: CentroCosto, attributes: ["id", "empresa_id"], where: { empresa_id: { [Op.in]: empresas } }, required: true }]
    })
    for (const fila of filas) {
        const empresa = fila.CentroCosto.empresa_id
        resultado.set(empresa, new Set([...(resultado.get(empresa) ?? []), fila.centro_costo_id]))
    }
    return resultado
}

// Ocultos por centro para un usuario: { trabajadores, personas, contratos } o null si no está limitado.
async function calcularOcultosPorCentro(limites, hoy) {
    if (limites.size === 0) {
        return null
    }
    const { Trabajador, CentroCostoTrabajador, ContratoTrabajo } = require("./associations.js")
    const trabajadores = []
    const personas = []
    for (const [empresaId, permitidos] of limites) {
        const deLaEmpresa = await Trabajador.findAll({ where: { empresa_id: empresaId }, attributes: ["id", "persona_id", "estado"] })
        const historial = await CentroCostoTrabajador.findAll({
            attributes: ["trabajador_id", "centro_costo_id", "vigente_desde"],
            where: { trabajador_id: { [Op.in]: deLaEmpresa.map((t) => t.id) } }
        })
        const fuera = fueraDeSusCentros({ trabajadores: deLaEmpresa, historial, permitidos, hoy })
        trabajadores.push(...fuera.trabajadores)
        personas.push(...fuera.personas)
    }
    if (trabajadores.length === 0 && personas.length === 0) {
        return null
    }
    const contratos = trabajadores.length > 0
        ? (await ContratoTrabajo.findAll({ attributes: ["id"], where: { trabajador_id: { [Op.in]: trabajadores } } })).map((c) => c.id)
        : []
    return { trabajadores, personas, contratos }
}

// Centros a los que está limitado el usuario en una empresa, o null si no está limitado (ADMIN, JEFE_RRHH o sin
// centros asignados). Para validar lo que asigna: un usuario limitado solo pone centros suyos.
async function centrosPermitidos(usuarioId, empresaId) {
    const { UsuarioEmpresaRol, Rol } = require("./associations.js")
    const vinculo = await UsuarioEmpresaRol.findOne({ where: { usuario_id: usuarioId, empresa_id: empresaId, estado: "activo" }, include: [Rol] })
    if (!vinculo || !ROLES_QUE_NO_VEN.includes(vinculo.Rol?.codigo)) {
        return null
    }
    return (await centrosDelUsuario(usuarioId, [empresaId])).get(empresaId) ?? null
}

module.exports = { fueraDeSusCentros, unirOcultos, centrosDelUsuario, calcularOcultosPorCentro, centrosPermitidos }
