const test = require("node:test")
const assert = require("node:assert/strict")
const { fueraDeSusCentros, unirOcultos } = require("../src/shared/acceso_centros.js")

test("acceso por centro: solo los de sus centros (vigentes hoy) y los postulantes", () => {
    const trabajadores = [
        { id: 1, persona_id: 10, estado: "activo" },        // OP
        { id: 2, persona_id: 20, estado: "activo" },        // TAL
        { id: 3, persona_id: 30, estado: "activo" },        // sin centro
        { id: 4, persona_id: 40, estado: "postulante" },    // postulante: se ve
        { id: 5, persona_id: 50, estado: "activo" },        // se cambió de OP a TAL
        { id: 6, persona_id: 10, estado: "desvinculado" },  // relación anterior de la persona 10, en TAL
        { id: 7, persona_id: 70, estado: "activo" }         // pasa a OP recién el próximo mes
    ]
    const historial = [
        { trabajador_id: 1, centro_costo_id: 1, vigente_desde: "2026-10-01" },
        { trabajador_id: 2, centro_costo_id: 2, vigente_desde: "2026-10-01" },
        { trabajador_id: 5, centro_costo_id: 1, vigente_desde: "2026-10-01" },
        { trabajador_id: 5, centro_costo_id: 2, vigente_desde: "2026-11-15" },
        { trabajador_id: 6, centro_costo_id: 2, vigente_desde: "2025-01-01" },
        { trabajador_id: 7, centro_costo_id: 2, vigente_desde: "2026-10-01" },
        { trabajador_id: 7, centro_costo_id: 1, vigente_desde: "2027-01-01" }
    ]
    const { trabajadores: ocultos, personas } = fueraDeSusCentros({ trabajadores, historial, permitidos: new Set([1]), hoy: "2026-12-01" })
    assert.deepEqual(ocultos.sort(), [2, 3, 5, 6, 7])
    // La persona 10 tiene una relación visible (1): no se oculta; las demás con todo oculto, sí.
    assert.deepEqual(personas.sort(), [20, 30, 50, 70])
})

test("unir los ocultos del rol privado y de los centros", () => {
    assert.equal(unirOcultos(null, null), null)
    const a = { trabajadores: [1], personas: [10], contratos: [100] }
    assert.equal(unirOcultos(a, null), a)
    assert.deepEqual(unirOcultos(a, { trabajadores: [1, 2], personas: [20], contratos: [] }), { trabajadores: [1, 2], personas: [10, 20], contratos: [100] })
})
