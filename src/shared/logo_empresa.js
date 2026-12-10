// Paquete BL: logo de la empresa en sus documentos. Se guarda tal cual (PNG o JPG, hasta 500 KB) y se dibuja
// ajustado a una caja, sin deformarlo.
const MAXIMO_BYTES = 500 * 1024

// Tipo y medidas en píxeles leídos de la cabecera del archivo; null si no es un PNG o JPG válido.
function medidasImagen(datos) {
    if (!Buffer.isBuffer(datos) || datos.length < 24) return null
    // PNG: firma de 8 bytes y el bloque IHDR con ancho y alto.
    if (datos.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) && datos.toString("ascii", 12, 16) === "IHDR") {
        return { tipo: "png", ancho: datos.readUInt32BE(16), alto: datos.readUInt32BE(20) }
    }
    // JPG: FFD8 y luego segmentos hasta el SOF (C0-C3, C5-C7, C9-CB, CD-CF), que trae alto y ancho.
    if (datos[0] === 0xff && datos[1] === 0xd8) {
        let i = 2
        while (i + 9 < datos.length) {
            if (datos[i] !== 0xff) return null
            const marca = datos[i + 1]
            if (marca === 0xd8 || marca === 0x01 || (marca >= 0xd0 && marca <= 0xd7)) { i += 2; continue }
            const largo = datos.readUInt16BE(i + 2)
            if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marca)) {
                return { tipo: "jpg", alto: datos.readUInt16BE(i + 5), ancho: datos.readUInt16BE(i + 7) }
            }
            i += 2 + largo
        }
    }
    return null
}

// Revisa el archivo subido (base64) y devuelve { datos, tipo, ancho, alto }, o un error en texto.
function leerLogo(base64) {
    if (typeof base64 !== "string" || base64.trim() === "") return { error: "Elige una imagen PNG o JPG" }
    const limpio = base64.replace(/^data:image\/[a-z+]+;base64,/i, "").replace(/\s/g, "")
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(limpio)) return { error: "La imagen no se pudo leer" }
    const datos = Buffer.from(limpio, "base64")
    if (datos.length > MAXIMO_BYTES) return { error: "La imagen pesa más de 500 KB: achícala o guárdala con menos calidad" }
    const medidas = medidasImagen(datos)
    if (!medidas || medidas.ancho < 1 || medidas.alto < 1) return { error: "El logo debe ser una imagen PNG o JPG" }
    return { datos, ...medidas }
}

// Medidas para que quepa en la caja (anchoMax × altoMax) sin deformarse.
function ajustar(logo, anchoMax, altoMax) {
    const escala = Math.min(anchoMax / logo.ancho, altoMax / logo.alto)
    return { ancho: logo.ancho * escala, alto: logo.alto * escala }
}

// Dibuja el logo en el PDF (pdfkit) con su esquina superior en (x, y); alinear "izquierda" o "derecha" dentro de la
// caja. Devuelve el alto usado (0 sin logo).
function dibujarLogo(doc, logo, { x, y, anchoMax = 130, altoMax = 48, alinear = "izquierda" }) {
    if (!logo?.datos) return 0
    const { ancho, alto } = ajustar(logo, anchoMax, altoMax)
    const xFinal = alinear === "derecha" ? x + anchoMax - ancho : x
    try {
        doc.image(Buffer.from(logo.datos), xFinal, y, { width: ancho, height: alto })
    } catch {
        return 0
    }
    return alto
}

async function logoDeEmpresa(empresaId) {
    if (!empresaId) return null
    const { EmpresaLogo } = require("../empresas/empresa_logo.model.js")
    const fila = await EmpresaLogo.findByPk(empresaId)
    return fila ? { datos: fila.datos, tipo: fila.tipo, ancho: fila.ancho, alto: fila.alto } : null
}

module.exports = { MAXIMO_BYTES, medidasImagen, leerLogo, ajustar, dibujarLogo, logoDeEmpresa }
