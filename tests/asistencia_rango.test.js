const test = require("node:test")
const assert = require("node:assert/strict")
const { diasDelRango } = require("../src/asistencia/asistencia.service.js")

test("diasDelRango incluye ambos extremos y cruza meses y años", () => {
    assert.deepEqual(diasDelRango("2027-02-27", "2027-03-02"), ["2027-02-27", "2027-02-28", "2027-03-01", "2027-03-02"])
    assert.deepEqual(diasDelRango("2026-12-31", "2027-01-01"), ["2026-12-31", "2027-01-01"])
    assert.deepEqual(diasDelRango("2027-02-10", "2027-02-10"), ["2027-02-10"])
})
