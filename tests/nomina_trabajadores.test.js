const test = require("node:test")
const assert = require("node:assert/strict")
const { hojaNomina, edad } = require("../src/informes/nomina_trabajadores.js")

test("edad a la fecha de corte", () => {
    assert.equal(edad("1984-01-25", "2027-01-24"), 42)
    assert.equal(edad("1984-01-25", "2027-01-25"), 43)
    assert.equal(edad(null, "2027-01-25"), "")
})

test("hoja de la nómina: encabezado y valores de la ficha", () => {
    const fila = {
        corte: "2027-02-15",
        persona: { rut: "15111222", dv: "k", apellido_paterno: "Soto", apellido_materno: "Díaz", nombres: "Pedro", nacionalidad: "chilena", fecha_nacimiento: "1990-05-10", sexo_genero: "masculino", estado_civil: "casado", direccion: "Calle 1", forma_pago: "transferencia", tipo_cuenta: "cuenta vista", numero_cuenta: "123" },
        trabajador: { fecha_ingreso: "2024-01-02", fecha_termino: "2027-01-31" },
        contrato: { solo_fin_semana: false, tipo_contrato: "plazo_fijo", fecha_termino: "2027-01-31", tipo_jornada: "completa", horas_semanales: "42.00", sistema_remuneracion: "mensual", sueldo_base: "900000", periodicidad_pago: "mensual" },
        causal: "Art. 159 N° 4: Vencimiento del plazo", cargo: "Conductor", centro: "RM · Ruta", sucursal: "", comuna: "Chillán", jornada: "5x2",
        prevision: { regimen: "AFP", afp: { nombre: "AFP Modelo" }, sistema_salud: "Isapre", isapre: { nombre: "Colmena" }, plan_isapre_uf: "3.5" },
        pactado: { tipo: "liquido", monto: "1000000", concepto: "Bono pactado" },
        permanentes: [
            { concepto: "Colación", tipo_concepto: "haber", tipo: "permanente", monto: 40000, proporcional: true, desde_mes: "2027-01-01", hasta_mes: null },
            { concepto: "Préstamo", tipo_concepto: "descuento", tipo: "cuotas", monto: 300000, cuotas: 3, desde_mes: "2027-01-01", hasta_mes: "2027-03-01" }
        ]
    }
    const { filas, anchos } = hojaNomina([fila])
    assert.equal(filas[0].length, anchos.length)
    const v = Object.fromEntries(filas[0].map((t, i) => [t, filas[1][i]]))
    assert.equal(v.RUT, "15111222-K")
    assert.equal(v.Edad, 36)
    assert.equal(v.Estado, "Terminado")
    assert.equal(v["Estado civil"], "Casado")
    assert.equal(v["Tipo de contrato"], "Plazo fijo")
    assert.equal(v["Vence el plazo fijo"], "31-01-2027")
    assert.equal(v["Horas semanales"], 42)
    assert.equal(v["Sueldo base"], 900000)
    assert.equal(v["Sueldo pactado"], "Líquido")
    assert.equal(v["Monto pactado"], 1000000)
    assert.equal(v.Previsión, "AFP Modelo")
    assert.equal(v.Salud, "Isapre Colmena")
    assert.equal(v["Plan Isapre (UF)"], 3.5)
    assert.equal(v["Tipo de cuenta"], "Cuenta vista")
    assert.equal(v["Centro de costo"], "RM · Ruta")
    assert.equal(v["Pactado se completa con"], "Bono pactado")
    assert.equal(v["Haberes permanentes"], "Colación $40.000 (proporcional)")
    assert.equal(v["Total haberes permanentes"], 40000)
    assert.equal(v["Descuentos permanentes y préstamos"], "Préstamo $300.000 en 3 cuotas (01-2027 a 03-2027)")
    assert.equal(v["Solo fin de semana"], "No")
})
