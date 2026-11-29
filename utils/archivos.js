import { localStorage } from '@zos/storage'
import { statSync, rmSync } from '@zos/fs'

const CLAVE_CACHE_FONDO = 'cache_caratulas_v5'
const MAX_CACHE_FONDO = 25

const CLAVE_CACHE_ALBUM = 'cache_albumes_v5'
const MAX_CACHE_ALBUM = 100

const suscriptores = new Set()
const cacheMemoria = {}
const archivosProcesados = new Set()

function aRutaRelativaDatos(ruta) {
  if (!ruta) return ''
  return String(ruta).replace(/^data:\/\//, '').replace(/^\/+/, '')
}

function obtenerTamanoEnDisco(ruta) {
  if (!ruta) return -1
  const relativa = aRutaRelativaDatos(ruta)
  try {
    const info = statSync({ path: relativa })
    if (info && typeof info.size === 'number') return info.size
  } catch (e) {}
  try {
    const infoDirecta = statSync({ path: ruta })
    if (infoDirecta && typeof infoDirecta.size === 'number') return infoDirecta.size
  } catch (e) {}
  return -1
}

function rutaSigueDisponible(ruta) {
  if (!ruta) return false
  const tam = obtenerTamanoEnDisco(ruta)
  return tam === -1 ? true : tam > 0
}

function eliminarArchivoSeguro(ruta) {
  const relativa = aRutaRelativaDatos(ruta)
  if (!relativa) return
  try {
    rmSync({ path: relativa })
  } catch (e) {}
}

function leerIndice(clave) {
  if (cacheMemoria[clave]) return cacheMemoria[clave]
  try {
    cacheMemoria[clave] = JSON.parse(localStorage.getItem(clave, '{"orden":[],"rutas":{}}'))
  } catch (e) {
    cacheMemoria[clave] = { orden: [], rutas: {} }
  }
  return cacheMemoria[clave]
}

function buscarEnIndice(claveIndice, id) {
  if (!id) return ''
  const cache = leerIndice(claveIndice)
  const ruta = cache.rutas[id]
  if (!ruta) return ''

  if (!rutaSigueDisponible(ruta)) {
    console.log(`[IMG-CACHE] Expired/empty file removed (${id}): ${ruta}`)
    delete cache.rutas[id]
    cache.orden = cache.orden.filter((item) => item !== id)
    localStorage.setItem(claveIndice, JSON.stringify(cache))
    return ''
  }
  return ruta
}

function guardarEnIndice(claveIndice, maximo, id, ruta) {
  if (!id || !ruta) return
  const cache = leerIndice(claveIndice)
  cache.orden = cache.orden.filter((item) => item !== id)
  cache.orden.push(id)
  cache.rutas[id] = ruta

  while (cache.orden.length > maximo) {
    const idViejo = cache.orden.shift()
    const rutaVieja = cache.rutas[idViejo]
    if (rutaVieja && rutaVieja !== ruta) {
      eliminarArchivoSeguro(rutaVieja)
    }
    delete cache.rutas[idViejo]
  }
  localStorage.setItem(claveIndice, JSON.stringify(cache))
}

export function buscarCaratulaFondo(idCaratula) {
  return buscarEnIndice(CLAVE_CACHE_FONDO, idCaratula)
}

export function buscarCaratulaAlbumLib(idAlbum) {
  return buscarEnIndice(CLAVE_CACHE_ALBUM, idAlbum) || buscarEnIndice(CLAVE_CACHE_FONDO, idAlbum)
}

export function obtenerAvatarInicial(nombre) {
  if (!nombre) return 'av_num.png'
  const limpio = String(nombre)
    .trim()
    .toLowerCase()
    .replace(/[áàäâã]/g, 'a')
    .replace(/[éèëê]/g, 'e')
    .replace(/[íìïî]/g, 'i')
    .replace(/[óòöôõ]/g, 'o')
    .replace(/[úùüû]/g, 'u')
    .replace(/ñ/g, 'n')
    .replace(/ç/g, 'c')

  for (let i = 0; i < limpio.length; i++) {
    const codigo = limpio.charCodeAt(i)
    if (codigo >= 97 && codigo <= 122) {
      return `av_${limpio[i]}.png`
    }
    if (codigo >= 48 && codigo <= 57) {
      return 'av_num.png'
    }
  }
  return 'av_num.png'
}

export function suscribirArchivos(callback) {
  suscriptores.add(callback)
  return () => suscriptores.delete(callback)
}

export function procesarArchivoEntrante(archivo) {
  if (!archivo) return
  let entregado = false

  const finalizar = () => {
    if (entregado) return
    entregado = true

    const params = archivo.params || {}
    const ruta = archivo.filePath || (archivo.fileName ? 'data://download/' + archivo.fileName : '')
    const idObjetivo = params.idAlbum || params.idCaratula || ''
    const tamDisco = obtenerTamanoEnDisco(ruta)

    console.log(`[IMG-WATCH] Transferred tipo=${params.tipo} id=${idObjetivo} path=${ruta} diskSize=${tamDisco}`)
    if (!ruta) return

    const llaveUnica = `${params.tipo || ''}:${idObjetivo}:${ruta}`
    if (!archivosProcesados.has(llaveUnica)) {
      archivosProcesados.add(llaveUnica)
      if (archivosProcesados.size > 150) {
        const primero = archivosProcesados.values().next().value
        archivosProcesados.delete(primero)
      }

      if ((params.tipo === 'caratula' || params.tipo === 'precarga') && params.idCaratula) {
        guardarEnIndice(CLAVE_CACHE_FONDO, MAX_CACHE_FONDO, params.idCaratula, ruta)
      } else if (params.tipo === 'caratula_album_lib' && params.idAlbum) {
        guardarEnIndice(CLAVE_CACHE_ALBUM, MAX_CACHE_ALBUM, params.idAlbum, ruta)
      }
    }

    suscriptores.forEach((cb) => {
      try {
        cb(params, ruta)
      } catch (e) {
        console.log('[IMG-WATCH] Subscriber error: ' + e)
      }
    })
  }

  if (archivo.readyState === 'transferred') {
    finalizar()
    return
  }

  if (archivo.on) {
    archivo.on('change', (evento) => {
      const estado = evento && evento.data && evento.data.readyState
      console.log(`[IMG-WATCH] Transfer state (${ (archivo.params && (archivo.params.idAlbum || archivo.params.idCaratula)) || '?' }): ${estado}`)
      if (estado === 'transferred') {
        finalizar()
      }
    })
  }
}
