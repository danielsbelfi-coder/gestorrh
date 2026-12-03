// Paquete BK: nómina de trabajadores (datos de la ficha) en pantalla y Excel. Ver nomina_trabajadores.js.
const { Op } = require("sequelize")
const {
    Trabajador, Persona, Afp, Isapre, ContratoTrabajo, ContratoAnexo, Cargo, Jornada, Sucursal, CentroCosto,
    CentroCostoTrabajador, SueldoPactado, VariableRecurrente, ConceptoRemuneracion
} = require("../shared/associations.js")
const { NotFoundError, ValidationError } = require("../shared/errors.js")
const { exigirRol, PERMISOS } = require("../shared/permisos.js")
const { esFechaValida } = require("../shared/fechas.js")
const { crearXlsx } = require("../shared/xlsx_minimo.js")
const { COMUNAS } = require("../shared/comunas_lre.js")
const { CAUSALES } = require("../shared/causales_termino.js")
const { centroEnFecha } = require("../empresas/centros_costo.js")
const { contratoDelMes } = require("../remuneraciones/contrato_del_mes.js")
const { pactadoDelMes } = require("../remuneraciones/sueldo_pactado.js")
const { previsionEnMes } = require("../trabajadores/prevision_persona.service.js")
const { hojaNomina } = require("./nomina_trabajadores.js")

const ESTADOS = ["vigentes", "terminados", "todos"]
const hoyChile = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())
const normalizar = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
const nombreDe = (p) => [p.nombres, p.apellido_paterno, p.apellido_materno].filter(Boolean).join(" ")

async function nominaTrabajadores({ empresa_id, estado = "vigentes", fecha, centro, buscar }, empresasPermitidas, usuarioId) {
    const empresaId = Number(empresa_id)
    if (!Number.isInteger(empresaId) || !empresasPermitidas.includes(empresaId)) {
        throw new NotFoundError("Empresa no encontrada")
    }
    await exigirRol(usuarioId, empresaId, PERMISOS.CALCULAR_LIQUIDACION)
    if (!ESTADOS.includes(estado)) throw new ValidationError("El estado debe ser vigentes, terminados o todos")
    const corte = fecha || hoyChile()
    if (!esFechaValida(corte)) throw new ValidationError("La fecha de corte no es válida")

    let trabajadores = await Trabajador.findAll({
        where: { empresa_id: empresaId, estado: { [Op.ne]: "postulante" }, fecha_ingreso: { [Op.lte]: corte } },
        include: [{ model: Persona, include: [Afp, Isapre] }]
    })
    const terminado = (t) => t.fecha_termino !== null && t.fecha_termino < corte
    trabajadores = trabajadores.filter((t) => estado === "todos" || (estado === "terminados") === terminado(t))
    const texto = normalizar(buscar).trim()
    const textoRut = texto.replace(/[^0-9k]/g, "")
    if (texto) {
        trabajadores = trabajadores.filter((t) => normalizar(nombreDe(t.Persona)).includes(texto) || (textoRut.length >= 3 && `${t.Persona.rut}${t.Persona.dv}`.toLowerCase().includes(textoRut)))
    }
    const ids = trabajadores.map((t) => t.id)
    if (ids.length === 0) return { corte, filas: [] }

    const contratos = await ContratoTrabajo.findAll({ where: { trabajador_id: ids, estado: { [Op.ne]: "anulado" } }, order: [["fecha_inicio", "DESC"], ["id", "DESC"]] })
    const contratoDe = new Map()
    for (const c of contratos) if (!contratoDe.has(c.trabajador_id)) contratoDe.set(c.trabajador_id, c)
    const [anexos, historialCentros, pactados, centros] = await Promise.all([
        ContratoAnexo.findAll({ where: { contrato_id: [...contratoDe.values()].map((c) => c.id) } }),
        CentroCostoTrabajador.findAll({ where: { trabajador_id: ids }, attributes: ["trabajador_id", "centro_costo_id", "vigente_desde"] }),
        SueldoPactado.findAll({ where: { trabajador_id: ids }, include: [{ model: ConceptoRemuneracion, attributes: ["nombre"] }] }),
        CentroCosto.findAll({ where: { empresa_id: empresaId }, attributes: ["id", "codigo", "nombre"] })
    ])
    const centroPorId = new Map(centros.map((c) => [c.id, c.codigo ? `${c.codigo} · ${c.nombre}` : c.nombre]))
    const recurrentes = await VariableRecurrente.findAll({ where: { trabajador_id: ids }, include: [{ model: ConceptoRemuneracion, attributes: ["nombre", "tipo"] }], order: [["desde_mes", "ASC"]] })
    // Vigente en el mes de referencia; un préstamo en cuotas va desde su primer mes hasta el de la última cuota.
    const sumarMeses = (mesIso, n) => { const [a, m] = mesIso.split("-").map(Number); const t = a * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, "0")}-01` }
    const permanentesDe = (trabajadorId, mesRef) => recurrentes.filter((v) => v.trabajador_id === trabajadorId).map((v) => {
        const desde = String(v.desde_mes).slice(0, 10)
        const hasta = v.tipo === "cuotas" ? sumarMeses(desde, (v.cuotas ?? 1) - 1) : v.hasta_mes ? String(v.hasta_mes).slice(0, 10) : null
        return { concepto: v.ConceptoRemuneracion?.nombre ?? "", tipo_concepto: v.ConceptoRemuneracion?.tipo, tipo: v.tipo, monto: v.monto, cuotas: v.cuotas, proporcional: v.proporcional, desde_mes: desde, hasta_mes: hasta }
    }).filter((v) => v.desde_mes <= mesRef && (v.hasta_mes === null || v.hasta_mes >= mesRef))

    // Condiciones del contrato (con anexos firmados) al corte, o al término si terminó antes.
    const filas = []
    for (const t of trabajadores) {
        const referencia = terminado(t) ? t.fecha_termino : corte
        const anio = Number(referencia.slice(0, 4))
        const mes = Number(referencia.slice(5, 7))
        const base = contratoDe.get(t.id)
        const contrato = base ? contratoDelMes({ contrato: base.toJSON(), anexos: anexos.filter((a) => a.contrato_id === base.id).map((a) => a.toJSON()), anio, mes }).contrato : null
        const centroId = centroEnFecha(historialCentros.filter((h) => h.trabajador_id === t.id), referencia)
        filas.push({
            corte, persona: t.Persona.toJSON(), trabajador: t.toJSON(), contrato,
            causal: t.causal_termino ? CAUSALES[t.causal_termino] ?? "" : "",
            centro: centroId === null ? "" : centroPorId.get(centroId) ?? "",
            comuna: contrato?.comuna_prestacion ? COMUNAS[contrato.comuna_prestacion]?.nombre ?? "" : "",
            prevision: await previsionEnMes(t.Persona, anio, mes),
            pactado: (() => { const p = pactadoDelMes(pactados.filter((x) => x.trabajador_id === t.id), anio, mes, t.fecha_termino); return p && p.tipo !== "sin_pactado" ? { tipo: p.tipo, monto: p.monto, concepto: p.ConceptoRemuneracion?.nombre ?? "" } : null })(),
            permanentes: permanentesDe(t.id, `${referencia.slice(0, 7)}-01`),
            cargoId: contrato?.cargo_id ?? null, jornadaId: contrato?.jornada_id ?? null, sucursalId: contrato?.sucursal_id ?? null
        })
    }
    const nombres = async (Modelo, campo) => new Map((await Modelo.findAll({ where: { id: [...new Set(filas.map((f) => f[campo]).filter(Boolean))] }, attributes: ["id", "nombre"] })).map((x) => [x.id, x.nombre]))
    const [cargos, jornadas, sucursales] = await Promise.all([nombres(Cargo, "cargoId"), nombres(Jornada, "jornadaId"), nombres(Sucursal, "sucursalId")])
    for (const f of filas) {
        f.cargo = cargos.get(Number(f.cargoId)) ?? ""
        f.jornada = jornadas.get(Number(f.jornadaId)) ?? ""
        f.sucursal = sucursales.get(Number(f.sucursalId)) ?? ""
    }
    const filtradas = centro ? filas.filter((f) => {
        const id = centroEnFecha(historialCentros.filter((h) => h.trabajador_id === f.trabajador.id), terminado(f.trabajador) ? f.trabajador.fecha_termino : corte)
        return centro === "sin" ? id === null : String(id) === String(centro)
    }) : filas
    filtradas.sort((a, b) => `${a.persona.apellido_paterno} ${a.persona.apellido_materno} ${a.persona.nombres}`.localeCompare(`${b.persona.apellido_paterno} ${b.persona.apellido_materno} ${b.persona.nombres}`))
    return { corte, filas: filtradas }
}

// En pantalla, las mismas columnas del Excel (todos los datos del trabajador y del contrato).
async function nominaEnPantalla(consulta, empresasPermitidas, usuarioId) {
    const { corte, filas } = await nominaTrabajadores(consulta, empresasPermitidas, usuarioId)
    const hoja = hojaNomina(filas)
    return { corte, columnas: hoja.filas[0], filas: hoja.filas.slice(1), trabajador_ids: filas.map((f) => f.trabajador.id) }
}

async function excelNomina(consulta, empresasPermitidas, usuarioId) {
    const { corte, filas } = await nominaTrabajadores(consulta, empresasPermitidas, usuarioId)
    const hoja = hojaNomina(filas)
    return { archivo: await crearXlsx([{ nombre: "Trabajadores", ...hoja }]), nombre: `nomina-trabajadores-${consulta.estado ?? "vigentes"}-${corte}.xlsx` }
}

module.exports = { nominaTrabajadores, nominaEnPantalla, excelNomina }
