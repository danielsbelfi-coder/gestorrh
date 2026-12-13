// Paquete CQ: lector mínimo de planillas .xls para importar el informe del GPS, sin dependencias externas (la
// librería habitual de npm para Excel 97 tiene vulnerabilidades sin corregir). Reconoce dos formatos:
// - Excel 97-2003 real (BIFF8 dentro de un contenedor OLE/CFB): lee el nombre de cada hoja y el texto de sus celdas.
// - «.xls» que en realidad es una tabla HTML (así exportan algunos sistemas): una sola hoja con las filas de la tabla.
// Devuelve [{ nombre, filas: [[texto, ...], ...] }]. Solo lo necesario para leer texto: no fórmulas ni formatos.

const FIRMA_CFB = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
const FIN_DE_CADENA = 0xfffffffe
const SECTOR_LIBRE = 0xffffffff

class ErrorDeArchivo extends Error {}

// ---------- Contenedor OLE (CFB) ----------

function leerContenedor(buffer) {
    if (buffer.length < 512 || !buffer.subarray(0, 8).equals(FIRMA_CFB)) {
        throw new ErrorDeArchivo("No es un archivo de Excel 97-2003")
    }
    const tamanoSector = 2 ** buffer.readUInt16LE(0x1e)
    const tamanoMini = 2 ** buffer.readUInt16LE(0x20)
    const primerDirectorio = buffer.readUInt32LE(0x30)
    const limiteMini = buffer.readUInt32LE(0x38)
    const primerMiniFat = buffer.readUInt32LE(0x3c)
    let siguienteDifat = buffer.readUInt32LE(0x44)
    const sectoresDifat = buffer.readUInt32LE(0x48)

    const inicioSector = (n) => 512 + n * tamanoSector
    const sector = (n) => {
        const desde = inicioSector(n)
        if (desde + tamanoSector > buffer.length) throw new ErrorDeArchivo("El archivo está incompleto o dañado")
        return buffer.subarray(desde, desde + tamanoSector)
    }

    // Sectores de la FAT: 109 en la cabecera y el resto en la cadena DIFAT.
    const sectoresFat = []
    for (let i = 0; i < 109; i++) {
        const n = buffer.readUInt32LE(0x4c + i * 4)
        if (n !== SECTOR_LIBRE) sectoresFat.push(n)
    }
    for (let i = 0; i < sectoresDifat && siguienteDifat < FIN_DE_CADENA; i++) {
        const s = sector(siguienteDifat)
        for (let j = 0; j < tamanoSector / 4 - 1; j++) {
            const n = s.readUInt32LE(j * 4)
            if (n !== SECTOR_LIBRE) sectoresFat.push(n)
        }
        siguienteDifat = s.readUInt32LE(tamanoSector - 4)
    }
    const fat = []
    for (const n of sectoresFat) {
        const s = sector(n)
        for (let j = 0; j < tamanoSector / 4; j++) fat.push(s.readUInt32LE(j * 4))
    }

    const cadena = (inicio, tabla, limite) => {
        const lista = []
        for (let n = inicio; n < FIN_DE_CADENA; n = tabla[n]) {
            if (n >= tabla.length || lista.length > limite) throw new ErrorDeArchivo("El archivo está dañado")
            lista.push(n)
        }
        return lista
    }
    const leerFlujo = (inicio) => Buffer.concat(cadena(inicio, fat, fat.length).map(sector))

    // Directorio: entradas de 128 bytes con nombre UTF-16, tipo, primer sector y tamaño.
    const directorio = leerFlujo(primerDirectorio)
    const entradas = []
    for (let i = 0; i + 128 <= directorio.length; i += 128) {
        const largoNombre = directorio.readUInt16LE(i + 0x40)
        entradas.push({
            nombre: directorio.subarray(i, i + Math.max(0, largoNombre - 2)).toString("utf16le"),
            tipo: directorio[i + 0x42],
            inicio: directorio.readUInt32LE(i + 0x74),
            tamano: directorio.readUInt32LE(i + 0x78)
        })
    }
    const raiz = entradas.find((e) => e.tipo === 5)

    return function flujo(nombre) {
        const entrada = entradas.find((e) => e.tipo === 2 && e.nombre === nombre)
        if (!entrada) return null
        if (entrada.tamano >= limiteMini || !raiz) {
            return leerFlujo(entrada.inicio).subarray(0, entrada.tamano)
        }
        // Flujo chico: vive en el mini flujo de la raíz, en mini sectores.
        const miniFat = []
        if (primerMiniFat < FIN_DE_CADENA) {
            const datos = leerFlujo(primerMiniFat)
            for (let j = 0; j + 4 <= datos.length; j += 4) miniFat.push(datos.readUInt32LE(j))
        }
        const miniFlujo = leerFlujo(raiz.inicio)
        const partes = cadena(entrada.inicio, miniFat, miniFat.length).map((n) => miniFlujo.subarray(n * tamanoMini, (n + 1) * tamanoMini))
        return Buffer.concat(partes).subarray(0, entrada.tamano)
    }
}

// ---------- Registros BIFF8 ----------

function registros(libro) {
    const lista = []
    for (let i = 0; i + 4 <= libro.length;) {
        const tipo = libro.readUInt16LE(i)
        const largo = libro.readUInt16LE(i + 2)
        lista.push({ tipo, posicion: i, datos: libro.subarray(i + 4, i + 4 + largo) })
        i += 4 + largo
    }
    return lista
}

// Cadena «XLUnicodeString» que puede seguir en registros CONTINUE: al empezar cada CONTINUE dentro de los caracteres
// viene de nuevo el byte de opciones (si los caracteres son de 1 o 2 bytes).
function lectorDeTrozos(trozos) {
    let t = 0
    let i = 0
    const quedan = () => trozos[t].length - i
    const avanzarSiHaceFalta = () => {
        while (t < trozos.length && i >= trozos[t].length) {
            t++
            i = 0
        }
    }
    const byte = () => {
        avanzarSiHaceFalta()
        if (t >= trozos.length) throw new ErrorDeArchivo("Tabla de textos incompleta")
        return trozos[t][i++]
    }
    const u16 = () => byte() | (byte() << 8)
    const u32 = () => (u16() | (u16() << 16)) >>> 0
    const saltar = (n) => {
        for (let k = 0; k < n; k++) byte()
    }
    const cadena = () => {
        const cuantos = u16()
        let opciones = byte()
        const ricos = opciones & 0x08 ? u16() : 0
        const extra = opciones & 0x04 ? u32() : 0
        let texto = ""
        let leidos = 0
        while (leidos < cuantos) {
            avanzarSiHaceFalta()
            if (t >= trozos.length) throw new ErrorDeArchivo("Tabla de textos incompleta")
            if (i === 0 && leidos > 0) {
                opciones = byte() // nuevo CONTINUE en medio de los caracteres
            }
            const anchos = opciones & 0x01 ? 2 : 1
            const caben = Math.min(cuantos - leidos, Math.floor(quedan() / anchos))
            if (caben === 0) {
                t++
                i = 0
                continue
            }
            const parte = trozos[t].subarray(i, i + caben * anchos)
            texto += anchos === 2 ? parte.toString("utf16le") : parte.toString("latin1")
            i += caben * anchos
            leidos += caben
        }
        saltar(ricos * 4 + extra)
        return texto
    }
    return { u32, cadena }
}

function textoCorto(datos, desde) {
    // ShortXLUnicodeString: largo de 1 byte, opciones, caracteres.
    const cuantos = datos[desde]
    const dobles = datos[desde + 1] & 0x01
    const inicio = desde + 2
    return dobles ? datos.subarray(inicio, inicio + cuantos * 2).toString("utf16le") : datos.subarray(inicio, inicio + cuantos).toString("latin1")
}

function textoLargo(datos, desde) {
    // XLUnicodeString de un registro LABEL: largo de 2 bytes, opciones, caracteres.
    const cuantos = datos.readUInt16LE(desde)
    const dobles = datos[desde + 2] & 0x01
    const inicio = desde + 3
    return dobles ? datos.subarray(inicio, inicio + cuantos * 2).toString("utf16le") : datos.subarray(inicio, inicio + cuantos).toString("latin1")
}

function numeroRk(rk) {
    let valor
    if (rk & 0x02) {
        valor = rk >> 2
    } else {
        const b = Buffer.alloc(8)
        b.writeUInt32LE((rk & 0xfffffffc) >>> 0, 4)
        valor = b.readDoubleLE(0)
    }
    return rk & 0x01 ? valor / 100 : valor
}

function leerBiff(libro) {
    const lista = registros(libro)
    if (lista.length === 0 || lista[0].tipo !== 0x0809) {
        throw new ErrorDeArchivo("No es un libro de Excel 97-2003")
    }
    // Hojas (BOUNDSHEET) y tabla de textos compartidos (SST + CONTINUE).
    const hojas = []
    const textos = []
    for (let k = 0; k < lista.length; k++) {
        const r = lista[k]
        if (r.tipo === 0x0085) {
            hojas.push({ nombre: textoCorto(r.datos, 6), posicion: r.datos.readUInt32LE(0), tipo: r.datos[5] })
        } else if (r.tipo === 0x00fc) {
            const trozos = [r.datos.subarray(8)]
            for (let j = k + 1; j < lista.length && lista[j].tipo === 0x003c; j++) trozos.push(lista[j].datos)
            const lector = lectorDeTrozos(trozos)
            const unicos = r.datos.readUInt32LE(4)
            for (let n = 0; n < unicos; n++) textos.push(lector.cadena())
        }
    }

    const porPosicion = new Map(lista.map((r, indice) => [r.posicion, indice]))
    return hojas.filter((h) => h.tipo === 0).map((hoja) => {
        const filas = []
        const poner = (fila, columna, valor) => {
            filas[fila] = filas[fila] ?? []
            filas[fila][columna] = valor
        }
        for (let k = (porPosicion.get(hoja.posicion) ?? lista.length) + 1; k < lista.length; k++) {
            const { tipo, datos } = lista[k]
            if (tipo === 0x000a) break // EOF de la hoja
            if (tipo === 0x00fd) poner(datos.readUInt16LE(0), datos.readUInt16LE(2), textos[datos.readUInt32LE(6)] ?? "")
            else if (tipo === 0x0204) poner(datos.readUInt16LE(0), datos.readUInt16LE(2), textoLargo(datos, 6))
            else if (tipo === 0x0203) poner(datos.readUInt16LE(0), datos.readUInt16LE(2), String(datos.readDoubleLE(6)))
            else if (tipo === 0x027e) poner(datos.readUInt16LE(0), datos.readUInt16LE(2), String(numeroRk(datos.readInt32LE(6))))
            else if (tipo === 0x00bd) {
                const fila = datos.readUInt16LE(0)
                const primera = datos.readUInt16LE(2)
                const cuantas = (datos.length - 6) / 6
                for (let c = 0; c < cuantas; c++) poner(fila, primera + c, String(numeroRk(datos.readInt32LE(4 + c * 6 + 2))))
            }
        }
        return { nombre: hoja.nombre, filas: Array.from(filas, (f) => Array.from(f ?? [], (v) => v ?? "")) }
    })
}

// ---------- Tabla HTML con extensión .xls ----------

const ENTIDADES = {
    amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ",
    aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", uuml: "ü",
    Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", Uuml: "Ü"
}

function textoHtml(html) {
    return html
        .replace(/<br\s*\/?>/gi, " ")
        .replace(/<[^>]*>/g, "")
        .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (todo, e) => {
            if (e[0] === "#") return String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
            return ENTIDADES[e] ?? ENTIDADES[e.toLowerCase()] ?? todo
        })
        .replace(/\s+/g, " ")
        .trim()
}

function leerHtml(texto) {
    const filas = [...texto.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)]
        .map((fila) => [...fila[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((celda) => textoHtml(celda[1])))
    const nombre = texto.match(/<x:Name>([^<]*)<\/x:Name>/i)?.[1] ?? "Hoja1"
    return [{ nombre, filas }]
}

function leerPlanilla(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw new ErrorDeArchivo("El archivo está vacío")
    }
    if (buffer.subarray(0, 8).equals(FIRMA_CFB)) {
        const flujo = leerContenedor(buffer)
        const libro = flujo("Workbook") ?? flujo("Book")
        if (!libro) throw new ErrorDeArchivo("El archivo no tiene un libro de Excel")
        return leerBiff(libro)
    }
    const inicio = buffer.subarray(0, 4096).toString("utf8")
    if (/<table|<html/i.test(inicio)) {
        return leerHtml(buffer.toString("utf8"))
    }
    if (buffer.subarray(0, 2).toString("latin1") === "PK") {
        throw new ErrorDeArchivo("Es un archivo .xlsx: sube el .xls tal como lo descarga la plataforma del GPS")
    }
    throw new ErrorDeArchivo("No se reconoce el archivo: sube el .xls que descarga la plataforma del GPS")
}

module.exports = { leerPlanilla, ErrorDeArchivo }
