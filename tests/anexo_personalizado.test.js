// Paquete BP: anexos personalizados (plantillas con campos automáticos).
const test = require("node:test")
const assert = require("node:assert/strict")
const ap = require("../src/contratos/armar_anexo_personalizado.js")

const persona = { nombres: "Mario Alberto", apellido_paterno: "Troncoso", apellido_materno: "Morales", rut: "13418693", dv: "3", sexo_genero: "masculino", nacionalidad: "chilena", estado_civil: "casado", direccion: "Vilama 967, Antofagasta", email: "mario@example.com", fecha_nacimiento: "1978-01-05" }
const empresa = { razon_social: "Buses Biaggini SpA", rut: "78119369", dv: "0", representante_legal_nombre: "Sidney Biaggini Gómez", representante_legal_rut: "11.344.632-3", direccion: "Rolando Biaggini 620", comuna: "02102", email: "busesbiaggini@example.com" }
const contrato = { tipo_contrato: "plazo_fijo", fecha_inicio: "2026-11-23", fecha_termino: "2026-12-22", sueldo_base: 600000, lugar_prestacion_servicios: "Rolando Biaggini 620", funciones: null }

test("valores de los campos y reemplazo; los datos que faltan quedan para completar", () => {
    const valores = ap.valoresDe({ contrato, persona, empresa, cargo: "Conductor", trabajador: { fecha_ingreso: "2026-11-23" }, fechaAnexo: "2026-11-23" })
    assert.equal(valores.trabajador, "Mario Alberto Troncoso Morales")
    assert.equal(valores.rut_trabajador, "13.418.693-3")
    assert.equal(valores.rut_empresa, "78.119.369-0")
    assert.equal(valores.sueldo_base, "$600.000 (seiscientos mil pesos)")
    assert.equal(valores.tipo_contrato, "a plazo fijo")
    assert.equal(valores.fecha_ingreso, "23 de noviembre de 2026")
    const faltan = new Set()
    const texto = ap.reemplazar("{tratamiento} {trabajador} ({cargo}): correos {correo_empresa} y {correo_trabajador}; funciones: {funciones}; {otro}", valores, faltan)
    assert.equal(texto, "don Mario Alberto Troncoso Morales (Conductor): correos busesbiaggini@example.com y mario@example.com; funciones: ________; {otro}")
    assert.deepEqual([...faltan], ["funciones"])
})

test("validar plantilla: nombre, cláusulas y campos que no existen", () => {
    const ok = ap.validarPlantilla({ nombre: " Conductores ", clausulas: [{ titulo: " Funciones  del trabajador ", texto: "1. Conducir\r\n2. Revisar\n\n\n\nfin  " }], adjuntar_siempre: true })
    assert.deepEqual(ok.errores, [])
    assert.deepEqual(ok.plantilla, { nombre: "Conductores", titulo: "ANEXO DE CONTRATO DE TRABAJO", clausulas: [{ titulo: "Funciones del trabajador", texto: "1. Conducir\n2. Revisar\n\nfin" }], adjuntar_siempre: true, activa: true })
    const mal = ap.validarPlantilla({ nombre: "", clausulas: [{ titulo: "", texto: "Hola {trabajadr} y {cargo}" }, { titulo: "x", texto: "  " }] })
    assert.deepEqual(mal.errores, ["Indica el nombre de la plantilla", "La cláusula 1 usa campos que no existen: {trabajadr}", "La cláusula 2 no tiene texto"])
    assert.match(ap.validarPlantilla({ nombre: "a", clausulas: [] }).errores.join(), /al menos una cláusula/)
    assert.match(ap.validarPlantilla({ nombre: "a", clausulas: Array(26).fill({ texto: "x" }) }).errores.join(), /Máximo 25/)
})

test("ordinales y documento del anexo: antecedente, cláusulas propias y cierre", () => {
    assert.deepEqual([1, 10, 13, 20, 27].map(ap.ordinal), ["PRIMERO", "DÉCIMO", "DÉCIMO TERCERO", "VIGÉSIMO", "VIGÉSIMO SÉPTIMO"])
    const valores = ap.valoresDe({ contrato, persona, empresa, cargo: "Conductor", trabajador: {}, fechaAnexo: "2026-11-23" })
    const { titulo, clausulas, faltan } = ap.armarDesdePlantilla({ titulo: "Anexo: obligaciones de {cargo}", clausulas: [{ titulo: "Obligaciones", texto: "Son obligaciones de {tratamiento} {trabajador}:\n1. Asistir puntualmente." }, { titulo: "", texto: "Correo del empleador: {correo_empresa}." }] }, valores)
    assert.equal(titulo, "Anexo: obligaciones de Conductor")
    assert.deepEqual(faltan, [])
    const doc = ap.armarDocumentoPersonalizado({ anexo: { fecha: "2026-11-23", titulo, clausulas, estado: "pendiente" }, contrato, tipoOriginal: "plazo_fijo", persona, empresa, cargo: "Conductor" })
    assert.equal(doc.titulo, "ANEXO: OBLIGACIONES DE CONDUCTOR")
    assert.deepEqual(doc.clausulas.map((c) => [c.ordinal, c.titulo]), [["PRIMERO", ""], ["SEGUNDO", "OBLIGACIONES"], ["TERCERO", ""], ["CUARTO", ""], ["QUINTO", ""]])
    assert.match(doc.clausulas[0].texto, /celebraron con fecha 23 de noviembre de 2026 un contrato de trabajo a plazo fijo, en virtud del cual el TRABAJADOR se desempeña como CONDUCTOR/)
    assert.equal(doc.clausulas[1].texto, "Son obligaciones de don Mario Alberto Troncoso Morales:\n1. Asistir puntualmente.")
    assert.match(doc.clausulas[3].texto, /no modificado ni complementado/)
    assert.equal(doc.firmas.trabajador.rut, "13.418.693-3")
    assert.match(doc.lugarFecha, /a 23 de noviembre de 2026/)
    assert.equal(ap.armarDocumentoPersonalizado({ anexo: { fecha: "2026-11-23", titulo: "Anexo", clausulas, estado: "anulado" }, contrato, tipoOriginal: "plazo_fijo", persona, empresa, cargo: "Conductor" }).titulo, "ANEXO (ANULADO)")
})
