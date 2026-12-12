// Paquete BY: cartas de amonestación (puro). Cartas tipo con campos automáticos (los de los anexos personalizados más
// {fecha_carta}, {fecha_hechos} y {hechos}); el cuerpo armado queda guardado en la carta y se edita libremente mientras
// es borrador. Base: art. 154 N° 10 del Código del Trabajo (las sanciones, entre ellas la amonestación escrita, deben
// estar en el Reglamento Interno de Orden, Higiene y Seguridad).
const ap = require("../contratos/armar_anexo_personalizado.js")
const { fechaEnTexto } = require("../shared/fechas.js")
const { formatearRut } = require("../shared/rut.js")
const { COMUNAS } = require("../shared/comunas_lre.js")

const FALTA = "________"
const MAX_CUERPO = 12000

const CAMPOS_CARTA = [
    ...ap.CAMPOS.filter(([clave]) => clave !== "fecha_anexo"),
    ["fecha_carta", "Fecha de la carta"],
    ["fecha_hechos", "Fecha de los hechos"],
    ["hechos", "Descripción de los hechos (se escribe al crear la carta)"]
]
const CLAVES = new Set(CAMPOS_CARTA.map(([clave]) => clave))
const PATRON = /\{([a-z_]+)\}/g

// Carta tipo del sistema (si la empresa no tiene una propia).
const CARTA_TIPO = {
    nombre: "Amonestación escrita (carta tipo del sistema)",
    asunto: "Amonestación escrita",
    copia_inspeccion: true,
    cuerpo: [
        "De nuestra consideración:",
        "Por medio de la presente, {empresa} le comunica que ha resuelto aplicarle la sanción de amonestación escrita, conforme al Reglamento Interno de Orden, Higiene y Seguridad de la empresa y al artículo 154 N° 10 del Código del Trabajo, por los siguientes hechos ocurridos el {fecha_hechos}:",
        "{hechos}",
        "Los hechos descritos constituyen un incumplimiento de las obligaciones que le imponen su contrato de trabajo y el Reglamento Interno. Le solicitamos corregir esta conducta y le recordamos que su reiteración podrá dar lugar a las medidas que la ley y el Reglamento Interno contemplan.",
        "Una copia de esta carta se archivará en su carpeta personal.",
        "Sin otro particular, saluda atentamente a usted,"
    ].join("\n\n")
}

const fecha = (f) => (f ? fechaEnTexto(String(f).slice(0, 10)) : null)

function valoresCarta({ contrato, persona, empresa, cargo, trabajador, fechaCarta, fechaHechos, hechos }) {
    return {
        ...ap.valoresDe({ contrato: contrato ?? {}, persona, empresa, cargo, trabajador, fechaAnexo: fechaCarta }),
        fecha_carta: fecha(fechaCarta),
        fecha_hechos: fecha(fechaHechos),
        hechos: String(hechos ?? "").trim() || null
    }
}

const camposDesconocidos = (texto) => [...new Set([...String(texto).matchAll(PATRON)].map((m) => m[1]).filter((c) => !CLAVES.has(c)))]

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

const limpiarTexto = (texto) => String(texto ?? "").replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim()

function validarPlantillaCarta(datos) {
    const nombre = String(datos?.nombre ?? "").trim()
    const asunto = String(datos?.asunto ?? "").trim() || "Amonestación escrita"
    const cuerpo = limpiarTexto(datos?.cuerpo)
    const errores = []
    if (!nombre) errores.push("Indica el nombre de la carta tipo")
    if (nombre.length > 120) errores.push("El nombre supera los 120 caracteres")
    if (asunto.length > 200) errores.push("El asunto supera los 200 caracteres")
    if (!cuerpo) errores.push("Escribe el cuerpo de la carta")
    if (cuerpo.length > MAX_CUERPO) errores.push(`El cuerpo supera los ${MAX_CUERPO} caracteres`)
    const desconocidos = camposDesconocidos(`${asunto} ${cuerpo}`)
    if (desconocidos.length) errores.push(`Usa campos que no existen: ${desconocidos.map((d) => `{${d}}`).join(", ")}`)
    return { errores, plantilla: { nombre, asunto, cuerpo, copia_inspeccion: datos?.copia_inspeccion === true, activa: datos?.activa !== false } }
}

// Asunto y cuerpo de la carta con los datos (también los campos escritos a mano al editar).
function armarTexto({ asunto, cuerpo }, valores) {
    const faltan = new Set()
    return { asunto: reemplazar(limpiarTexto(asunto), valores, faltan), cuerpo: reemplazar(limpiarTexto(cuerpo), valores, faltan), faltan: [...faltan] }
}

const nombreComuna = (codigo) => (codigo && COMUNAS[codigo] ? COMUNAS[codigo].nombre : codigo || "")
const ENTREGAS = { firmada: "Recibida y firmada por el trabajador", se_nego: "El trabajador se negó a firmar (ante testigo)", correo: "Enviada por correo electrónico" }

// Contenido del documento (PDF y Word).
function documentoCarta({ carta, persona, empresa, cargo }) {
    const nombre = [persona.nombres, persona.apellido_paterno, persona.apellido_materno].filter(Boolean).join(" ")
    const tratamiento = persona.sexo_genero === "femenino" ? "Señora" : persona.sexo_genero === "masculino" ? "Señor" : "Señor(a)"
    const comuna = nombreComuna(empresa.comuna)
    return {
        titulo: `CARTA DE AMONESTACIÓN${carta.estado === "anulada" ? " (ANULADA)" : carta.estado === "borrador" ? " (BORRADOR)" : ""}`,
        encabezado: [empresa.razon_social, `RUT ${formatearRut(empresa.rut, empresa.dv)}`, [empresa.direccion, comuna].filter(Boolean).join(", ")].filter(Boolean),
        lugarFecha: `${comuna || "Santiago"}, ${fechaEnTexto(String(carta.fecha).slice(0, 10))}`,
        destinatario: [tratamiento, nombre.toUpperCase(), `RUT ${formatearRut(persona.rut, persona.dv)}`, cargo ? `Cargo: ${cargo}` : null, "Presente"].filter(Boolean),
        asunto: `Ref.: ${carta.asunto}`,
        parrafos: String(carta.cuerpo).split(/\n{2,}/).map((p) => p.trim()).filter(Boolean),
        firma: { empresa: empresa.razon_social, representante: empresa.representante_legal_nombre ?? "", rut: formatearRut(empresa.rut, empresa.dv) },
        copias: [carta.copia_inspeccion ? "Inspección del Trabajo" : null, "Carpeta personal del trabajador"].filter(Boolean),
        recepcion: carta.entrega ? `${ENTREGAS[carta.entrega] ?? carta.entrega}${carta.fecha_entrega ? ` el ${fechaEnTexto(String(carta.fecha_entrega).slice(0, 10))}` : ""}${carta.testigo ? `. Testigo: ${carta.testigo}` : ""}.` : null,
        trabajador: { nombre, rut: formatearRut(persona.rut, persona.dv) }
    }
}

module.exports = { CAMPOS_CARTA, CARTA_TIPO, ENTREGAS, FALTA, valoresCarta, camposDesconocidos, validarPlantillaCarta, armarTexto, documentoCarta }
