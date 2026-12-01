const test = require("node:test")
const assert = require("node:assert/strict")
process.env.DB_DIALECT = process.env.DB_DIALECT || "postgres"
const { rigeEnElContrato } = require("../src/contratos/contrato_anexo.service.js")
const { valorLugar } = require("../src/contratos/anexo_sucursal.js")

test("el anexo rige en el contrato: números como números, textos y lugar", () => {
    assert.ok(rigeEnElContrato({ campo_modificado: "sueldo_base", valor_nuevo: "600000" }, { sueldo_base: "600000.00" }))
    assert.ok(!rigeEnElContrato({ campo_modificado: "sueldo_base", valor_nuevo: "600000" }, { sueldo_base: "650000.00" }))
    assert.ok(rigeEnElContrato({ campo_modificado: "horas_semanales", valor_nuevo: "42" }, { horas_semanales: 42 }))
    assert.ok(rigeEnElContrato({ campo_modificado: "fecha_termino", valor_nuevo: "2027-03-31" }, { fecha_termino: "2027-03-31" }))
    assert.ok(rigeEnElContrato({ campo_modificado: "tipo_contrato", valor_nuevo: "indefinido" }, { tipo_contrato: "indefinido" }))
    assert.ok(!rigeEnElContrato({ campo_modificado: "funciones", valor_nuevo: "Chofer" }, { funciones: "Auxiliar" }))
    const lugar = { sucursal_id: 3, lugar_prestacion_servicios: "Taller, Prat 123", comuna_prestacion: "16101" }
    assert.ok(rigeEnElContrato({ campo_modificado: "sucursal", valor_nuevo: valorLugar(lugar) }, { ...lugar, sucursal_id: "3" }))
    assert.ok(!rigeEnElContrato({ campo_modificado: "sucursal", valor_nuevo: valorLugar(lugar) }, { ...lugar, sucursal_id: 4 }))
})
