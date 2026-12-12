requiereLogin()

ESTADOS.usuario = { activo: ["Activo", "exito"], inactivo: ["Inactivo", ""] }

// Paquete CC: si la cuenta exige la verificación en dos pasos a todos (se llena con /api/cuenta/seguridad).
let cuentaExige2fa = false

function rolesActivos(usuario) {
    return (usuario.UsuarioEmpresaRols ?? []).filter((v) => v.estado === "activo")
}

const tabla = crearTabla({
    contenedor: "tablaUsuarios",
    textoBuscar: "Buscar por nombre, correo, empresa o rol…",
    vacio: "La cuenta todavía no tiene usuarios.",
    columnas: [
        { titulo: "Nombre", valor: (u) => u.nombre },
        { titulo: "Correo", valor: (u) => u.email },
        { titulo: "Estado", valor: (u) => textoEstado("usuario", u.estado), html: (u) => insignia("usuario", u.estado) },
        {
            titulo: "2FA", valor: (u) => (u.totp_activo ? "Activa" : "Sin activar"),
            html: (u) => u.totp_activo
                ? `<span class="insignia exito" title="Verificación en dos pasos activa">Activa</span>`
                : (u.es_admin_cuenta || cuentaExige2fa
                    ? `<span class="insignia advertencia" title="${u.es_admin_cuenta ? "Es obligatoria para los administradores" : "La cuenta la exige a todos"}: se le pedirá al ingresar">Pendiente</span>`
                    : `<span class="texto-suave" title="Voluntaria para este usuario">No</span>`)
        },
        {
            titulo: "Admin de cuenta", valor: (u) => (u.es_admin_principal ? "Principal" : u.es_admin_cuenta ? "Sí" : "No"),
            html: (u) => u.es_admin_principal
                ? `<span class="insignia info" title="Solo él mismo o soporte pueden cambiar su contraseña, su correo o desactivarlo">Principal</span>`
                : (u.es_admin_cuenta ? "Sí" : "No")
        },
        {
            titulo: "Roles por empresa",
            valor: (u) => rolesActivos(u).map((v) => `${v.Empresa.razon_social} ${v.Rol.codigo}`).join(" "),
            html: (u) => rolesActivos(u).length === 0
                ? `<span class="texto-suave">Sin roles</span>`
                : rolesActivos(u).map((v) => {
                    // Paquete AW: centros de costo a los que está limitado en esa empresa.
                    const centros = (u.UsuarioCentroCostos ?? []).filter((c) => c.CentroCosto?.empresa_id === v.empresa_id).map((c) => c.CentroCosto.codigo)
                    const limite = centros.length && ["RRHH", "ASISTENCIA"].includes(v.Rol.codigo) ? ` <span class="texto-suave">(centros: ${escaparHtml(centros.join(", "))})</span>` : ""
                    return `<div>${escaparHtml(v.Empresa.razon_social)}: <strong>${escaparHtml(v.Rol.codigo)}</strong>${limite}</div>`
                }).join("")
        },
        {
            titulo: "", orden: false, valor: () => "",
            html: (u) => u.es_admin_principal ? `<span class="texto-suave">Protegido (solo soporte)</span>` : [
                u.estado === "activo"
                    ? `<button type="button" class="chico secundario" data-accion="desactivar" data-id="${u.id}">Desactivar</button>`
                    : `<button type="button" class="chico" data-accion="reactivar" data-id="${u.id}">Reactivar</button>`,
                `<button type="button" class="chico secundario" data-accion="restablecer" data-id="${u.id}" title="Contraseña nueva, verificación en dos pasos desactivada y sesiones cerradas">Restablecer acceso</button>`,
                u.es_admin_cuenta
                    ? `<button type="button" class="chico secundario" data-accion="quitar-admin" data-id="${u.id}">Quitar admin</button>`
                    : `<button type="button" class="chico secundario" data-accion="dar-admin" data-id="${u.id}">Dar admin</button>`
            ].join(" ")
        }
    ],
    filtros: [
        { titulo: "Estado", valor: (u) => u.estado, opciones: opcionesDe("usuario"), inicial: "activo" },
        { titulo: "Admin", valor: (u) => String(u.es_admin_cuenta), opciones: [["true", "Admin de cuenta"], ["false", "No admin"]] }
    ]
})

async function cargarUsuarios() {
    const listas = await cargarListas(["/api/cuenta/usuarios"])
    if (!listas) {
        return
    }
    const usuarios = [...listas[0]].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
    tabla.mostrar(usuarios)

    const select = document.getElementById("rolUsuario")
    const elegido = select.value
    llenarSelect(select, usuarios.filter((u) => u.estado === "activo").map((u) => ({ id: u.id, texto: `${u.nombre} (${u.email})` })))
    if (elegido) {
        select.value = elegido
    }
}

// Paquete CC: estado de la exigencia y advertencia según corresponda.
function mostrarSeguridad(estado) {
    cuentaExige2fa = estado.exigir_2fa === true
    document.getElementById("panelSeguridad").hidden = false
    document.getElementById("exigir2fa").checked = cuentaExige2fa
    document.getElementById("estadoSeguridad").innerHTML = `${cuentaExige2fa
        ? "<strong>Exigida a todos los usuarios.</strong>"
        : "<strong>No exigida:</strong> solo los administradores de cuenta están obligados."} ${estado.con_2fa} de ${estado.usuarios_activos} usuario${estado.usuarios_activos === 1 ? "" : "s"} activo${estado.usuarios_activos === 1 ? "" : "s"} la ${estado.con_2fa === 1 ? "tiene" : "tienen"} activa.`

    const aviso = document.getElementById("advertenciaSeguridad")
    const pendientes = estado.sin_2fa.filter((u) => !u.es_admin_cuenta)
    if (!cuentaExige2fa && pendientes.length > 0) {
        aviso.textContent = `Riesgo: ${pendientes.length === 1 ? "1 usuario entra" : `${pendientes.length} usuarios entran`} solo con su contraseña (${pendientes.map((u) => u.nombre).join(", ")}). Quien vea sueldos, cuentas bancarias o licencias médicas queda expuesto si su contraseña se filtra o se adivina. Se recomienda exigirla.`
        aviso.hidden = false
    } else if (cuentaExige2fa && estado.sin_2fa.length > 0) {
        aviso.textContent = `Todavía no la activan: ${estado.sin_2fa.map((u) => u.nombre).join(", ")}. Se les pedirá activarla antes de seguir usando el sistema.`
        aviso.hidden = false
    } else {
        aviso.hidden = true
    }
}

async function cargarSeguridad() {
    const resultado = await llamarApi("/api/cuenta/seguridad")
    if (resultado.status === 200) {
        mostrarSeguridad(resultado.datos)
    }
}

document.getElementById("exigir2fa").addEventListener("change", async function () {
    const exigir = this.checked
    const pregunta = exigir
        ? "¿Exigir la verificación en dos pasos a todos los usuarios de la cuenta?\n\nQuienes no la tengan activa deberán activarla con una app autenticadora en su celular antes de seguir usando el sistema, incluso si están trabajando en este momento."
        : "¿Dejar de exigir la verificación en dos pasos?\n\nLos usuarios que no son administradores podrán entrar solo con su contraseña y desactivarla. Quien vea sueldos, cuentas bancarias o licencias médicas quedará menos protegido."
    if (!confirm(pregunta)) {
        this.checked = !exigir
        return
    }
    limpiarMensajes()
    const resultado = await llamarApi("/api/cuenta/seguridad", { method: "PATCH", body: JSON.stringify({ exigir_2fa: exigir }) })
    if (resultado.status !== 200) {
        this.checked = !exigir
        mensaje("error", resultado.datos?.error ?? "No se pudo guardar")
        return
    }
    mostrarSeguridad(resultado.datos)
    mensaje("info", exigir ? "Listo: la verificación en dos pasos es obligatoria para todos." : "Listo: ya no es obligatoria para los usuarios que no son administradores.")
    cargarUsuarios()
})

async function cargarEmpresas() {
    const listas = await cargarListas(["/api/cuenta/empresas"])
    if (!listas) {
        return
    }
    llenarSelect(document.getElementById("rolEmpresa"), listas[0].map((e) => ({
        id: e.id,
        texto: `${e.razon_social} (${formatearRut(e.rut, e.dv)})${e.estado === "inactiva" ? " — inactiva" : ""}`
    })))
}

function mostrarPasswordInicial(datos) {
    mostrarCredencial({
        titulo: `Contraseña inicial de ${datos.usuario.nombre}`,
        email: datos.usuario.email,
        password: datos.passwordInicial,
        destinatario: `a ${datos.usuario.nombre}`,
        nota: datos.nota
    })
}

document.getElementById("formCrearUsuario").addEventListener("submit", async function (evento) {
    evento.preventDefault()
    const creado = await crearRegistro("/api/cuenta/usuarios", {
        nombre: document.getElementById("nombre").value.trim(),
        email: document.getElementById("email").value.trim()
    }, "")
    if (creado) {
        mostrarPasswordInicial(creado)
        cerrarPanelCrear(this)
        cargarUsuarios()
    }
})

document.getElementById("tablaUsuarios").addEventListener("click", async function (evento) {
    const boton = evento.target.closest("[data-accion]")
    if (!boton) {
        return
    }
    const { accion, id } = boton.dataset

    if (accion === "desactivar" && !confirm("¿Desactivar este usuario? Perderá el acceso de inmediato.")) {
        return
    }
    if (accion === "restablecer" && !confirm("¿Restablecer el acceso de este usuario?\n\nSe le asignará una contraseña nueva, se desactivará su verificación en dos pasos y se cerrarán sus sesiones. Úsalo si olvidó la contraseña o perdió el celular.")) {
        return
    }

    limpiarMensajes()
    const rutas = {
        desactivar: [`/api/cuenta/usuarios/${id}/desactivar`],
        reactivar: [`/api/cuenta/usuarios/${id}/reactivar`],
        restablecer: [`/api/cuenta/usuarios/${id}/restablecer-acceso`],
        "dar-admin": [`/api/cuenta/usuarios/${id}/admin-cuenta`, { es_admin_cuenta: true }],
        "quitar-admin": [`/api/cuenta/usuarios/${id}/admin-cuenta`, { es_admin_cuenta: false }]
    }
    const [ruta, cuerpo] = rutas[accion]
    const resultado = await llamarApi(ruta, { method: "PATCH", ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}) })

    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo completar la acción")
        return
    }
    if (accion === "restablecer") {
        mostrarPasswordInicial({ ...resultado.datos, nota: "Su verificación en dos pasos quedó desactivada y se cerraron sus sesiones: si su perfil la requiere, deberá inscribir de nuevo la app del celular." })
    } else {
        mensaje("info", "Listo.")
    }
    cargarUsuarios()
})

document.getElementById("formRol").addEventListener("submit", async function (evento) {
    evento.preventDefault()
    limpiarMensajes()
    const usuarioId = document.getElementById("rolUsuario").value
    const empresaId = document.getElementById("rolEmpresa").value

    const resultado = await llamarApi(`/api/cuenta/usuarios/${usuarioId}/empresas/${empresaId}/rol`, {
        method: "PUT",
        body: JSON.stringify({ rol: document.getElementById("rolCodigo").value })
    })
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo asignar el rol")
        return
    }
    mensaje("info", "Rol asignado.")
    cargarUsuarios()
    cargarCentrosUsuario()
})

// ---------- Paquete AW: centros de costo del usuario en la empresa elegida ----------

async function cargarCentrosUsuario() {
    const bloque = document.getElementById("bloqueCentros")
    const usuarioId = document.getElementById("rolUsuario").value
    const empresaId = document.getElementById("rolEmpresa").value
    if (!usuarioId || !empresaId) {
        bloque.hidden = true
        return
    }
    const resultado = await llamarApi(`/api/cuenta/usuarios/${usuarioId}/empresas/${empresaId}/centros-costo`)
    if (resultado.status !== 200 || !resultado.datos.limitable || resultado.datos.centros.length === 0) {
        bloque.hidden = true
        return
    }
    const asignados = new Set(resultado.datos.asignados)
    document.getElementById("listaCentrosUsuario").innerHTML = resultado.datos.centros.map((c) =>
        `<label class="casilla"><input type="checkbox" value="${c.id}"${asignados.has(c.id) ? " checked" : ""}> ${escaparHtml(`${c.codigo} · ${c.nombre}`)}${c.activo ? "" : " (inactivo)"}</label>`).join("")
    bloque.hidden = false
}

document.getElementById("rolUsuario").addEventListener("change", cargarCentrosUsuario)
document.getElementById("rolEmpresa").addEventListener("change", cargarCentrosUsuario)

document.getElementById("guardarCentros").addEventListener("click", async () => {
    limpiarMensajes()
    const usuarioId = document.getElementById("rolUsuario").value
    const empresaId = document.getElementById("rolEmpresa").value
    const centros = [...document.querySelectorAll("#listaCentrosUsuario input:checked")].map((c) => Number(c.value))
    const resultado = await llamarApi(`/api/cuenta/usuarios/${usuarioId}/empresas/${empresaId}/centros-costo`, { method: "PUT", body: JSON.stringify({ centros }) })
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudieron guardar los centros de costo")
        return
    }
    mensaje("info", centros.length ? `Centros de costo guardados: el usuario verá solo esos ${centros.length} centro(s).` : "Sin centros de costo: el usuario ve a todos los trabajadores.")
    cargarUsuarios()
})

document.getElementById("botonQuitarRol").addEventListener("click", async function () {
    limpiarMensajes()
    const usuarioId = document.getElementById("rolUsuario").value
    const empresaId = document.getElementById("rolEmpresa").value

    const resultado = await llamarApi(`/api/cuenta/usuarios/${usuarioId}/empresas/${empresaId}/quitar`, { method: "PATCH" })
    if (resultado.status !== 200) {
        mensaje("error", resultado.datos?.error ?? "No se pudo quitar el rol")
        return
    }
    mensaje("info", "Rol quitado.")
    cargarUsuarios()
    cargarCentrosUsuario()
})

// Primero la exigencia de la cuenta: la columna 2FA de la tabla depende de ella.
cargarSeguridad().finally(cargarUsuarios)
cargarEmpresas()
