// Paquete CQ: lector de .xls y conversión del informe del GPS a turnos de conducción (datos ficticios).
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("fs")
const path = require("path")
const { leerPlanilla, ErrorDeArchivo } = require("../src/shared/xls_lector.js")
const g = require("../src/asistencia/gps_turnos.js")

const masivo = () => leerPlanilla(fs.readFileSync(path.join(__dirname, "fixtures", "gps_masivo_prueba.xls")))

test("lee las hojas y celdas de un .xls de Excel 97 (formato masivo)", () => {
    const hojas = masivo()
    assert.deepEqual(hojas.map((h) => h.nombre), ["11111111_02-2027", "22222222_02-2027"])
    assert.deepEqual(hojas[0].filas[0], ["Evento", "Fecha y hora", "Vehiculo"])
    assert.deepEqual(hojas[0].filas[2], ["Inicio Conduccion", "31/01/2027 20:00:05", "AAAA11"])
    assert.equal(hojas[0].filas[11][0], "Inicio Conducción")
    assert.deepEqual(hojas[1].filas[1], ["Sin registros"])
})

test("lee un .xls que es una tabla HTML (formato individual)", () => {
    const html = `<html><head><x:Name>Sheet0</x:Name></head><body><table>
        <tr><td>Evento</td><td>Fecha y Hora</td><td>Patente</td><td>Ubicacion</td></tr>
        <tr><td></td><td>Inicio Conducci&oacute;n</td><td>01-02-2027 21:00:10</td><td>AAAA11</td><td>Ruta 5 &amp; algo</td>
            <td>Termino Conducción</td><td>01-02-2027 23:30:00</td><td>AAAA11</td><td>Chillán</td><td>02:29:50</td></tr>
        <tr><td>Descanso entre conducciones: 00:20:00</td></tr></table></body></html>`
    const [hoja] = leerPlanilla(Buffer.from(html, "utf8"))
    assert.equal(hoja.nombre, "Sheet0")
    assert.equal(hoja.filas[1][4], "Ruta 5 & algo")
    const eventos = g.eventosDeFilas(hoja.filas)
    assert.deepEqual(eventos.map((e) => [e.clase, e.borde, e.patente]), [["conduccion", "inicio", "AAAA11"], ["conduccion", "termino", "AAAA11"]])
})

test("rechaza archivos que no son del GPS", () => {
    assert.throws(() => leerPlanilla(Buffer.from("PK\x03\x04 resto")), (e) => e instanceof ErrorDeArchivo && /xlsx/.test(e.message))
    assert.throws(() => leerPlanilla(Buffer.from("hola")), ErrorDeArchivo)
    assert.throws(() => leerPlanilla(Buffer.alloc(0)), ErrorDeArchivo)
})

test("RUT y mes: del nombre de la hoja (masivo) o del archivo (individual)", () => {
    assert.deepEqual(g.rutYMes("11111111_02-2027"), { rut: "11111111", mes: "2027-02" })
    assert.deepEqual(g.rutYMes("Sheet0", "Asistencia_9876543_2027-02-01_2027-02-28.xls"), { rut: "9876543", mes: "2027-02" })
    assert.equal(g.rutYMes("Sheet0", "informe.xls"), null)
})

test("tipos de evento: conducción y operación cuentan; jornada no", () => {
    assert.deepEqual(g.tipoDeEvento("Inicio Conducción"), { clase: "conduccion", borde: "inicio" })
    assert.deepEqual(g.tipoDeEvento("Termino Operacion"), { clase: "conduccion", borde: "termino" })
    assert.deepEqual(g.tipoDeEvento("Inicio Jornada"), { clase: "jornada", borde: "inicio" })
    assert.equal(g.tipoDeEvento("Descanso entre conducciones: 00:20:00"), null)
    assert.equal(g.tipoDeEvento("Falta termino conducción"), null)
})

test("del masivo a turnos de febrero: pausa corta unida, operación como conducción, día de inicio, avisos", () => {
    const [hoja] = masivo()
    const r = g.turnosDelGps(hoja.filas, "2027-02")
    // El que empieza el 31-01 es de enero: no se importa en febrero.
    assert.equal(r.otrosMeses, 1)
    assert.deepEqual(r.turnos.map((t) => [t.fecha, t.hora_inicio, t.hora_fin, t.pausas]), [
        // 21:00-23:30 y 23:50-03:11 con 20 min entre medio: un turno con la pausa (redondeo al minuto).
        ["2027-02-01", "21:00", "03:11", [{ inicio: "23:30", fin: "23:50", minutos: 20 }]],
        // Operación 08:00-12:00, con otra patente.
        ["2027-02-03", "08:00", "12:00", []]
    ])
    assert.equal(r.turnos[0].conducciones, 2)
    assert.deepEqual(r.turnos[1].patentes, ["BBBB22"])
    assert.deepEqual(r.avisos, ["Conducción iniciada el 05-02 a las 10:00 sin término: no se importa"])
})

test("pausa de más de 30 minutos: turnos separados; sin unir pausas, cada conducción aparte", () => {
    const filas = [
        ["Inicio Conduccion", "10/02/2027 08:00:00", "X"], ["Termino Conduccion", "10/02/2027 10:00:00", "X"],
        ["Inicio Conduccion", "10/02/2027 10:31:00", "X"], ["Termino Conduccion", "10/02/2027 12:00:00", "X"],
        ["Inicio Conduccion", "10/02/2027 12:30:00", "X"], ["Termino Conduccion", "10/02/2027 13:00:00", "X"]
    ]
    assert.deepEqual(g.turnosDelGps(filas, "2027-02").turnos.map((t) => [t.hora_inicio, t.hora_fin, t.pausas.length]), [["08:00", "10:00", 0], ["10:31", "13:00", 1]])
    assert.equal(g.turnosDelGps(filas, "2027-02", { unirPausas: false }).turnos.length, 3)
})

test("conducción de segundos: se une a la siguiente si está cerca; si queda sola, se avisa", () => {
    const cerca = [
        ["Inicio Conduccion", "10/02/2027 03:30:21", "X"], ["Termino Conduccion", "10/02/2027 03:30:47", "X"],
        ["Inicio Conduccion", "10/02/2027 03:56:09", "X"], ["Termino Conduccion", "10/02/2027 07:45:25", "X"]
    ]
    assert.deepEqual(g.turnosDelGps(cerca, "2027-02").turnos.map((t) => [t.hora_inicio, t.hora_fin, t.pausas]), [["03:30", "07:45", [{ inicio: "03:31", fin: "03:56", minutos: 25 }]]])
    const sola = [["Inicio Conduccion", "10/02/2027 03:30:05", "X"], ["Termino Conduccion", "10/02/2027 03:30:25", "X"]]
    const r = g.turnosDelGps(sola, "2027-02")
    assert.equal(r.turnos.length, 0)
    assert.match(r.avisos[0], /menos de un minuto/)
})

test("conducción de 24 horas o más y término sin inicio: no se importan", () => {
    const filas = [
        ["Termino Conduccion", "09/02/2027 05:00:00", "X"],
        ["Inicio Conduccion", "10/02/2027 08:00:00", "X"], ["Termino Conduccion", "11/02/2027 09:00:00", "X"]
    ]
    const r = g.turnosDelGps(filas, "2027-02")
    assert.equal(r.turnos.length, 0)
    assert.equal(r.avisos.length, 2)
})
