// Paquete BP: anexos personalizados. Plantillas de cláusulas de cada empresa con campos automáticos ({trabajador},
// {cargo}, …) que se reemplazan por los datos del trabajador y su contrato al crear el anexo; el texto armado queda
// guardado en el anexo (es lo que se firma) y se puede corregir mientras esté pendiente.
const { formatearRut } = require("../shared/rut.js")
const { fechaEnTexto } = require("../shared/fechas.js")
const { pesosEnPalabras } = require("../shared/numero_en_palabras.js")
const { COMUNAS } = require("../shared/comunas_lre.js")
const { armarAnexo } = require("./armar_anexo.js")
const { nombreBanco } = require("../shared/bancos.js")

const MAX_CLAUSULAS = 25
const MAX_TEXTO = 8000
const FALTA = "________"
const TIPOS_CONTRATO = { indefinido: "indefinido", plazo_fijo: "a plazo fijo", obra_faena: "por obra o faena" }
const nombreComuna = (codigo) => (codigo && COMUNAS[codigo] ? COMUNAS[codigo].nombre : codigo || null)
const fecha = (f) => (f ? fechaEnTexto(String(f).slice(0, 10)) : null)

// Campos automáticos disponibles (clave → descripción), en el orden en que se muestran en la pantalla.
const CAMPOS = [
    ["trabajador", "Nombre completo del trabajador"],
    ["tratamiento", "don / doña"],
    ["rut_trabajador", "RUT del trabajador"],
    ["nacionalidad", "Nacionalidad"],
    ["estado_civil", "Estado civil"],
    ["fecha_nacimiento", "Fecha de nacimiento"],
    ["domicilio_trabajador", "Domicilio del trabajador"],
    ["correo_trabajador", "Correo del trabajador"],
    ["telefono_trabajador", "Teléfono del trabajador"],
    ["banco", "Banco del trabajador"],
    ["tipo_cuenta", "Tipo de cuenta"],
    ["numero_cuenta", "Número de cuenta"],
    ["empresa", "Razón social"],
    ["rut_empresa", "RUT de la empresa"],
    ["representante", "Representante legal"],
    ["rut_representante", "RUT del representante"],
    ["domicilio_empresa", "Dirección de la empresa"],
    ["comuna_empresa", "Comuna de la empresa"],
    ["correo_empresa", "Correo de la empresa"],
    ["cargo", "Cargo"],
    ["funciones", "Funciones del contrato"],
    ["lugar_prestacion", "Lugar de prestación de servicios"],
    ["comuna_prestacion", "Comuna de prestación de servicios"],
    ["tipo_contrato", "Tipo de contrato (indefinido, a plazo fijo…)"],
    ["fecha_inicio", "Fecha de inicio del contrato"],
    ["fecha_ingreso", "Fecha de ingreso del trabajador"],
    ["fecha_termino", "Fecha de término del contrato"],
    ["sueldo_base", "Sueldo base en números y palabras"],
    ["fecha_anexo", "Fecha del anexo"]
]
const CLAVES = new Set(CAMPOS.map(([clave]) => clave))
const PATRON = /\{([a-z_]+)\}/g

// Valores de los campos para un contrato (null = dato que falta).
function valoresDe({ contrato, persona, empresa, cargo, trabajador, fechaAnexo }) {
    const nombre = [persona.nombres, persona.apellido_paterno, persona.apellido_materno].filter(Boolean).join(" ")
    const sueldo = Number(contrato.sueldo_base)
    return {
        trabajador: nombre || null,
        tratamiento: persona.sexo_genero === "femenino" ? "doña" : persona.sexo_genero === "masculino" ? "don" : "don(ña)",
        rut_trabajador: persona.rut ? formatearRut(persona.rut, persona.dv) : null,
        nacionalidad: persona.nacionalidad || null,
        estado_civil: persona.estado_civil || null,
        fecha_nacimiento: fecha(persona.fecha_nacimiento),
        domicilio_trabajador: persona.direccion || null,
        correo_trabajador: persona.email || null,
        telefono_trabajador: persona.telefono || null,
        banco: nombreBanco(persona) || null,
        tipo_cuenta: persona.tipo_cuenta || null,
        numero_cuenta: persona.numero_cuenta || null,
        empresa: empresa.razon_social || null,
        rut_empresa: empresa.rut ? formatearRut(empresa.rut, empresa.dv) : null,
        representante: empresa.representante_legal_nombre || null,
        rut_representante: empresa.representante_legal_rut || null,
        domicilio_empresa: empresa.direccion || null,
        comuna_empresa: nombreComuna(empresa.comuna),
        correo_empresa: empresa.email || null,
        cargo: cargo || null,
        funciones: contrato.funciones || null,
        lugar_prestacion: contrato.lugar_prestacion_servicios || null,
        comuna_prestacion: nombreComuna(contrato.comuna_prestacion),
        tipo_contrato: TIPOS_CONTRATO[contrato.tipo_contrato] ?? null,
        fecha_inicio: fecha(contrato.fecha_inicio),
        fecha_ingreso: fecha(trabajador?.fecha_ingreso ?? contrato.fecha_inicio),
        fecha_termino: fecha(contrato.fecha_termino),
        sueldo_base: Number.isFinite(sueldo) && sueldo > 0 ? `$${Math.round(sueldo).toLocaleString("es-CL")} (${pesosEnPalabras(Math.round(sueldo))})` : null,
        fecha_anexo: fecha(fechaAnexo)
    }
}

// Campos que no existen en un texto.
const camposDesconocidos = (texto) => [...new Set([...String(texto).matchAll(PATRON)].map((m) => m[1]).filter((c) => !CLAVES.has(c)))]

// Reemplaza los campos; los que no tienen dato quedan como línea para completar a mano.
function reemplazar(texto, valores, faltan) {
    return String(texto).replace(PATRON, (todo, clave) => {
        if (!CLAVES.has(clave)) return todo
        const valor = valores[clave]
        if (valor === null || valor === undefined || valor === "") {
            faltan.add(clave)
            return FALTA
        }
        return String(valor)
    })
}

function limpiarClausulas(clausulas) {
    return (Array.isArray(clausulas) ? clausulas : []).map((c) => ({
        titulo: String(c?.titulo ?? "").trim().replace(/\s+/g, " "),
        texto: String(c?.texto ?? "").replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim()
    }))
}

// Errores de las cláusulas (de una plantilla o de un anexo).
function erroresClausulas(clausulas, { conCampos }) {
    const errores = []
    if (clausulas.length === 0) errores.push("Agrega al menos una cláusula")
    if (clausulas.length > MAX_CLAUSULAS) errores.push(`Máximo ${MAX_CLAUSULAS} cláusulas por anexo`)
    clausulas.forEach((c, i) => {
        if (!c.texto) errores.push(`La cláusula ${i + 1} no tiene texto`)
        if (c.texto.length > MAX_TEXTO) errores.push(`La cláusula ${i + 1} supera los ${MAX_TEXTO} caracteres`)
        if (c.titulo.length > 120) errores.push(`El título de la cláusula ${i + 1} supera los 120 caracteres`)
        const desconocidos = conCampos ? camposDesconocidos(`${c.titulo} ${c.texto}`) : []
        if (desconocidos.length) errores.push(`La cláusula ${i + 1} usa campos que no existen: ${desconocidos.map((d) => `{${d}}`).join(", ")}`)
    })
    return errores
}

function validarPlantilla(datos) {
    const nombre = String(datos?.nombre ?? "").trim()
    const titulo = String(datos?.titulo ?? "").trim() || "ANEXO DE CONTRATO DE TRABAJO"
    const clausulas = limpiarClausulas(datos?.clausulas)
    const errores = []
    if (!nombre) errores.push("Indica el nombre de la plantilla")
    if (nombre.length > 120) errores.push("El nombre supera los 120 caracteres")
    if (titulo.length > 160) errores.push("El título supera los 160 caracteres")
    errores.push(...erroresClausulas(clausulas, { conCampos: true }))
    return {
        errores,
        plantilla: { nombre, titulo, clausulas, adjuntar_siempre: datos?.adjuntar_siempre === true, activa: datos?.activa !== false }
    }
}

// Cláusulas de la plantilla con los datos del trabajador: { titulo, clausulas, faltan }.
function armarDesdePlantilla(plantilla, valores) {
    const faltan = new Set()
    const clausulas = limpiarClausulas(plantilla.clausulas).map((c) => ({ titulo: reemplazar(c.titulo, valores, faltan), texto: reemplazar(c.texto, valores, faltan) }))
    return { titulo: reemplazar(plantilla.titulo || "ANEXO DE CONTRATO DE TRABAJO", valores, faltan), clausulas, faltan: [...faltan] }
}

const UNIDADES = ["", "PRIMERO", "SEGUNDO", "TERCERO", "CUARTO", "QUINTO", "SEXTO", "SÉPTIMO", "OCTAVO", "NOVENO"]
function ordinal(n) {
    if (n < 10) return UNIDADES[n]
    const decena = ["", "DÉCIMO", "VIGÉSIMO", "TRIGÉSIMO"][Math.floor(n / 10)]
    return n % 10 === 0 ? decena : `${decena} ${UNIDADES[n % 10]}`
}

// Documento (misma estructura que el contrato y el anexo del sistema, para dibujarContrato y el Word).
function armarDocumentoPersonalizado({ anexo, contrato, tipoOriginal, persona, empresa, cargo }) {
    const base = armarAnexo({
        anexo: { fecha_vigencia: anexo.fecha, campo_modificado: "personalizado", valor_nuevo: "", estado_firma: anexo.estado === "anulado" ? "rechazado" : "pendiente" },
        contrato, tipoOriginal, persona, empresa, cargo
    })
    const cuerpo = [
        { titulo: "", texto: base.clausulas[0].texto },
        ...anexo.clausulas,
        { titulo: "", texto: "En todo lo no modificado ni complementado por el presente anexo, rige íntegramente el contrato de trabajo individual y sus anexos anteriores, los que se entienden formar un solo todo con este instrumento." },
        { titulo: "", texto: "El presente anexo se firma en dos ejemplares de igual tenor y fecha, quedando uno en poder de cada parte." }
    ]
    return {
        titulo: anexo.titulo.toUpperCase() + (anexo.estado === "anulado" ? " (ANULADO)" : ""),
        lugarFecha: base.lugarFecha,
        empleador: base.empleador,
        trabajador: base.trabajador,
        introduccion: "Entre las partes individualizadas se acuerda el siguiente anexo de contrato de trabajo:",
        clausulas: cuerpo.map((c, i) => ({ ordinal: ordinal(i + 1), titulo: c.titulo ? c.titulo.toUpperCase() : "", texto: c.texto })),
        firmas: base.firmas
    }
}

module.exports = {
    CAMPOS, MAX_CLAUSULAS, valoresDe, camposDesconocidos, reemplazar, limpiarClausulas, erroresClausulas,
    validarPlantilla, armarDesdePlantilla, ordinal, armarDocumentoPersonalizado
}
