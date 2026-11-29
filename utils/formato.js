// Convierte milisegundos a "m:ss"
export function formatearTiempo(milisegundos) {
  const totalSegundos = Math.max(0, Math.floor((milisegundos || 0) / 1000))
  const minutos = Math.floor(totalSegundos / 60)
  const segundos = totalSegundos % 60
  return `${minutos}:${segundos < 10 ? '0' : ''}${segundos}`
}

// Recorta textos largos para que no se salgan de la pantalla redonda
export function recortarTexto(texto, maximo) {
  if (!texto) return ''
  return texto.length > maximo ? texto.substring(0, maximo - 1) + '…' : texto
}
