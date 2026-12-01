// Paquete AQ: rol privado. Un trabajador con un contrato (no anulado) marcado como rol privado solo lo ven
// ADMIN y JEFE_RRHH. Para RRHH y el digitador (ASISTENCIA) desaparece: personas, trabajadores, contratos, anexos,
// liquidaciones, finiquitos, vacaciones, licencias, variables, resúmenes, nómina, PDF masivos, pendientes...
// Excepción: la asistencia (libro, marcas, turnos de conducción) se sigue registrando, sin montos.
//
// Cómo se oculta: el middleware de sesión calcula los ids ocultos para el usuario y los deja en el contexto de la
// petición (AsyncLocalStorage). Un hook de Sequelize, instalado en todos los modelos, agrega a cada consulta (y a
// sus include) la condición «no es uno de los ocultos» según la columna del modelo: trabajador_id, persona_id o
// contrato_id, o el id en Trabajador, Persona y ContratoTrabajo. Así ningún servicio tiene que acordarse del filtro.
// Las consultas SQL directas (exportación, consumo del plan, eliminación) no pasan por aquí: son del administrador.

const { AsyncLocalStorage } = require("node:async_hooks")
const { Op } = require("sequelize")

const ROLES_QUE_NO_VEN = ["RRHH", "ASISTENCIA"]

const contexto = new AsyncLocalStorage()

// Rutas de asistencia: aquí no se oculta a nadie (sí se limpian los montos de los trabajadores de rol privado).
const RUTAS_ASISTENCIA = ["/api/asistencias", "/api/turnos-conduccion", "/api/tipos-espera", "/api/feriados", "/api/jornadas"]

function rutaSinQuery(url) {
    return String(url).split("?")[0]
}

function esRutaDeAsistencia(url) {
    const ruta = rutaSinQuery(url)
    return RUTAS_ASISTENCIA.some((prefijo) => ruta === prefijo || ruta.startsWith(`${prefijo}/`))
}

// Las pantallas de asistencia piden la lista de trabajadores y personas con ?vista=asistencia.
function esListaParaAsistencia(metodo, url) {
    if (metodo !== "GET") {
        return false
    }
    const [ruta, query = ""] = String(url).split("?")
    return (ruta === "/api/trabajadores" || ruta === "/api/personas") && new URLSearchParams(query).get("vista") === "asistencia"
}

// Empresas (de las permitidas) donde el usuario no ve el rol privado. rolesPorEmpresa: Map empresa_id → rol.
function empresasSinRolPrivado(empresasPermitidas, rolesPorEmpresa) {
    return empresasPermitidas.filter((id) => ROLES_QUE_NO_VEN.includes(rolesPorEmpresa.get(id)))
}

// Columna del modelo que se filtra y conjunto de ids ocultos que le corresponde.
function columnaFiltrada(modelo) {
    if (modelo.name === "Trabajador") return { columna: "id", conjunto: "trabajadores" }
    if (modelo.name === "Persona") return { columna: "id", conjunto: "personas" }
    if (modelo.name === "ContratoTrabajo") return { columna: "id", conjunto: "contratos" }
    const atributos = modelo.rawAttributes ?? {}
    if (atributos.trabajador_id) return { columna: "trabajador_id", conjunto: "trabajadores" }
    if (atributos.persona_id) return { columna: "persona_id", conjunto: "personas" }
    if (atributos.contrato_id) return { columna: "contrato_id", conjunto: "contratos" }
    return null
}

// Condición «no es uno de los ocultos» para el modelo, o null si no hay nada que ocultar.
function condicionPara(modelo, ocultos) {
    const filtro = columnaFiltrada(modelo)
    const ids = filtro ? ocultos?.[filtro.conjunto] : null
    if (!ids || ids.length === 0) {
        return null
    }
    return { [filtro.columna]: { [Op.notIn]: ids } }
}

function dependeDelDueno(include) {
    const asociacion = include.association
    if (!asociacion || asociacion.associationType !== "BelongsTo") {
        return false
    }
    return asociacion.source?.rawAttributes?.[asociacion.foreignKey]?.allowNull === false
}

function agregarCondicion(where, condicion) {
    return where === undefined || where === null ? condicion : { [Op.and]: [where, condicion] }
}

// Aplica la condición a la consulta principal y a sus include (recursivo).
// - Include «hacia arriba» (belongsTo con clave obligatoria: la corrección de una marca, la línea de una
//   liquidación): la fila depende de ese dueño, así que se oculta con él (required: true).
// - Los demás (un periodo con sus liquidaciones) quedan opcionales si no tenían where: ocultar a un trabajador no
//   debe ocultar el periodo que lo incluye.
function aplicarFiltro(modelo, opciones, ocultos) {
    const condicion = condicionPara(modelo, ocultos)
    if (condicion) {
        opciones.where = agregarCondicion(opciones.where, condicion)
    }
    for (const include of opciones.include ?? []) {
        if (!include || typeof include !== "object" || !include.model) {
            continue
        }
        const condicionInclude = condicionPara(include.model, ocultos)
        if (condicionInclude) {
            include.required = dependeDelDueno(include) ? true : include.required ?? Boolean(include.where)
            include.where = agregarCondicion(include.where, condicionInclude)
        }
        // Los include anidados (el where de este include ya quedó puesto arriba).
        aplicarFiltro({}, { include: include.include ?? [] }, ocultos)
    }
    return opciones
}

// Hooks en todos los modelos. Se instala una vez, después de definir los modelos y sus asociaciones.
function instalarFiltroRolPrivado(sequelize) {
    for (const modelo of Object.values(sequelize.models)) {
        // Todos los modelos: aunque el modelo no se filtre, puede incluir modelos filtrados (un periodo con sus liquidaciones).
        modelo.addHook("beforeFindAfterExpandIncludeAll", "rolPrivado", (opciones) => {
            const ocultos = contexto.getStore()
            if (ocultos) aplicarFiltro(modelo, opciones, ocultos)
        })
        if (columnaFiltrada(modelo)) {
            modelo.addHook("beforeCount", "rolPrivado", (opciones) => {
                const ocultos = contexto.getStore()
                const condicion = ocultos ? condicionPara(modelo, ocultos) : null
                if (condicion) opciones.where = agregarCondicion(opciones.where, condicion)
            })
        }
    }
}

// Ids ocultos para un usuario: trabajadores con un contrato de rol privado (no anulado) en las empresas donde el
// usuario es RRHH o ASISTENCIA, sus personas y todos sus contratos. null si no hay nada que ocultar.
async function calcularOcultos(empresas, { ContratoTrabajo, Trabajador }) {
    if (empresas.length === 0) {
        return null
    }
    const privados = await ContratoTrabajo.findAll({
        attributes: ["trabajador_id"],
        where: { rol_privado: true, estado: { [Op.ne]: "anulado" } },
        include: [{ model: Trabajador, attributes: ["id", "persona_id"], where: { empresa_id: { [Op.in]: empresas } }, required: true }]
    })
    if (privados.length === 0) {
        return null
    }
    const trabajadores = [...new Set(privados.map((c) => c.trabajador_id))]
    const personas = [...new Set(privados.map((c) => c.Trabajador.persona_id))]
    const contratos = (await ContratoTrabajo.findAll({ attributes: ["id"], where: { trabajador_id: { [Op.in]: trabajadores } } })).map((c) => c.id)
    return { trabajadores, personas, contratos }
}

// En las rutas de asistencia y en las listas con ?vista=asistencia el trabajador de rol privado sí aparece, pero
// sin montos ni datos personales (la misma limpieza del digitador). conjunto: ids ocultos; clave: campo que los
// identifica en cada elemento. Si la petición es de un trabajador oculto (?trabajador_id=), se limpia todo.
function limpiarOcultos(cuerpo, { conjunto, clave, trabajadorPedido, limpiar }) {
    const ids = new Set(conjunto ?? [])
    if (ids.size === 0) {
        return cuerpo
    }
    if (trabajadorPedido !== undefined && ids.has(Number(trabajadorPedido))) {
        return limpiar(cuerpo)
    }
    if (!Array.isArray(cuerpo)) {
        return cuerpo
    }
    return cuerpo.map((elemento) => {
        const plano = elemento && typeof elemento.toJSON === "function" ? elemento.toJSON() : elemento
        return plano && ids.has(Number(plano[clave])) ? limpiar(plano) : elemento
    })
}

// Cómo se limpia la respuesta de cada ruta exenta.
function reglaDeLimpieza(url) {
    const ruta = rutaSinQuery(url)
    if (ruta === "/api/personas") return { conjunto: "personas", clave: "id" }
    if (ruta === "/api/trabajadores" || ruta === "/api/turnos-conduccion/trabajadores") return { conjunto: "trabajadores", clave: "id" }
    return { conjunto: "trabajadores", clave: "trabajador_id" }
}

module.exports = {
    ROLES_QUE_NO_VEN,
    RUTAS_ASISTENCIA,
    contexto,
    esRutaDeAsistencia,
    esListaParaAsistencia,
    empresasSinRolPrivado,
    columnaFiltrada,
    condicionPara,
    aplicarFiltro,
    instalarFiltroRolPrivado,
    calcularOcultos,
    limpiarOcultos,
    reglaDeLimpieza
}
