// Paquete CC: la cuenta puede exigir la verificación en dos pasos a todos sus usuarios.
const test = require("node:test")
const assert = require("node:assert/strict")
const { requiere2fa, debeActivar2fa, estadoDeAcceso } = require("../src/auth/reglas_sesion.js")
const { describirAccion } = require("../src/informes/auditoria.js")

test("sin exigencia de la cuenta, un usuario RRHH no está obligado", () => {
    assert.equal(requiere2fa({ es_admin_cuenta: false, cuenta_exige_2fa: false }), false)
    assert.equal(estadoDeAcceso({ estado: "activa" }, { es_admin_cuenta: false, totp_activo: false }), "normal")
})

test("con la cuenta exigiéndola, todo usuario sin 2FA debe activarla", () => {
    const usuario = { es_admin_cuenta: false, cuenta_exige_2fa: true, totp_activo: false }
    assert.equal(requiere2fa(usuario), true)
    assert.equal(debeActivar2fa(usuario), true)
    assert.equal(estadoDeAcceso({ estado: "activa" }, usuario), "activar_2fa")
    assert.equal(estadoDeAcceso({ estado: "activa" }, { ...usuario, totp_activo: true }), "normal")
})

test("administradores y plataforma siguen obligados, con o sin exigencia", () => {
    assert.equal(requiere2fa({ es_admin_cuenta: true }), true)
    assert.equal(requiere2fa({ rol_plataforma: "soporte" }), true)
})

test("el cambio de la exigencia queda en la auditoría", () => {
    assert.equal(describirAccion("PATCH", "/api/cuenta/seguridad").accion, "Cambiar: exigencia de la verificación en dos pasos")
    assert.equal(describirAccion("GET", "/api/cuenta/seguridad"), null)
})
