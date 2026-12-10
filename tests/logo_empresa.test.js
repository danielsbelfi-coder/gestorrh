const test = require("node:test")
const assert = require("node:assert/strict")
const { medidasImagen, leerLogo, ajustar, dibujarLogo } = require("../src/shared/logo_empresa.js")

// PNG de 3×2 y JPG de 4×5 mínimos (solo la cabecera importa para las medidas).
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from("IHDR"), Buffer.from([0, 0, 0, 3, 0, 0, 0, 2, 8, 6, 0, 0, 0])])
const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x05, 0x00, 0x04, 0x03, 0, 0, 0, 0, 0, 0, 0, 0])

test("medidas de PNG y JPG; otros formatos no", () => {
    assert.deepEqual(medidasImagen(png), { tipo: "png", ancho: 3, alto: 2 })
    assert.deepEqual(medidasImagen(jpg), { tipo: "jpg", ancho: 4, alto: 5 })
    assert.equal(medidasImagen(Buffer.from("GIF89a" + "x".repeat(30))), null)
    assert.equal(medidasImagen("hola"), null)
})

test("leerLogo: base64 con o sin prefijo data:, tamaño máximo y formato", () => {
    assert.equal(leerLogo(`data:image/png;base64,${png.toString("base64")}`).tipo, "png")
    assert.equal(leerLogo(jpg.toString("base64")).alto, 5)
    assert.match(leerLogo("").error, /Elige una imagen/)
    assert.match(leerLogo("@@@").error, /no se pudo leer/)
    assert.match(leerLogo(Buffer.alloc(600 * 1024).toString("base64")).error, /500 KB/)
    assert.match(leerLogo(Buffer.from("<svg></svg>".repeat(5)).toString("base64")).error, /PNG o JPG/)
})

test("ajustar sin deformar y dibujar sin logo no ocupa espacio", () => {
    assert.deepEqual(ajustar({ ancho: 600, alto: 200 }, 130, 45), { ancho: 130, alto: 130 / 3 })
    assert.deepEqual(ajustar({ ancho: 200, alto: 300 }, 130, 45), { ancho: 30, alto: 45 })
    assert.equal(dibujarLogo({}, null, { x: 0, y: 0 }), 0)
})
