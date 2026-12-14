// Paquete CR: descarga de «Asistencia del mes» en Excel y PDF.
const test = require("node:test")
const assert = require("node:assert/strict")
const PDFDocument = require("pdfkit")
const { claveDelDia, colorDe, hojasExcel, dibujarPdfAsistencia } = require("../src/asistencia/exportar_asistencia_mes.js")

const dia = (fecha, extra = {}) => ({ fecha, esperado: "laboral", letra: null, marca: null, feriado: null, ...extra })

test("claves del día como en la pantalla", () => {
    assert.deepEqual(claveDelDia(dia("2027-02-01")), { texto: "T", clave: "T" })
    assert.deepEqual(claveDelDia(dia("2027-02-07")), { texto: "T", clave: "T_especial" }) // domingo trabajado
    assert.deepEqual(claveDelDia(dia("2027-02-02", { esperado: "libre" })), { texto: "D", clave: "D" })
    assert.deepEqual(claveDelDia(dia("2027-02-02", { esperado: "feriado", feriado: "X" })), { texto: "•", clave: "descanso_especial" })
    assert.deepEqual(claveDelDia(dia("2027-02-02", { esperado: "fuera_contrato" })), { texto: "", clave: "fuera" })
    assert.deepEqual(claveDelDia(dia("2027-02-02", { esperado: "turnos", art25: true })), { texto: "", clave: "sin_programar" })
    assert.deepEqual(claveDelDia(dia("2027-02-02", { esperado: "turnos", art25: true, programado: true })), { texto: "T", clave: "T" })
    assert.deepEqual(claveDelDia(dia("2027-02-02", { esperado: "turnos", art25: true, programado: false })), { texto: "D", clave: "D" })
    assert.deepEqual(claveDelDia(dia("2027-02-02", { letra: "F", marca: { estado: "aprobada" } })), { texto: "F", clave: "F", pendiente: false })
    const pendiente = claveDelDia(dia("2027-02-02", { letra: "F", marca: { estado: "pendiente" } }))
    assert.equal(pendiente.texto, "F*")
    assert.deepEqual(colorDe(pendiente), { fondo: "FFFFFF", letra: "CF222E" })
    assert.deepEqual(colorDe({ clave: "F" }), { fondo: "CF222E", letra: "FFFFFF" })
})

function datosDePrueba(cuantos) {
    const dias = Array.from({ length: 28 }, (_, i) => {
        const fecha = `2027-02-${String(i + 1).padStart(2, "0")}`
        return { fecha, dia: i + 1, diaSemana: ((i) % 7) + 1, corto: "lu" }
    })
    const trabajadores = Array.from({ length: cuantos }, (_, n) => ({
        trabajador_id: n + 1, rut: `${n + 1}-K`, nombre: `Trabajador ${n + 1}`, cargo: "Chofer", centro: null,
        dias: dias.map((d) => dia(d.fecha, n === 0 && d.dia === 3 ? { letra: "F", marca: { estado: "aprobada" } } : {})),
        totales: { fallas: n === 0 ? 1 : 0, permisos: 0, sin_goce: 0, vacaciones: 0, licencias: 0, minutos_atraso: 0, pendientes: 0 },
        cerrado: n % 2 === 0
    }))
    return { empresa_id: 1, anio: 2027, mes: 2, dias, trabajadores }
}
const opciones = { empresa: { razon_social: "Empresa de prueba", rut: "1", dv: "9" }, filtro: "solo sin cerrar", generado: "hoy" }

test("Excel: hoja de asistencia con totales y hoja de información con el filtro", () => {
    const [hoja, info] = hojasExcel(datosDePrueba(2), opciones)
    assert.equal(hoja.filas.length, 3)
    assert.deepEqual(hoja.filas[0].slice(0, 5), ["RUT", "Trabajador", "Cargo", "Centro de costo", "1 lu"])
    assert.equal(hoja.filas[1][4 + 2], "F")
    assert.equal(hoja.filas[1].at(-7), 1) // fallas
    assert.equal(hoja.filas[1].at(-1), "Cerrada")
    assert.deepEqual(hoja.estiloCelda(1, 6).fondo, "CF222E")
    assert.equal(hoja.estiloCelda(1, 1), null)
    assert.ok(info.filas.some((f) => f[0] === "Filtro" && f[1] === "solo sin cerrar"))
})

function paginasDelPdf(datos) {
    const doc = new PDFDocument({ size: "LETTER", layout: "landscape", margin: 28 })
    let paginas = 1
    doc.on("pageAdded", () => paginas++)
    dibujarPdfAsistencia(doc, datos, opciones)
    doc.end()
    return paginas
}

test("PDF: pocas filas en una página; muchas, en varias sin hojas en blanco", () => {
    assert.equal(paginasDelPdf(datosDePrueba(5)), 1)
    const muchas = paginasDelPdf(datosDePrueba(80))
    assert.ok(muchas >= 3 && muchas <= 4, `páginas: ${muchas}`)
})
