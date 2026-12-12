// Paquete BY: cartas de amonestación (carta tipo, campos y documento).
const test = require("node:test")
const assert = require("node:assert/strict")
const ca = require("../src/trabajadores/armar_carta_amonestacion.js")

const persona = { nombres: "Mario Alberto", apellido_paterno: "Troncoso", apellido_materno: "Morales", rut: "13418693", dv: "3", sexo_genero: "masculino", email: null }
const empresa = { razon_social: "Buses Biaggini SpA", rut: "78119369", dv: "0", direccion: "Rolando Biaggini 620", comuna: "02101", representante_legal_nombre: "Sidney Biaggini Gómez" }
const contrato = { tipo_contrato: "indefinido", fecha_inicio: "2026-01-05", sueldo_base: 600000 }

test("la carta tipo del sistema se arma con los hechos y los datos del trabajador", () => {
    const valores = ca.valoresCarta({ contrato, persona, empresa, cargo: "Conductor", trabajador: {}, fechaCarta: "2026-12-12", fechaHechos: "2026-12-10", hechos: "Llegó con 45 minutos de atraso.\\nSin aviso previo." })
    const { asunto, cuerpo, faltan } = ca.armarTexto(ca.CARTA_TIPO, valores)
    assert.equal(asunto, "Amonestación escrita")
    assert.deepEqual(faltan, [])
    assert.match(cuerpo, /Buses Biaggini SpA le comunica que ha resuelto aplicarle la sanción de amonestación escrita, conforme al Reglamento Interno .* artículo 154 N° 10 .* ocurridos el 10 de diciembre de 2026:\n\nLlegó con 45 minutos de atraso/)
    // Sin hechos ni fecha: quedan en blanco para completar.
    const sin = ca.armarTexto(ca.CARTA_TIPO, ca.valoresCarta({ contrato, persona, empresa, cargo: "", trabajador: {}, fechaCarta: "2026-12-12" }))
    assert.deepEqual(sin.faltan.sort(), ["fecha_hechos", "hechos"])
    assert.match(sin.cuerpo, /ocurridos el ________:/)
})

test("validar carta tipo: nombre, cuerpo y campos que no existen", () => {
    assert.deepEqual(ca.validarPlantillaCarta({ nombre: "Atrasos", cuerpo: "Hola {trabajador}, hechos: {hechos}", copia_inspeccion: true }).errores, [])
    const mal = ca.validarPlantillaCarta({ nombre: "", cuerpo: "Hola {trabajadorr}" })
    assert.deepEqual(mal.errores, ["Indica el nombre de la carta tipo", "Usa campos que no existen: {trabajadorr}"])
    assert.match(ca.validarPlantillaCarta({ nombre: "x", cuerpo: "  " }).errores.join(), /Escribe el cuerpo/)
})

test("documento: destinatario, párrafos, copias y recepción", () => {
    const carta = { fecha: "2026-12-12", asunto: "Amonestación escrita", cuerpo: "De nuestra consideración:\n\nPárrafo uno.\nSigue.\n\nPárrafo dos.", copia_inspeccion: true, estado: "emitida", entrega: "se_nego", fecha_entrega: "2026-12-13", testigo: "Juan Pérez, 11.111.111-1" }
    const d = ca.documentoCarta({ carta, persona, empresa, cargo: "Conductor" })
    assert.equal(d.titulo, "CARTA DE AMONESTACIÓN")
    assert.deepEqual(d.destinatario, ["Señor", "MARIO ALBERTO TRONCOSO MORALES", "RUT 13.418.693-3", "Cargo: Conductor", "Presente"])
    assert.deepEqual(d.parrafos, ["De nuestra consideración:", "Párrafo uno.\nSigue.", "Párrafo dos."])
    assert.deepEqual(d.copias, ["Inspección del Trabajo", "Carpeta personal del trabajador"])
    assert.match(d.recepcion, /se negó a firmar \(ante testigo\) el 13 de diciembre de 2026\. Testigo: Juan Pérez/)
    assert.equal(ca.documentoCarta({ carta: { ...carta, estado: "borrador", entrega: null, copia_inspeccion: false }, persona, empresa, cargo: "" }).titulo, "CARTA DE AMONESTACIÓN (BORRADOR)")
})
