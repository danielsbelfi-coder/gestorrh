// Paquete BF: carta de aviso de término del contrato (art. 162 del Código del Trabajo). Función pura: recibe los datos
// ya leídos y devuelve el contenido de la carta (bloques de texto y tabla de montos), que después se dibuja en PDF
// (dibujar_carta_aviso.js) o en Word (docx_carta_aviso.js). El contenido se guarda tal cual en la carta registrada,
// para que se pueda volver a descargar idéntica.
//
// Contenido mínimo que exige el art. 162: causal y hechos en que se funda; estado de pago de las cotizaciones
// previsionales hasta el último día del mes anterior al despido (con los comprobantes); si el finiquito se firmará y
// pagará en forma presencial o electrónica (la electrónica es voluntaria) y el derecho a formular reserva de derechos.
// Art. 161: aviso con 30 días de anticipación o indemnización sustitutiva, indicando el monto total a pagar; la carta
// es oferta irrevocable de pago (art. 169 letra a).

const { formatearRut } = require("../shared/rut.js")
const { fechaEnTexto } = require("../shared/fechas.js")

// Causales que se comunican con carta de aviso del empleador (art. 162). Sin carta: 159 N° 1, 2 y 3 (mutuo acuerdo,
// renuncia, muerte). 163 bis (liquidación concursal): la comunica el liquidador, no se hace aquí.
const CAUSALES_CARTA = {
    6: { articulo: "artículo 159 N° 4", nombre: "vencimiento del plazo convenido en el contrato" },
    7: { articulo: "artículo 159 N° 5", nombre: "conclusión del trabajo o servicio que dio origen al contrato" },
    8: { articulo: "artículo 159 N° 6", nombre: "caso fortuito o fuerza mayor" },
    11: { articulo: "artículo 160 N° 2", nombre: "negociaciones que ejecute el trabajador dentro del giro del negocio y que hubieren sido prohibidas por escrito en el respectivo contrato por el empleador" },
    12: { articulo: "artículo 160 N° 3", nombre: "no concurrencia del trabajador a sus labores sin causa justificada" },
    13: { articulo: "artículo 160 N° 4", nombre: "abandono del trabajo por parte del trabajador" },
    14: { articulo: "artículo 160 N° 5", nombre: "actos, omisiones o imprudencias temerarias que afecten a la seguridad o al funcionamiento del establecimiento, a la seguridad o a la actividad de los trabajadores, o a la salud de éstos" },
    15: { articulo: "artículo 160 N° 6", nombre: "perjuicio material causado intencionalmente en las instalaciones, maquinarias, herramientas, útiles de trabajo, productos o mercaderías" },
    16: { articulo: "artículo 160 N° 7", nombre: "incumplimiento grave de las obligaciones que impone el contrato" },
    18: { articulo: "artículo 161 inciso primero", nombre: "necesidades de la empresa, establecimiento o servicio" },
    19: { articulo: "artículo 161 inciso segundo", nombre: "desahucio escrito del empleador" },
    24: { articulo: "artículo 160 N° 1 letra a)", nombre: "falta de probidad del trabajador en el desempeño de sus funciones" },
    25: { articulo: "artículo 160 N° 1 letra b)", nombre: "conductas de acoso sexual" },
    26: { articulo: "artículo 160 N° 1 letra c)", nombre: "vías de hecho ejercidas por el trabajador en contra del empleador o de cualquier trabajador que se desempeñe en la misma empresa" },
    27: { articulo: "artículo 160 N° 1 letra d)", nombre: "injurias proferidas por el trabajador al empleador" },
    28: { articulo: "artículo 160 N° 1 letra e)", nombre: "conducta inmoral del trabajador que afecte a la empresa donde se desempeña" },
    29: { articulo: "artículo 160 N° 1 letra f)", nombre: "conductas de acoso laboral" }
}
const CAUSALES_161 = [18, 19]
const CAUSAL_PLAZO = 6
const CAUSAL_OBRA = 7
const CAUSAL_FORTUITO = 8
const CAUSAL_DESAHUCIO = 19
const SIN_CARTA = {
    3: "El mutuo acuerdo (art. 159 N° 1) no se comunica con carta de aviso: se firma el finiquito o un acuerdo de término.",
    4: "La renuncia (art. 159 N° 2) la da el trabajador por escrito; el empleador no envía carta de aviso.",
    5: "La muerte del trabajador (art. 159 N° 3) no requiere carta de aviso.",
    20: "En la liquidación concursal (art. 163 bis) la comunicación la envía el liquidador."
}

const REGIONES = {
    1: "Región de Tarapacá", 2: "Región de Antofagasta", 3: "Región de Atacama", 4: "Región de Coquimbo",
    5: "Región de Valparaíso", 6: "Región del Libertador General Bernardo O'Higgins", 7: "Región del Maule",
    8: "Región del Biobío", 9: "Región de La Araucanía", 10: "Región de Los Lagos",
    11: "Región de Aysén del General Carlos Ibáñez del Campo", 12: "Región de Magallanes y de la Antártica Chilena",
    13: "Región Metropolitana de Santiago", 14: "Región de Los Ríos", 15: "Región de Arica y Parinacota", 16: "Región de Ñuble"
}

const ORDINALES = ["PRIMERO", "SEGUNDO", "TERCERO", "CUARTO", "QUINTO", "SEXTO", "SÉPTIMO"]

const pesos = (monto) => `$${Math.round(Number(monto)).toLocaleString("es-CL")}`
const veces = (n, singular, plural) => `${String(n).replace(".", ",")} ${Number(n) === 1 ? singular : plural}`

// Tiempo servido en palabras: "1 año y 4 meses".
function textoTiempo(tiempo) {
    const partes = []
    if (tiempo?.anios) partes.push(veces(tiempo.anios, "año", "años"))
    if (tiempo?.meses) partes.push(veces(tiempo.meses, "mes", "meses"))
    if (partes.length === 0 && tiempo?.dias) partes.push(veces(tiempo.dias, "día", "días"))
    return partes.join(" y ") || "menos de un mes"
}

function nombreMes(periodo) {
    const [anio, mes] = periodo.split("-").map(Number)
    return `${["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"][mes - 1]} de ${anio}`
}

function listaEnTexto(elementos) {
    if (elementos.length <= 1) return elementos.join("")
    return `${elementos.slice(0, -1).join(", ")} y ${elementos[elementos.length - 1]}`
}

// ---------- Cláusulas ----------

function textoComunicacion(carta) {
    const termino = fechaEnTexto(carta.fechaTermino)
    const verbo = carta.fechaTermino > carta.fecha ? `terminará con fecha ${termino}` : carta.fechaTermino === carta.fecha ? `termina con esta fecha, ${termino}` : `terminó con fecha ${termino}`
    const medio = carta.medio === "certificada" ? ", mediante carta certificada enviada al domicilio señalado en su contrato de trabajo," : ""
    return `Por medio de la presente${medio} y en cumplimiento de lo dispuesto en el artículo 162 del Código del Trabajo, comunico a usted que su contrato de trabajo ${verbo}.`
}

function clausulaHechos(carta) {
    const centro = carta.centro ? `, asignado al centro de costo ${carta.centro}` : ""
    const antecedentes = `Usted ingresó a prestar servicios para este empleador con fecha ${fechaEnTexto(carta.fechaIngreso)}, desempeñando el cargo de ${String(carta.cargo || "trabajador").toUpperCase()}${centro}.`
    const hechos = String(carta.hechos ?? "").trim()
    return {
        titulo: carta.causal === CAUSAL_DESAHUCIO ? "Antecedentes" : "Hechos en que se funda la causal",
        texto: hechos ? `${antecedentes} ${hechos}` : antecedentes
    }
}

function clausulaCotizaciones(cotizaciones) {
    if (!cotizaciones?.mes) {
        return {
            titulo: "Estado de pago de las cotizaciones previsionales",
            texto: "En conformidad a lo previsto en el artículo 162 del Código del Trabajo, se deja constancia de que, por haber comenzado la relación laboral en el mismo mes del término, no existen cotizaciones previsionales devengadas en meses anteriores."
        }
    }
    const entidades = cotizaciones.entidades?.length ? `, en las siguientes entidades: ${listaEnTexto(cotizaciones.entidades)}` : ""
    return {
        titulo: "Estado de pago de las cotizaciones previsionales",
        texto: `En conformidad a lo previsto en los incisos quinto, sexto y séptimo del artículo 162 del Código del Trabajo, se deja constancia de que las cotizaciones previsionales, de salud y del seguro de cesantía devengadas hasta el último día del mes anterior al del término de la relación laboral (${nombreMes(cotizaciones.mes)}) se encuentran íntegramente declaradas y pagadas${entidades}. Se acompañan a la presente comunicación los comprobantes de pago que así lo acreditan.`
    }
}

function filasMontos(m, art161) {
    const filas = []
    if (m.avisoPrevio > 0) filas.push([`Indemnización sustitutiva del aviso previo (art. 162 inc. 4° C.T.), sobre ${pesos(m.base)}`, m.avisoPrevio])
    if (m.aniosServicio > 0) {
        filas.push(art161
            ? [`Indemnización por años de servicio (art. 163 C.T.): ${veces(m.anios, "año", "años")} de servicio, sobre ${pesos(m.base)}`, m.aniosServicio]
            : [`Indemnización por término de obra o faena (art. 163 C.T., Ley N° 21.122): ${veces(m.obraDias, "día", "días")} de remuneración`, m.aniosServicio])
    }
    if (m.feriado?.monto > 0) filas.push([`Feriado (art. 73 C.T.): ${veces(m.feriado.habiles, "día hábil", "días hábiles")} más ${veces(m.feriado.inhabiles, "día inhábil", "días inhábiles")} = ${veces(m.feriado.corridos, "día corrido", "días corridos")}, sobre ${pesos(m.feriado.base)}`, m.feriado.monto])
    if (m.adicionales > 0) filas.push(["Días adicionales de descanso pendientes (D.S. N° 48, art. 73 C.T.)", m.adicionales])
    if (m.afc?.monto > 0) filas.push([`Menos: aporte del empleador al seguro de cesantía (art. 13 Ley N° 19.728${m.afc.certificado ? `; certificado AFC ${m.afc.certificado}` : ""}), que se deduce de la indemnización`, -m.afc.monto])
    return filas
}

function textoBase(m) {
    const meses = m.mesesBase?.length ? `, determinada con las remuneraciones de ${listaEnTexto([...m.mesesBase].sort().map(nombreMes))}` : ""
    const tope = m.topada ? `, limitada al tope de ${m.topeUF} UF del artículo 172` : ""
    const incluidas = [m.asignaciones > 0 ? `${pesos(m.asignaciones)} de asignaciones de colación y movilización` : null, m.viatico > 0 ? `${pesos(m.viatico)} de viático` : null].filter(Boolean)
    const asignaciones = incluidas.length ? `, que incluye ${incluidas.join(" y ")}` : ""
    return `una base mensual de ${pesos(m.base)}, correspondiente a la última remuneración mensual del artículo 172 del Código del Trabajo${asignaciones}${meses}${tope}`
}

function clausulaMontos161(carta, m) {
    const partes = ["Atendida la causal invocada, y conforme a los artículos 162 inciso cuarto, 163, 169 letra a) y 73 del Código del Trabajo, se comunica a usted que la presente constituye una oferta irrevocable de pago de las indemnizaciones y del feriado que a continuación se indican."]
    partes.push(carta.avisoAnticipado
        ? "Esta comunicación se otorga con a lo menos treinta días de anticipación a la fecha de término, por lo que no corresponde la indemnización sustitutiva del aviso previo."
        : "Por no otorgarse el aviso con treinta días de anticipación, se paga la indemnización sustitutiva del aviso previo, equivalente a la última remuneración mensual devengada.")
    partes.push(m.aniosServicio > 0
        ? `Por haber estado vigente su contrato por más de un año (${textoTiempo(m.tiempo)} a la fecha de término), le corresponde además la indemnización por años de servicio del artículo 163, equivalente a 30 días de la última remuneración mensual devengada por cada año de servicio y fracción superior a seis meses, con un límite de 330 días: ${veces(m.anios, "año", "años")}.`
        : "Por no haber cumplido un año de servicio a la fecha de término, no le corresponde indemnización por años de servicio.")
    if (m.avisoPrevio > 0 || m.aniosServicio > 0) partes.push(`Las indemnizaciones se calculan sobre ${textoBase(m)}.`)
    if (m.afc?.monto > 0) {
        partes.push(`De la indemnización por años de servicio se deduce el aporte del empleador al seguro de cesantía, por ${pesos(m.afc.monto)}${m.afc.certificado ? `, según certificado de AFC Chile ${m.afc.certificado}` : ""}, conforme al artículo 13 de la Ley N° 19.728; usted podrá acceder al saldo de su cuenta individual de cesantía conforme a esa ley.`)
    } else if (m.aniosServicio > 0) {
        partes.push("Del monto de la indemnización por años de servicio se deducirá el aporte del empleador al seguro de cesantía (artículo 13 de la Ley N° 19.728), según el certificado que emita la AFC.")
    }
    return { titulo: "Indemnizaciones y feriado. Oferta irrevocable de pago", texto: partes.join(" "), tabla: filasMontos(m, true) }
}

function clausulaMontosObra(m) {
    const partes = [`De conformidad con el artículo 163 del Código del Trabajo (Ley N° 21.122), por haber terminado su contrato por obra o faena por la causal invocada, le corresponde una indemnización equivalente a dos y medio días de remuneración por cada mes trabajado y fracción superior a quince días: ${veces(m.obraDias, "día", "días")}, sobre ${textoBase(m)}.`]
    if (m.afc?.monto > 0) partes.push(`De esta indemnización se deduce el aporte del empleador al seguro de cesantía, por ${pesos(m.afc.monto)}${m.afc.certificado ? `, según certificado de AFC Chile ${m.afc.certificado}` : ""}, conforme al artículo 13 de la Ley N° 19.728.`)
    return { titulo: "Indemnización y feriado", texto: partes.join(" "), tabla: filasMontos(m, false) }
}

function clausulaFeriado(m) {
    const feriado = m?.feriado?.monto > 0
        ? ` Por concepto de feriado le corresponden ${veces(m.feriado.corridos, "día corrido", "días corridos")} (${veces(m.feriado.habiles, "día hábil", "días hábiles")} más ${veces(m.feriado.inhabiles, "día inhábil", "días inhábiles")}), equivalentes a ${pesos(m.feriado.monto)}.`
        : ""
    return { titulo: "Remuneraciones y feriado", texto: `En el finiquito se pagarán las remuneraciones devengadas hasta la fecha de término y el feriado que corresponda, conforme al artículo 73 del Código del Trabajo.${feriado}` }
}

function clausulaFiniquito(carta) {
    const modalidad = carta.modalidad === "electronica"
        ? "para ser firmado en forma electrónica a través del portal de la Dirección del Trabajo. La firma electrónica es voluntaria: usted siempre podrá optar por firmarlo y ratificarlo en forma presencial ante un ministro de fe (Inspector del Trabajo, notario público, oficial del Registro Civil o secretario municipal)"
        : "para su firma y ratificación en forma presencial ante un ministro de fe (Inspector del Trabajo, notario público, oficial del Registro Civil o secretario municipal)"
    const pago = carta.formaPago === "transferencia" ? " El pago de las sumas que en él se consignen se efectuará mediante transferencia electrónica a la cuenta bancaria informada por usted." : ""
    return {
        titulo: "Finiquito",
        texto: `En conformidad al artículo 177 del Código del Trabajo, el finiquito será otorgado y su pago puesto a su disposición dentro del plazo de diez días hábiles contados desde la separación, ${modalidad}. Se le informa que al firmar el finiquito le asiste el derecho de formular reserva de derechos.${pago}`
    }
}

function clausulaInspeccion(carta) {
    const plazo = carta.avisoAnticipado ? "en esta misma fecha" : "dentro del plazo legal"
    return { titulo: "Copia a la Inspección del Trabajo", texto: `Conforme a lo dispuesto en el artículo 162 del Código del Trabajo, se remite copia de la presente comunicación a la Inspección del Trabajo respectiva, ${plazo}.` }
}

// ---------- Documento ----------

/**
 * datos: {
 *   empleador: { tipo_empleador, razon_social, nombre_fantasia, rut, dv, direccion, comuna, region, representante_legal_nombre, representante_legal_rut },
 *   trabajador: { nombre, rut, dv, direccion, sexo, forma_pago },
 *   carta: { fecha, lugar, medio ("personal"|"certificada"), modalidad ("presencial"|"electronica"), causal, fechaTermino, fechaIngreso,
 *            cargo, centro, hechos, avisoAnticipado },
 *   cotizaciones: { mes: "AAAA-MM" | null, entidades: [texto] },
 *   montos: null | { base, topada, topeUF, mesesBase, tiempo, anios, avisoPrevio, aniosServicio, obraDias, feriado: { habiles, inhabiles, corridos, base, monto },
 *                    adicionales, afc: { monto, certificado }, total }
 * }
 */
function armarCartaAviso({ empleador, trabajador, carta, cotizaciones, montos }) {
    const causal = CAUSALES_CARTA[carta.causal]
    if (!causal) {
        throw new Error(SIN_CARTA[carta.causal] ?? "La causal registrada no se comunica con carta de aviso")
    }
    const juridica = empleador.tipo_empleador !== "natural"
    const nombreEmpleador = String(empleador.razon_social ?? "").toUpperCase()
    const rutEmpleador = formatearRut(empleador.rut, empleador.dv)
    const region = REGIONES[empleador.region] ?? null

    const encabezado = [
        nombreEmpleador,
        `R.U.T. N° ${rutEmpleador}`,
        empleador.nombre_fantasia && empleador.nombre_fantasia.toUpperCase() !== nombreEmpleador ? empleador.nombre_fantasia : null,
        empleador.direccion ? `${empleador.direccion}${empleador.comuna ? `, ${empleador.comuna}` : ""}` : null,
        region
    ].filter(Boolean)

    const tratamiento = trabajador.sexo === "femenino" ? "Señora" : trabajador.sexo === "masculino" ? "Señor" : "Señor(a)"
    const destinatario = [
        tratamiento,
        String(trabajador.nombre).toUpperCase(),
        `Cédula de Identidad N° ${formatearRut(trabajador.rut, trabajador.dv)}`,
        trabajador.direccion,
        carta.medio === "certificada" ? "PRESENTE (por carta certificada)" : "PRESENTE"
    ].filter(Boolean)

    const art161 = CAUSALES_161.includes(carta.causal)
    const clausulas = [
        { titulo: "Causal invocada", texto: `La causal de término del contrato de trabajo es la establecida en el ${causal.articulo} del Código del Trabajo, esto es, ${causal.nombre}.` },
        clausulaHechos(carta),
        clausulaCotizaciones(cotizaciones)
    ]
    if (art161 && montos) clausulas.push(clausulaMontos161(carta, montos))
    else if (carta.causal === CAUSAL_OBRA && montos?.aniosServicio > 0) clausulas.push(clausulaMontosObra(montos))
    else clausulas.push(clausulaFeriado(montos))
    clausulas.push(clausulaFiniquito({ ...carta, formaPago: trabajador.forma_pago }))
    clausulas.push(clausulaInspeccion(carta))
    clausulas.forEach((c, i) => { c.ordinal = ORDINALES[i] })

    const conTabla = clausulas.find((c) => c.tabla?.length)
    const total = conTabla ? conTabla.tabla.reduce((suma, [, monto]) => suma + monto, 0) : null
    if (conTabla) {
        conTabla.total = { texto: montos?.afc?.monto > 0 ? "TOTAL A PAGAR (después de deducir el aporte AFC)" : "TOTAL A PAGAR", monto: total }
        conTabla.posterior = `Sin perjuicio de lo anterior, se pagarán además íntegramente las remuneraciones devengadas hasta el ${fechaEnTexto(carta.fechaTermino)}, todo lo cual se detallará en el finiquito respectivo.`
    }

    return {
        encabezado,
        lugarFecha: `${carta.lugar}, ${fechaEnTexto(carta.fecha)}.`,
        destinatario,
        referencia: `REF.: Comunicación de término de contrato de trabajo. ${causal.articulo.charAt(0).toUpperCase()}${causal.articulo.slice(1)} del Código del Trabajo (${causal.nombre}).`,
        saludo: "De mi consideración:",
        introduccion: textoComunicacion(carta),
        clausulas,
        despedida: "Sin otro particular, le saluda atentamente,",
        firma: juridica
            ? [empleador.representante_legal_nombre ? String(empleador.representante_legal_nombre).toUpperCase() : "REPRESENTANTE LEGAL", empleador.representante_legal_rut ? `R.U.T. N° ${empleador.representante_legal_rut}` : null, `p.p. ${nombreEmpleador}`, `R.U.T. N° ${rutEmpleador}`, "EMPLEADOR"].filter(Boolean)
            : [nombreEmpleador, `R.U.T. N° ${rutEmpleador}`, "EMPLEADOR"],
        recepcion: carta.medio === "personal"
            ? { titulo: "RECEPCIÓN DEL TRABAJADOR", texto: "Declaro haber recibido personalmente copia íntegra de la presente comunicación de término de contrato de trabajo, junto con los comprobantes de pago de cotizaciones previsionales.", campos: ["Nombre", "R.U.T.", "Firma", "Fecha"] }
            : null
    }
}

// Texto plano de la carta (vista previa y pruebas).
function textoPlano(c) {
    const lineas = [...c.encabezado, "", c.lugarFecha, "", ...c.destinatario, "", c.referencia, "", c.saludo, "", c.introduccion, ""]
    for (const clausula of c.clausulas) {
        lineas.push(`${clausula.ordinal}: ${clausula.titulo}. ${clausula.texto}`, "")
        if (clausula.tabla?.length) {
            for (const [concepto, monto] of clausula.tabla) lineas.push(`  ${concepto}: ${monto < 0 ? "-" : ""}${pesos(Math.abs(monto))}`)
            lineas.push(`  ${clausula.total.texto}: ${pesos(clausula.total.monto)}`, "")
        }
        if (clausula.posterior) lineas.push(clausula.posterior, "")
    }
    lineas.push(c.despedida, "", ...c.firma)
    if (c.recepcion) lineas.push("", c.recepcion.titulo, c.recepcion.texto, ...c.recepcion.campos.map((campo) => `${campo}: ____________________`))
    return lineas.join("\n")
}

module.exports = { CAUSALES_CARTA, CAUSALES_161, CAUSAL_PLAZO, CAUSAL_OBRA, CAUSAL_FORTUITO, CAUSAL_DESAHUCIO, SIN_CARTA, REGIONES, armarCartaAviso, textoPlano, pesos, textoTiempo, nombreMes }
