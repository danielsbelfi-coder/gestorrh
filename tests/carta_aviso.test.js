const test = require("node:test")
const assert = require("node:assert/strict")
const { armarCartaAviso, textoPlano } = require("../src/remuneraciones/armar_carta_aviso.js")
const { diasHabilesDesde } = require("../src/pendientes/plazos.js")

const base = (carta = {}, montos = undefined, otros = {}) => ({
    empleador: { tipo_empleador: "juridica", razon_social: "Buses del Norte SpA", nombre_fantasia: "Buses Norte", rut: "76123456", dv: "k", direccion: "Av. Grecia 100", comuna: "Antofagasta", region: 2, representante_legal_nombre: "Ana Rojas", representante_legal_rut: "12.345.678-5" },
    trabajador: { nombre: "Pedro Soto Díaz", rut: "15111222", dv: "3", direccion: "Calle 1 N° 2, Antofagasta", sexo: "masculino", forma_pago: "transferencia" },
    carta: { fecha: "2026-11-17", lugar: "Antofagasta", medio: "personal", modalidad: "presencial", causal: 18, fechaTermino: "2026-11-17", fechaIngreso: "2024-01-02", cargo: "Conductor", centro: null, hechos: "Cierre del servicio de la ruta 5 por término del contrato con el mandante.", avisoAnticipado: false, ...carta },
    cotizaciones: { mes: "2026-10", entidades: ["A.F.P. Modelo", "FONASA"] },
    montos: montos === undefined ? { base: 900000, topada: false, topeUF: 90, mesesBase: ["2026-08", "2026-09", "2026-10"], tiempo: { anios: 2, meses: 10 }, anios: 3, avisoPrevio: 900000, aniosServicio: 2700000, obraDias: 0, feriado: { habiles: 10, inhabiles: 4, corridos: 14, base: 800000, monto: 373333 }, adicionales: 0, afc: { monto: 300000, certificado: "folio 1" } } : montos,
    ...otros
})

test("161 sin aviso: sustitutiva, años, feriado, AFC y total; oferta irrevocable", () => {
    const c = armarCartaAviso(base())
    const montos = c.clausulas.find((x) => x.tabla)
    assert.deepEqual(montos.tabla.map((f) => f[1]), [900000, 2700000, 373333, -300000])
    assert.equal(montos.total.monto, 3673333)
    assert.match(montos.texto, /oferta irrevocable de pago/)
    assert.match(montos.texto, /se paga la indemnización sustitutiva del aviso previo/)
    assert.match(montos.texto, /2 años y 10 meses a la fecha de término\), .*: 3 años\./)
    assert.match(montos.texto, /determinada con las remuneraciones de agosto de 2026, septiembre de 2026 y octubre de 2026/)
    assert.deepEqual(c.clausulas.map((x) => x.ordinal), ["PRIMERO", "SEGUNDO", "TERCERO", "CUARTO", "QUINTO", "SEXTO"])
    assert.deepEqual(c.firma, ["ANA ROJAS", "R.U.T. N° 12.345.678-5", "p.p. BUSES DEL NORTE SPA", "R.U.T. N° 76.123.456-K", "EMPLEADOR"])
    assert.ok(c.recepcion)
})

test("161 con 30 días: sin sustitutiva y copia a la Inspección en la misma fecha", () => {
    const m = { ...base().montos, avisoPrevio: 0 }
    const c = armarCartaAviso(base({ fecha: "2026-10-15", avisoAnticipado: true }, m))
    const texto = textoPlano(c)
    assert.match(texto, /terminará con fecha 17 de noviembre de 2026/)
    assert.match(texto, /no corresponde la indemnización sustitutiva/)
    assert.match(texto, /Inspección del Trabajo respectiva, en esta misma fecha/)
    assert.doesNotMatch(texto, /Indemnización sustitutiva del aviso previo \(art/)
})

test("contenidos del art. 162: cotizaciones, finiquito presencial o electrónico y reserva de derechos", () => {
    const presencial = textoPlano(armarCartaAviso(base()))
    assert.match(presencial, /hasta el último día del mes anterior .*\(octubre de 2026\) se encuentran íntegramente declaradas y pagadas, en las siguientes entidades: A.F.P. Modelo y FONASA/)
    assert.match(presencial, /en forma presencial ante un ministro de fe/)
    assert.match(presencial, /reserva de derechos/)
    const electronica = textoPlano(armarCartaAviso(base({ modalidad: "electronica", medio: "certificada" })))
    assert.match(electronica, /forma electrónica .* La firma electrónica es voluntaria: usted siempre podrá optar por firmarlo y ratificarlo en forma presencial/)
    assert.match(electronica, /mediante carta certificada enviada al domicilio señalado en su contrato/)
    assert.doesNotMatch(electronica, /RECEPCIÓN DEL TRABAJADOR/)
    const sinMesAnterior = textoPlano(armarCartaAviso(base({}, undefined, { cotizaciones: { mes: null, entidades: [] } })))
    assert.match(sinMesAnterior, /no existen cotizaciones previsionales devengadas en meses anteriores/)
})

test("160 y 159 N° 4: sin tabla de indemnizaciones; causal y hechos", () => {
    const c = armarCartaAviso(base({ causal: 16, hechos: "El 10-11-2026 no realizó la revisión técnica del bus asignado." }, null))
    assert.equal(c.clausulas.some((x) => x.tabla), false)
    const texto = textoPlano(c)
    assert.match(texto, /artículo 160 N° 7 del Código del Trabajo, esto es, incumplimiento grave/)
    assert.match(texto, /CUARTO: Remuneraciones y feriado/)
    assert.match(texto, /no realizó la revisión técnica/)
    const plazo = textoPlano(armarCartaAviso(base({ causal: 6, hechos: "Vence el plazo." }, null)))
    assert.match(plazo, /artículo 159 N° 4/)
})

test("causales sin carta y empleador persona natural", () => {
    assert.throws(() => armarCartaAviso(base({ causal: 4 })), /renuncia/)
    assert.throws(() => armarCartaAviso(base({ causal: 20 })), /liquidador/)
    const natural = armarCartaAviso({ ...base(), empleador: { ...base().empleador, tipo_empleador: "natural", razon_social: "Sidney Biaggini Gómez" } })
    assert.deepEqual(natural.firma, ["SIDNEY BIAGGINI GÓMEZ", "R.U.T. N° 76.123.456-K", "EMPLEADOR"])
})

test("plazo de la carta: 3 días hábiles (lunes a sábado), 6 en caso fortuito", () => {
    assert.equal(diasHabilesDesde("2026-11-17", 3), "2026-11-20")
    assert.equal(diasHabilesDesde("2026-11-20", 3), "2026-11-24")
    assert.equal(diasHabilesDesde("2026-12-04", 3, new Set(["2026-12-08"])), "2026-12-09")
    assert.equal(diasHabilesDesde("2026-11-17", 6), "2026-11-24")
})

test("la base de la carta menciona la colación y movilización incluidas (paquete BM)", () => {
    const m = { base: 970000, topada: false, topeUF: 90, mesesBase: [], tiempo: { anios: 2, meses: 1 }, anios: 2, avisoPrevio: 970000, aniosServicio: 1940000, obraDias: 0, asignaciones: 70000, feriado: { habiles: 0, inhabiles: 0, corridos: 0, base: 900000, monto: 0 }, adicionales: 0, afc: { monto: 0 } }
    const datos = {
        empleador: { tipo_empleador: "natural", razon_social: "X", rut: "1", dv: "9" },
        trabajador: { nombre: "Y", rut: "2", dv: "7", direccion: "Z", sexo: null },
        carta: { fecha: "2026-11-17", lugar: "Antofagasta", medio: "personal", modalidad: "presencial", causal: 18, fechaTermino: "2026-11-17", fechaIngreso: "2024-10-01", cargo: "C", hechos: "Cierre del servicio de la ruta 5 por término del contrato.", avisoAnticipado: false },
        cotizaciones: { mes: "2026-10", entidades: [] },
        montos: m
    }
    assert.match(textoPlano(armarCartaAviso(datos)), /base mensual de \$970\.000, correspondiente a la última remuneración mensual del artículo 172 del Código del Trabajo, que incluye \$70\.000 de asignaciones de colación y movilización/)
})
