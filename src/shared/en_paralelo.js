// Paquete CS: recorre una lista haciendo hasta `limite` tareas a la vez y devuelve los resultados en el mismo orden.
// Sirve cuando cada tarea espera a la base de datos: con la base lejos (Render ↔ Neon), hacerlas una tras otra suma
// la demora de cada viaje.
async function enParalelo(lista, limite, tarea) {
    const resultados = new Array(lista.length)
    let siguiente = 0
    const trabajar = async () => {
        while (siguiente < lista.length) {
            const i = siguiente++
            resultados[i] = await tarea(lista[i], i)
        }
    }
    await Promise.all(Array.from({ length: Math.min(limite, lista.length) }, trabajar))
    return resultados
}

module.exports = { enParalelo }
