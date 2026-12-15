// Paquete BK: nómina de trabajadores (datos de la ficha, sin días trabajados ni montos del mes). Función pura: arma las
// columnas y las filas de la hoja de cálculo a partir de los datos ya leídos.

const { nombreBanco } = require("../shared/bancos.js")
const TIPOS_CONTRATO = { indefinido: "Indefinido", plazo_fijo: "Plazo fijo", obra_faena: "Obra o faena" }
const TIPOS_JORNADA = { completa: "Completa", parcial: "Parcial", excluido_limitacion: "Excluida de limitación (art. 22)" }
const SISTEMAS = { mensual: "Mensual", diario: "Diario", semanal: "Semanal", hora: "Por hora" }
const PERIODICIDAD = { mensual: "Mensual", quincenal: "Quincenal", semanal: "Semanal" }
const FORMAS_PAGO = { transferencia: "Transferencia", cheque: "Cheque", efectivo: "Efectivo", vale_vista: "Vale vista" }
const TIPOS_PACTADO = { liquido: "Líquido", imponible: "Imponible" }

const fecha = (f) => (f ? String(f).slice(0, 10).split("-").reverse().join("-") : "")
const siNo = (v) => (v ? "Sí" : "No")
const ESTADOS_FIRMA = { pendiente: "Pendiente", firmado: "Firmado", rechazado: "Rechazado" }
const pesosTexto = (n) => `$${Math.round(Number(n)).toLocaleString("es-CL")}`
const mesTexto = (m) => (m ? `${String(m).slice(5, 7)}-${String(m).slice(0, 4)}` : "")

// Variables permanentes vigentes en texto: «Colación $40.000; Préstamo $300.000 en 3 cuotas (02-2027 a 04-2027)».
function textoPermanentes(lista) {
    return lista.map((v) => v.tipo === "cuotas"
        ? `${v.concepto} ${pesosTexto(v.monto)} en ${v.cuotas} cuotas (${mesTexto(v.desde_mes)} a ${mesTexto(v.hasta_mes)})`
        : `${v.concepto} ${pesosTexto(v.monto)}${v.proporcional ? " (proporcional)" : ""}${v.hasta_mes ? ` hasta ${mesTexto(v.hasta_mes)}` : ""}`).join("; ")
}

function edad(nacimiento, corte) {
    if (!nacimiento) return ""
    const [a, m, d] = String(nacimiento).slice(0, 10).split("-").map(Number)
    const [ca, cm, cd] = corte.split("-").map(Number)
    return ca - a - (cm < m || (cm === m && cd < d) ? 1 : 0)
}

// [título, ancho, función(fila) → valor]. fila: { persona, trabajador, contrato, cargo, jornada, sucursal, comuna,
// centro, prevision, pactado, causal, corte }
const COLUMNAS = [
    ["RUT", 13, (f) => `${f.persona.rut}-${String(f.persona.dv).toUpperCase()}`],
    ["Apellido paterno", 18, (f) => f.persona.apellido_paterno ?? ""],
    ["Apellido materno", 18, (f) => f.persona.apellido_materno ?? ""],
    ["Nombres", 22, (f) => f.persona.nombres ?? ""],
    ["Nacionalidad", 12, (f) => (f.persona.nacionalidad === "extranjera" ? "Extranjera" : "Chilena")],
    ["Fecha de nacimiento", 12, (f) => fecha(f.persona.fecha_nacimiento)],
    ["Edad", 6, (f) => edad(f.persona.fecha_nacimiento, f.corte)],
    ["Sexo", 10, (f) => (f.persona.sexo_genero === "femenino" ? "Femenino" : f.persona.sexo_genero === "masculino" ? "Masculino" : "")],
    ["Estado civil", 12, (f) => (f.persona.estado_civil ? f.persona.estado_civil.charAt(0).toUpperCase() + f.persona.estado_civil.slice(1) : "")],
    ["Dirección", 34, (f) => f.persona.direccion ?? ""],
    ["Teléfono", 14, (f) => f.persona.telefono ?? ""],
    ["Correo", 26, (f) => f.persona.email ?? ""],
    ["Estado", 11, (f) => (f.trabajador.fecha_termino && f.trabajador.fecha_termino < f.corte ? "Terminado" : "Vigente")],
    ["Fecha de ingreso", 12, (f) => fecha(f.trabajador.fecha_ingreso)],
    ["Fecha de término", 12, (f) => fecha(f.trabajador.fecha_termino)],
    ["Causal de término", 30, (f) => f.causal ?? ""],
    ["Vacaciones progresivas: años previos", 10, (f) => f.persona.anios_previos_progresivo ?? ""],
    ["Fecha del contrato", 12, (f) => fecha(f.contrato?.fecha_inicio)],
    ["Tipo de contrato", 13, (f) => TIPOS_CONTRATO[f.contrato?.tipo_contrato] ?? ""],
    ["Vence el plazo fijo", 12, (f) => (f.contrato?.tipo_contrato === "plazo_fijo" ? fecha(f.contrato.fecha_termino) : "")],
    ["Motivo del plazo fijo", 24, (f) => (f.contrato?.tipo_contrato === "plazo_fijo" ? f.contrato.causal_plazo_fijo ?? "" : "")],
    ["Obra o faena", 26, (f) => (f.contrato?.tipo_contrato === "obra_faena" ? f.contrato.obra_faena_descripcion ?? "" : "")],
    ["Cargo", 24, (f) => f.cargo ?? ""],
    ["Funciones", 40, (f) => f.contrato?.funciones ?? ""],
    ["Centro de costo", 24, (f) => f.centro ?? ""],
    ["Sucursal", 18, (f) => f.sucursal ?? ""],
    ["Lugar de prestación de servicios", 30, (f) => f.contrato?.lugar_prestacion_servicios ?? ""],
    ["Comuna de prestación", 16, (f) => f.comuna ?? ""],
    ["Tipo de jornada", 16, (f) => TIPOS_JORNADA[f.contrato?.tipo_jornada] ?? ""],
    ["Jornada", 22, (f) => f.jornada ?? ""],
    ["Horas semanales", 8, (f) => (f.contrato?.horas_semanales == null ? "" : Number(f.contrato.horas_semanales))],
    ["Días de trabajo por semana", 8, (f) => (f.contrato?.dias_trabajados == null ? "" : Number(f.contrato.dias_trabajados))],
    ["Solo fin de semana", 8, (f) => (f.contrato ? siNo(f.contrato.solo_fin_semana) : "")],
    ["Recargo domingo (%)", 8, (f) => (f.contrato?.recargo_domingo == null ? "" : Number(f.contrato.recargo_domingo))],
    ["Pacto de compensación de horas extra", 12, (f) => fecha(f.contrato?.pacto_compensacion_he)],
    ["Sistema de remuneración", 12, (f) => SISTEMAS[f.contrato?.sistema_remuneracion] ?? ""],
    ["Sueldo base", 12, (f) => (f.contrato?.sueldo_base == null ? "" : Number(f.contrato.sueldo_base))],
    ["Periodicidad de pago", 12, (f) => PERIODICIDAD[f.contrato?.periodicidad_pago] ?? ""],
    ["Sueldo pactado", 12, (f) => (f.pactado ? TIPOS_PACTADO[f.pactado.tipo] ?? "" : "")],
    ["Monto pactado", 12, (f) => (f.pactado ? Number(f.pactado.monto) : "")],
    ["Pactado se completa con", 18, (f) => f.pactado?.concepto ?? ""],
    ["Haberes permanentes", 40, (f) => textoPermanentes((f.permanentes ?? []).filter((v) => v.tipo_concepto === "haber"))],
    ["Total haberes permanentes", 12, (f) => (f.permanentes ?? []).filter((v) => v.tipo_concepto === "haber" && v.tipo === "permanente").reduce((s, v) => s + Number(v.monto), 0)],
    ["Descuentos permanentes y préstamos", 40, (f) => textoPermanentes((f.permanentes ?? []).filter((v) => v.tipo_concepto !== "haber"))],
    ["Previsión", 22, (f) => (f.prevision?.regimen === "IPS" ? `IPS${f.prevision.exCaja?.nombre ? ` (${f.prevision.exCaja.nombre})` : ""}` : f.prevision?.afp?.nombre ? (/^afp\b/i.test(f.prevision.afp.nombre) ? f.prevision.afp.nombre : `AFP ${f.prevision.afp.nombre}`) : "")],
    ["Salud", 18, (f) => (f.prevision?.sistema_salud === "Isapre" ? `Isapre ${f.prevision.isapre?.nombre ?? ""}`.trim() : f.prevision?.sistema_salud ?? "")],
    ["Plan Isapre (UF)", 10, (f) => (f.prevision?.sistema_salud === "Isapre" && f.prevision.plan_isapre_uf != null ? Number(f.prevision.plan_isapre_uf) : "")],
    ["Código del plan Isapre", 14, (f) => (f.prevision?.sistema_salud === "Isapre" ? f.persona.plan_isapre_codigo ?? "" : "")],
    ["Forma de pago", 13, (f) => FORMAS_PAGO[f.persona.forma_pago] ?? ""],
    ["Banco", 18, (f) => nombreBanco(f.persona)],
    ["Tipo de cuenta", 15, (f) => (f.persona.tipo_cuenta ? f.persona.tipo_cuenta.charAt(0).toUpperCase() + f.persona.tipo_cuenta.slice(1) : "")],
    ["Número de cuenta", 16, (f) => f.persona.numero_cuenta ?? ""],
    ["Contrato firmado", 10, (f) => ESTADOS_FIRMA[f.contrato?.estado_firma] ?? ""],
    ["Fecha de firma", 12, (f) => fecha(f.contrato?.fecha_firma)],
    ["Rol privado", 8, (f) => (f.contrato ? siNo(f.contrato.rol_privado) : "")]
]

function hojaNomina(filas) {
    return {
        filas: [COLUMNAS.map(([titulo]) => titulo), ...filas.map((f) => COLUMNAS.map(([, , valor]) => valor(f)))],
        anchos: COLUMNAS.map(([, ancho]) => ancho)
    }
}

module.exports = { COLUMNAS, hojaNomina, edad, textoPermanentes, TIPOS_CONTRATO }
