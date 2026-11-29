import { BaseSideService, convertLib } from '@zeppos/zml/base-side'

const URL_TOKEN = 'https://accounts.spotify.com/api/token'
const URL_REPRODUCIENDO = 'https://api.spotify.com/v1/me/player/currently-playing'
const URL_REPRODUCTOR = 'https://api.spotify.com/v1/me/player'
const URL_API_SPOTIFY = 'https://api.spotify.com/v1'
const MAX_PISTAS_COLA = 120

let tokenAcceso = ''
let expiraEn = 0
let ultimoTokenRefresco = ''
let permisosToken = ''
let promesaTokenEnCurso = null

let pistasSesionManual = []
let ultimaColaConsultada = {
  pistaActualUri: '',
  contextoTipo: '',
  contextoUri: '',
  repeticion: 'off',
  pistas: []
}

// ---------- Gestión serializada de carátulas (evita colisiones -32501 en downloadFile) ----------
const TAM_CARATULA_FONDO = 233
const TAM_CARATULA_LIB = 56
const urlsCaratula = {}     // idAlbum -> { grande, mini } URLs directas de Spotify
const convertidasFondo = {} // idAlbum -> ruta convertida en teléfono (233 px)
const convertidasLib = {}   // idAlbum -> ruta convertida en teléfono (56 px)
let ultimoIdActual = ''

// Cola única estrictamente secuencial para todas las descargas y envíos BLE
let colaTareasImagen = []
let procesandoColaImagen = false
let tareaImagenActiva = null

function conTimeout(promesa, ms, etiqueta) {
  return new Promise((resolver, rechazar) => {
    let terminado = false
    const timer = setTimeout(() => {
      if (terminado) return
      terminado = true
      rechazar(new Error(`Timeout ${ms}ms in ${etiqueta}`))
    }, ms)
    promesa.then(
      (valor) => {
        if (terminado) return
        terminado = true
        clearTimeout(timer)
        resolver(valor)
      },
      (err) => {
        if (terminado) return
        terminado = true
        clearTimeout(timer)
        rechazar(err)
      }
    )
  })
}

function leerAjuste(clave) {
  return settings.settingsStorage.getItem(clave) || ''
}

function base64(texto) {
  const tabla = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  let salida = ''
  for (let i = 0; i < texto.length; i += 3) {
    const a = texto.charCodeAt(i), b = texto.charCodeAt(i + 1), c = texto.charCodeAt(i + 2)
    const n = (a << 16) | ((b || 0) << 8) | (c || 0)
    salida += tabla[(n >> 18) & 63] + tabla[(n >> 12) & 63] +
      (isNaN(b) ? '=' : tabla[(n >> 6) & 63]) + (isNaN(c) ? '=' : tabla[n & 63])
  }
  return salida
}

async function obtenerTokenAcceso(forzarRenovacion = false) {
  const idCliente = leerAjuste('spotify_client_id')
  const secretoCliente = leerAjuste('spotify_client_secret')
  const tokenRefresco = leerAjuste('spotify_refresh_token')
  if (!idCliente || !secretoCliente || !tokenRefresco) {
    throw new Error('Set up Spotify in Zepp App settings')
  }

  if (!forzarRenovacion && tokenAcceso && Date.now() < expiraEn && tokenRefresco === ultimoTokenRefresco) {
    return tokenAcceso
  }

  // Evita lanzar dos renovaciones OAuth al mismo tiempo durante el arranque
  if (promesaTokenEnCurso) return promesaTokenEnCurso

  promesaTokenEnCurso = (async () => {
    const respuesta = await fetch({
      url: URL_TOKEN,
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: 'Basic ' + base64(idCliente + ':' + secretoCliente)
      },
      body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(tokenRefresco)
    })
    const datos = typeof respuesta.body === 'string' ? JSON.parse(respuesta.body) : respuesta.body
    if (!datos || !datos.access_token) throw new Error('Could not refresh Spotify token')

    tokenAcceso = datos.access_token
    ultimoTokenRefresco = tokenRefresco
    permisosToken = datos.scope || permisosToken
    expiraEn = Date.now() + (datos.expires_in - 60) * 1000
    return tokenAcceso
  })().finally(() => {
    promesaTokenEnCurso = null
  })

  return promesaTokenEnCurso
}

// Guarda las URLs oficiales directas de Spotify (https://i.scdn.co/image/...):
// images[0]=640x640, images[1]=300x300, images[2]=64x64
function registrarUrlsImagenes(id, contenedor) {
  if (!id || !contenedor) return null
  const imagenes = contenedor.images || []
  if (!imagenes.length) return urlsCaratula[id] || null
  const grande = (imagenes[1] || imagenes[0]).url
  const mini = (imagenes[2] || imagenes[1] || imagenes[0]).url
  if (grande) {
    urlsCaratula[id] = { grande, mini: mini || grande }
  }
  return urlsCaratula[id] || null
}

// Todas las imágenes provienen de album.images de Spotify (https://i.scdn.co/image/...).
// image.convert de Zepp OS requiere PNG; se usa weserv/wsrv con la URL oficial de Spotify y respaldo directo.
function construirCandidatosDesdeSpotify(infoUrl, tamano) {
  const urlSpotify = tamano <= 64 ? (infoUrl.mini || infoUrl.grande) : infoUrl.grande
  if (!urlSpotify) return []
  const sinEsquema = urlSpotify.replace(/^https?:\/\//i, '')
  return [
    {
      etiqueta: 'spotify_png_weserv',
      ext: 'png',
      url: `https://images.weserv.nl/?url=${encodeURIComponent(sinEsquema)}&w=${tamano}&h=${tamano}&fit=cover&output=png`
    },
    {
      etiqueta: 'spotify_png_wsrv',
      ext: 'png',
      url: `https://wsrv.nl/?url=${encodeURIComponent(urlSpotify)}&w=${tamano}&h=${tamano}&fit=cover&output=png`
    },
    {
      etiqueta: 'spotify_raw_jpg',
      ext: 'jpg',
      url: urlSpotify
    }
  ]
}

// Si el Side Service se reinició y no tiene en memoria las URLs de un álbum, las consulta a Spotify
async function asegurarUrlCaratulaAlbum(idAlbum) {
  if (!idAlbum) return null
  if (urlsCaratula[idAlbum] && urlsCaratula[idAlbum].grande) return urlsCaratula[idAlbum]
  try {
    const token = await obtenerTokenAcceso()
    const respuesta = await fetch({
      url: `${URL_API_SPOTIFY}/albums/${encodeURIComponent(idAlbum)}`,
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token }
    })
    if (respuesta.status === 200 && respuesta.body) {
      const alb = typeof respuesta.body === 'string' ? JSON.parse(respuesta.body) : respuesta.body
      return registrarUrlsImagenes(idAlbum, alb)
    }
  } catch (e) {
    console.log('[IMG-SIDE] Spotify album URL fetch error (' + idAlbum + '): ' + e)
  }
  return null
}

async function obtenerSiguienteCaratula() {
  const token = await obtenerTokenAcceso()
  const respuesta = await fetch({
    url: URL_REPRODUCTOR + '/queue', method: 'GET',
    headers: { Authorization: 'Bearer ' + token }
  })
  if (respuesta.status !== 200) return ''
  const datos = typeof respuesta.body === 'string' ? JSON.parse(respuesta.body) : respuesta.body
  const siguiente = datos && datos.queue && datos.queue[0]
  if (!siguiente || !siguiente.album) return ''
  registrarUrlsImagenes(siguiente.album.id, siguiente.album)
  return siguiente.album.id
}

async function consultarEndpointReproduccion(urlBase, token) {
  const separador = urlBase.indexOf('?') === -1 ? '?' : '&'
  const url = `${urlBase}${separador}additional_types=track,episode&_t=${Date.now()}`
  return fetch({
    url,
    method: 'GET',
    headers: {
      Authorization: 'Bearer ' + token,
      'Cache-Control': 'no-cache, no-store',
      Pragma: 'no-cache'
    }
  })
}

async function obtenerCancionActual(reintentoToken = false) {
  const token = await obtenerTokenAcceso(reintentoToken)

  // 1) Consulta /me/player completo (detecta tracks, episodios y sesiones locales recién iniciadas)
  let respuesta = await consultarEndpointReproduccion(URL_REPRODUCTOR, token)

  // Si el token caducó antes de tiempo, renueva una vez de forma transparente
  if (respuesta.status === 401 && !reintentoToken) {
    return obtenerCancionActual(true)
  }

  let datos = (respuesta.status === 200 && respuesta.body)
    ? (typeof respuesta.body === 'string' ? JSON.parse(respuesta.body) : respuesta.body)
    : null

  // 2) Respaldo directo a /currently-playing si /me/player vino vacío
  if (!datos || !datos.item) {
    const respActual = await consultarEndpointReproduccion(URL_REPRODUCIENDO, token)
    if (respActual.status === 200 && respActual.body) {
      datos = typeof respActual.body === 'string' ? JSON.parse(respActual.body) : respActual.body
    }
  }

  const pista = datos && datos.item
  if (!pista) return null

  // Soporta tanto canciones (album + artists) como podcasts/episodios (show + images)
  const contenedor = pista.album || pista.show || null
  const idCaratula = (contenedor && contenedor.id) || pista.id || ''
  if (idCaratula) registrarUrlsImagenes(idCaratula, contenedor || pista)

  const artista = pista.artists
    ? pista.artists.map((a) => a.name).join(', ')
    : ((pista.show && pista.show.publisher) || (pista.show && pista.show.name) || '')
  const nombreAlbum = (pista.album && pista.album.name) || (pista.show && pista.show.name) || ''

  return {
    idCaratula,
    titulo: pista.name || 'Unknown track',
    artista,
    album: nombreAlbum,
    progresoMs: datos.progress_ms || 0,
    duracionMs: pista.duration_ms || 0,
    reproduciendo: !!datos.is_playing
  }
}

const RUTAS_CONTROL = {
  REPRODUCIR: { metodo: 'PUT', ruta: '/play' },
  PAUSAR: { metodo: 'PUT', ruta: '/pause' },
  SIGUIENTE: { metodo: 'POST', ruta: '/next' },
  ANTERIOR: { metodo: 'POST', ruta: '/previous' }
}

class ErrorControl extends Error {
  constructor(mensaje, codigo = 'ERROR_SPOTIFY') {
    super(mensaje)
    this.codigo = codigo
  }
}

async function controlarReproduccion(accion) {
  const control = RUTAS_CONTROL[accion]
  if (!control) throw new ErrorControl('Unknown action: ' + accion)

  const token = await obtenerTokenAcceso()
  const respuesta = await fetch({
    url: URL_REPRODUCTOR + control.ruta,
    method: control.metodo,
    headers: { Authorization: 'Bearer ' + token, 'Content-Length': '0' }
  })

  if (respuesta.status === 401) throw new ErrorControl('Invalid token: re-authorize', 'TOKEN_INVALIDO')
  if (respuesta.status === 403) throw new ErrorControl('Premium or control scope required', 'SIN_PERMISO')
  if (respuesta.status === 404) {
    if (accion === 'REPRODUCIR' || accion === 'SIGUIENTE' || accion === 'ANTERIOR') {
      await iniciarEnDispositivoDisponible(token)
      if (accion !== 'REPRODUCIR') {
        await fetch({
          url: URL_REPRODUCTOR + control.ruta,
          method: control.metodo,
          headers: { Authorization: 'Bearer ' + token, 'Content-Length': '0' }
        })
      }
      return
    }
    throw new ErrorControl('No active Spotify device', 'SIN_DISPOSITIVO')
  }
  if (respuesta.status >= 400) throw new ErrorControl('Spotify error ' + respuesta.status)
}

function esperar(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms))
}

async function listarDispositivosSpotify(token) {
  const respuesta = await fetch({
    url: URL_REPRODUCTOR + '/devices', method: 'GET',
    headers: { Authorization: 'Bearer ' + token }
  })
  const datos = typeof respuesta.body === 'string' ? JSON.parse(respuesta.body) : respuesta.body
  return ((datos && datos.devices) || []).filter((d) => !d.is_restricted)
}

async function iniciarEnDispositivoDisponible(token) {
  let dispositivos = await listarDispositivosSpotify(token)
  let elegido = dispositivos.find((d) => d.type === 'Smartphone') || dispositivos[0]

  if (!elegido) {
    const urlDespertar = leerAjuste('url_despertar')
    if (urlDespertar) {
      try { await fetch({ url: urlDespertar, method: 'GET' }) } catch (e) { }
      for (let intento = 0; intento < 4 && !elegido; intento++) {
        await esperar(1200)
        dispositivos = await listarDispositivosSpotify(token)
        elegido = dispositivos.find((d) => d.type === 'Smartphone') || dispositivos[0]
      }
      if (!elegido) return
    } else {
      throw new ErrorControl('Spotify is closed on phone', 'SIN_DISPOSITIVO')
    }
  }

  await fetch({
    url: URL_REPRODUCTOR, method: 'PUT',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ device_ids: [elegido.id], play: true })
  })

  await fetch({
    url: URL_REPRODUCTOR + '/play?device_id=' + encodeURIComponent(elegido.id),
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + token, 'Content-Length': '0' }
  })
}

async function reproducirContextoOUris(cuerpo) {
  const token = await obtenerTokenAcceso()
  let respuesta = await fetch({
    url: URL_REPRODUCTOR + '/play',
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo)
  })

  if (respuesta.status === 404) {
    await iniciarEnDispositivoDisponible(token)
    const dispositivos = await listarDispositivosSpotify(token)
    const elegido = dispositivos.find((d) => d.type === 'Smartphone') || dispositivos[0]
    const sufijo = elegido ? '?device_id=' + encodeURIComponent(elegido.id) : ''
    respuesta = await fetch({
      url: URL_REPRODUCTOR + '/play' + sufijo,
      method: 'PUT',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo)
    })
  }

  if (respuesta.status === 401) throw new ErrorControl('Invalid token: re-authorize', 'TOKEN_INVALIDO')
  if (respuesta.status === 403) throw new ErrorControl('Spotify Premium required', 'SIN_PERMISO')
  if (respuesta.status >= 400) throw new ErrorControl('Spotify error ' + respuesta.status)
}

function mapearPistaBasica(pista) {
  if (!pista || !pista.uri || !pista.name) return null
  const titulo = pista.name.length > 34 ? pista.name.substring(0, 33) + '…' : pista.name
  const textoArtista = (pista.artists || []).map((a) => a.name).join(', ')
  const artista = textoArtista.length > 28 ? textoArtista.substring(0, 27) + '…' : textoArtista
  return {
    uri: pista.uri,
    titulo,
    artista,
    duracionMs: pista.duration_ms || 0
  }
}

function extraerIdDeUriSpotify(uri) {
  if (!uri) return ''
  const partes = uri.split(':')
  return partes[partes.length - 1] || ''
}

async function cargarPistasPlaylist(token, idPlaylist, maximo = MAX_PISTAS_COLA) {
  const resultado = []
  let desplazamiento = 0
  while (resultado.length < maximo) {
    const limite = Math.min(100, maximo - resultado.length + 30)
    const url = `${URL_API_SPOTIFY}/playlists/${encodeURIComponent(idPlaylist)}/tracks` +
      `?fields=items(track(uri,name,duration_ms,artists(name))),next&limit=${limite}&offset=${desplazamiento}`
    const respuesta = await fetch({ url, method: 'GET', headers: { Authorization: 'Bearer ' + token } })
    if (respuesta.status !== 200 || !respuesta.body) break
    const datos = typeof respuesta.body === 'string' ? JSON.parse(respuesta.body) : respuesta.body
    const items = (datos && datos.items) || []
    for (const item of items) {
      const mapeada = mapearPistaBasica(item && item.track)
      if (mapeada) resultado.push(mapeada)
    }
    if (!datos.next || items.length < limite) break
    desplazamiento += items.length
  }
  return resultado
}

async function cargarPistasAlbum(token, idAlbum, maximo = MAX_PISTAS_COLA) {
  const url = `${URL_API_SPOTIFY}/albums/${encodeURIComponent(idAlbum)}/tracks?limit=50`
  const respuesta = await fetch({ url, method: 'GET', headers: { Authorization: 'Bearer ' + token } })
  if (respuesta.status !== 200 || !respuesta.body) return []
  const datos = typeof respuesta.body === 'string' ? JSON.parse(respuesta.body) : respuesta.body
  return ((datos && datos.items) || []).map(mapearPistaBasica).filter(Boolean).slice(0, maximo)
}

async function cargarPistasMeGusta(token, maximo = 100) {
  const resultado = []
  let desplazamiento = 0
  while (resultado.length < maximo) {
    const limite = Math.min(50, maximo - resultado.length)
    const url = `${URL_API_SPOTIFY}/me/tracks?limit=${limite}&offset=${desplazamiento}`
    const respuesta = await fetch({ url, method: 'GET', headers: { Authorization: 'Bearer ' + token } })
    if (respuesta.status !== 200 || !respuesta.body) break
    const datos = typeof respuesta.body === 'string' ? JSON.parse(respuesta.body) : respuesta.body
    const items = (datos && datos.items) || []
    for (const item of items) {
      const mapeada = mapearPistaBasica(item && item.track)
      if (mapeada) resultado.push(mapeada)
    }
    if (!datos.next || items.length < limite) break
    desplazamiento += items.length
  }
  return resultado
}

async function obtenerPistasDelContexto(token, contexto) {
  if (!contexto || !contexto.uri) return pistasSesionManual
  try {
    if (contexto.type === 'playlist') {
      return await cargarPistasPlaylist(token, extraerIdDeUriSpotify(contexto.uri))
    }
    if (contexto.type === 'album') {
      return await cargarPistasAlbum(token, extraerIdDeUriSpotify(contexto.uri))
    }
    if (contexto.type === 'collection' || contexto.uri.indexOf(':collection') !== -1) {
      return await cargarPistasMeGusta(token, MAX_PISTAS_COLA)
    }
  } catch (error) {
    // Silenciado para dejar solo logs de imágenes
  }
  return []
}

async function obtenerColaReproduccion() {
  const token = await obtenerTokenAcceso()
  const [respEstado, respCola] = await Promise.all([
    fetch({ url: URL_REPRODUCTOR, method: 'GET', headers: { Authorization: 'Bearer ' + token } }),
    fetch({ url: URL_REPRODUCTOR + '/queue', method: 'GET', headers: { Authorization: 'Bearer ' + token } })
  ])

  if (respCola.status === 204 || !respCola.body) return []
  if (respCola.status === 401) throw new ErrorControl('Invalid token', 'TOKEN_INVALIDO')
  if (respCola.status >= 400) throw new ErrorControl('Queue error ' + respCola.status)

  const datosCola = typeof respCola.body === 'string' ? JSON.parse(respCola.body) : respCola.body
  const datosEstado = (respEstado.status === 200 && respEstado.body)
    ? (typeof respEstado.body === 'string' ? JSON.parse(respEstado.body) : respEstado.body)
    : null

  const pistaActual = (datosEstado && datosEstado.item) || datosCola.currently_playing || null
  const pistaActualUri = pistaActual ? pistaActual.uri : ''
  const contexto = datosEstado && datosEstado.context
  const aleatorio = !!(datosEstado && datosEstado.shuffle_state)
  const repeticion = (datosEstado && datosEstado.repeat_state) || 'off'

  const colaFinal = ((datosCola && datosCola.queue) || [])
    .map(mapearPistaBasica)
    .filter(Boolean)

  const pistasContexto = await obtenerPistasDelContexto(token, contexto)
  if (pistasContexto.length > colaFinal.length) {
    const urisYaIncluidas = new Set(colaFinal.map((p) => p.uri))
    if (pistaActualUri) urisYaIncluidas.add(pistaActualUri)

    let indiceInicio = 0
    if (!aleatorio && colaFinal.length > 0) {
      const ultimaUriCola = colaFinal[colaFinal.length - 1].uri
      const posUltima = pistasContexto.findIndex((p) => p.uri === ultimaUriCola)
      if (posUltima !== -1) indiceInicio = posUltima + 1
    }

    const ordenContexto = repeticion === 'context'
      ? [...pistasContexto.slice(indiceInicio), ...pistasContexto.slice(0, indiceInicio)]
      : pistasContexto.slice(indiceInicio)

    for (const pista of ordenContexto) {
      if (colaFinal.length >= MAX_PISTAS_COLA) break
      if (!urisYaIncluidas.has(pista.uri)) {
        urisYaIncluidas.add(pista.uri)
        colaFinal.push(pista)
      }
    }
  }

  const colaRecortada = colaFinal.slice(0, MAX_PISTAS_COLA)
  ultimaColaConsultada = {
    pistaActualUri,
    contextoTipo: contexto ? contexto.type : '',
    contextoUri: contexto ? contexto.uri : '',
    repeticion,
    pistas: colaRecortada
  }
  return colaRecortada
}

async function reproducirPistaDeCola({ indice, uri }) {
  if (!uri) throw new ErrorControl('Invalid track')
  const token = await obtenerTokenAcceso()

  const respEstado = await fetch({
    url: URL_REPRODUCTOR,
    method: 'GET',
    headers: { Authorization: 'Bearer ' + token }
  })
  const estado = (respEstado.status === 200 && respEstado.body)
    ? (typeof respEstado.body === 'string' ? JSON.parse(respEstado.body) : respEstado.body)
    : null

  const contexto = (estado && estado.context) ||
    (ultimaColaConsultada.contextoUri
      ? { type: ultimaColaConsultada.contextoTipo, uri: ultimaColaConsultada.contextoUri }
      : null)
  const repeticionPrevia = (estado && estado.repeat_state) || ultimaColaConsultada.repeticion || 'off'
  const actualUri = (estado && estado.item && estado.item.uri) || ultimaColaConsultada.pistaActualUri

  if (contexto && (contexto.type === 'playlist' || contexto.type === 'album') && contexto.uri) {
    try {
      await reproducirContextoOUris({
        context_uri: contexto.uri,
        offset: { uri }
      })
      return
    } catch (errorOffset) {
      // Fallback silencioso a lista completa de URIs
    }
  }

  let todasLasUris = []
  if (contexto && (contexto.type === 'collection' || (contexto.uri && contexto.uri.indexOf(':collection') !== -1))) {
    const meGusta = await cargarPistasMeGusta(token, 100)
    todasLasUris = meGusta.map((p) => p.uri)
  }
  if (!todasLasUris.length || todasLasUris.indexOf(uri) === -1) {
    const base = ultimaColaConsultada.pistas.map((p) => p.uri)
    todasLasUris = actualUri && base[0] !== actualUri ? [actualUri, ...base] : base
  }
  if (todasLasUris.indexOf(uri) === -1) {
    todasLasUris.push(uri)
  }

  let posicion = todasLasUris.indexOf(uri)
  if (posicion === -1 && typeof indice === 'number') posicion = Math.min(indice, todasLasUris.length - 1)

  let cuerpoPlay
  if (todasLasUris.length > 100 || repeticionPrevia === 'off') {
    const rotadas = [...todasLasUris.slice(posicion), ...todasLasUris.slice(0, posicion)].slice(0, 100)
    cuerpoPlay = { uris: rotadas, offset: { position: 0 } }
  } else {
    cuerpoPlay = { uris: todasLasUris, offset: { position: posicion } }
  }

  await reproducirContextoOUris(cuerpoPlay)

  if (repeticionPrevia === 'context') {
    await fetch({
      url: URL_REPRODUCTOR + '/repeat?state=context',
      method: 'PUT',
      headers: { Authorization: 'Bearer ' + token, 'Content-Length': '0' }
    })
  }
}

// Normaliza release_date ('YYYY', 'YYYY-MM' o 'YYYY-MM-DD') para ordenar de más nuevo a más viejo
function normalizarFechaSalida(fecha) {
  if (!fecha) return '0000-00-00'
  if (fecha.length === 4) return `${fecha}-01-01`
  if (fecha.length === 7) return `${fecha}-01`
  return fecha
}

// Biblioteca: Playlists + Álbumes agrupados por Artista (sin descargar fotos de artistas)
async function obtenerPlaylistsUsuario() {
  const token = await obtenerTokenAcceso()
  const MAX_PLAYLISTS = 80
  const MAX_ALBUMES = 180

  const playlists = [
    {
      id: 'ME_GUSTA',
      tipo: 'me_gusta',
      uri: '',
      nombre: 'Liked Songs',
      detalle: 'Saved tracks'
    }
  ]

  if (permisosToken && permisosToken.indexOf('playlist-read-private') === -1) {
    playlists.push({
      id: 'AVISO_PERMISOS',
      tipo: 'aviso',
      uri: '',
      nombre: 'Missing private playlists',
      detalle: 'Update Refresh Token in Settings'
    })
  }

  let desplazamientoPl = 0
  let nulosOficiales = 0
  while (playlists.length < MAX_PLAYLISTS && desplazamientoPl < 300) {
    const respuesta = await fetch({
      url: `${URL_API_SPOTIFY}/me/playlists?limit=50&offset=${desplazamientoPl}`,
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token }
    })

    if (respuesta.status === 401 || respuesta.status === 403) {
      throw new ErrorControl('Missing playlist-read-private scope', 'SIN_PERMISO')
    }
    if (respuesta.status >= 400 || !respuesta.body) break

    const datos = typeof respuesta.body === 'string' ? JSON.parse(respuesta.body) : respuesta.body
    const items = (datos && datos.items) || []

    for (const pl of items) {
      if (!pl) {
        nulosOficiales++
        continue
      }
      if (!pl.uri) continue
      const cantidadPistas = pl.tracks && typeof pl.tracks.total === 'number' ? pl.tracks.total : null
      const total = cantidadPistas !== null
        ? (cantidadPistas === 1 ? '1 track' : `${cantidadPistas} tracks`)
        : 'Playlist'
      playlists.push({
        id: pl.id,
        tipo: 'playlist',
        uri: pl.uri,
        nombre: (pl.name || 'Untitled').substring(0, 36),
        detalle: total
      })
      if (playlists.length >= MAX_PLAYLISTS) break
    }

    if (!datos.next || items.length === 0) break
    desplazamientoPl += items.length
  }

  if (nulosOficiales > 0 && playlists.length < MAX_PLAYLISTS) {
    playlists.push({
      id: 'AVISO_SPOTIFY',
      tipo: 'aviso',
      uri: '',
      nombre: `${nulosOficiales} Spotify mixes hidden`,
      detalle: 'Spotify restricts official mixes in API'
    })
  }

  // 2) Sección Álbumes: recorre /me/albums, agrupa por Artista (A-Z) y ordena álbumes del más nuevo al más viejo
  const mapaArtistas = {}
  let totalAlbumes = 0
  let desplazamientoAlb = 0
  while (totalAlbumes < MAX_ALBUMES && desplazamientoAlb < 250) {
    try {
      const respAlbumes = await fetch({
        url: `${URL_API_SPOTIFY}/me/albums?limit=50&offset=${desplazamientoAlb}`,
        method: 'GET',
        headers: { Authorization: 'Bearer ' + token }
      })
      if (respAlbumes.status !== 200 || !respAlbumes.body) break
      const datosAlb = typeof respAlbumes.body === 'string' ? JSON.parse(respAlbumes.body) : respAlbumes.body
      const itemsAlb = (datosAlb && datosAlb.items) || []
      for (const entrada of itemsAlb) {
        const alb = entrada && entrada.album
        if (!alb || !alb.uri) continue
        const nombreArtista = ((alb.artists && alb.artists[0] && alb.artists[0].name) || 'Various Artists').substring(0, 34)
        const clave = nombreArtista.toLowerCase()

        if (!mapaArtistas[clave]) {
          mapaArtistas[clave] = { nombre: nombreArtista, albumes: [] }
        }

        if (alb.id) {
          registrarUrlsImagenes(alb.id, alb)
        }

        const fechaOrden = normalizarFechaSalida(alb.release_date)
        const anio = alb.release_date ? alb.release_date.substring(0, 4) : ''
        const numPistas = alb.total_tracks
        const pistas = numPistas ? (numPistas === 1 ? '1 track' : `${numPistas} tracks`) : 'Album'
        const detalleAlbum = anio ? `${anio} · ${pistas}` : pistas

        mapaArtistas[clave].albumes.push({
          id: alb.id,
          tipo: 'album',
          uri: alb.uri,
          nombre: (alb.name || 'Album').substring(0, 36),
          detalle: detalleAlbum.substring(0, 34),
          fechaSalida: normalizarFechaSalida(alb.release_date)
        })
        totalAlbumes++
        if (totalAlbumes >= MAX_ALBUMES) break
      }
      if (!datosAlb.next || itemsAlb.length === 0) break
      desplazamientoAlb += itemsAlb.length
    } catch (e) {
      break
    }
  }

  const artistasAlbumes = Object.keys(mapaArtistas)
    .sort()
    .map((clave) => {
      const grupo = mapaArtistas[clave]
      // Ordena los álbumes por fecha de lanzamiento descendente (del más nuevo al más viejo)
      grupo.albumes.sort((a, b) => {
        if (b.fechaSalida !== a.fechaSalida) {
          return b.fechaSalida > a.fechaSalida ? 1 : -1
        }
        return a.nombre.localeCompare(b.nombre)
      })
      return {
        nombre: grupo.nombre,
        albumes: grupo.albumes.map(({ fechaSalida, ...resto }) => resto)
      }
    })

  return { playlists, artistasAlbumes, totalAlbumes }
}

// Inicia una playlist por context_uri o las canciones de "Liked Songs" (user-library-read)
async function reproducirSeleccionPlaylist({ tipo, uri }) {
  if (tipo === 'me_gusta') {
    const token = await obtenerTokenAcceso()
    const pistas = await cargarPistasMeGusta(token, MAX_PISTAS_COLA)
    if (!pistas.length) {
      throw new ErrorControl('No liked songs or missing scope', 'SIN_PERMISO')
    }
    pistasSesionManual = pistas
    await reproducirContextoOUris({ uris: pistas.map((p) => p.uri).slice(0, 100) })
    return
  }

  if (!uri) throw new ErrorControl('Invalid playlist')
  pistasSesionManual = []
  await reproducirContextoOUris({ context_uri: uri })
}

AppSideService(
  BaseSideService({
    onInit() {
      obtenerTokenAcceso().catch(() => {})
    },

    onRequest(solicitud, responder) {
      if (solicitud.method === 'OBTENER_CANCION_ACTUAL') {
        obtenerCancionActual()
          .then((cancion) => {
            responder(null, { ok: true, cancion })
            if (cancion && cancion.idCaratula && cancion.idCaratula !== ultimoIdActual) {
              ultimoIdActual = cancion.idCaratula
              setTimeout(() => this.precargarSiguiente(), 4000)
            }
          })
          .catch((error) => responder(null, { ok: false, error: String(error.message || error) }))
        return
      }

      if (solicitud.method === 'ENVIAR_CARATULA') {
        // Pasa al frente de la cola sin cancelar las carátulas de biblioteca pendientes
        this.enviarCaratulaFondo(solicitud.params.idCaratula, 'caratula')
          .then((nombre) => responder(null, { ok: true, nombre }))
          .catch((error) => responder(null, { ok: false, error: String(error.message || error) }))
        return
      }

      if (solicitud.method === 'SOLICITAR_CARATULAS_ALBUMES') {
        const idsAlbumes = (solicitud.params && solicitud.params.idsAlbumes) || []
        responder(null, { ok: true })
        this.encolarCaratulasLibreria(idsAlbumes)
        return
      }

      if (solicitud.method === 'CONTROL') {
        controlarReproduccion(solicitud.params.accion)
          .then(() => responder(null, { ok: true }))
          .catch((error) => responder(null, {
            ok: false,
            codigo: error.codigo || 'ERROR_SPOTIFY',
            error: String(error.message || error)
          }))
        return
      }

      if (solicitud.method === 'OBTENER_COLA') {
        obtenerColaReproduccion()
          .then((cola) => responder(null, { ok: true, cola }))
          .catch((error) => responder(null, { ok: false, error: String(error.message || error) }))
        return
      }

      if (solicitud.method === 'REPRODUCIR_PISTA_COLA') {
        reproducirPistaDeCola(solicitud.params)
          .then(() => responder(null, { ok: true }))
          .catch((error) => responder(null, { ok: false, error: String(error.message || error) }))
        return
      }

      if (solicitud.method === 'OBTENER_PLAYLISTS') {
        obtenerPlaylistsUsuario()
          .then((biblioteca) => responder(null, { ok: true, ...biblioteca }))
          .catch((error) => responder(null, { ok: false, error: String(error.message || error) }))
        return
      }

      if (solicitud.method === 'REPRODUCIR_PLAYLIST') {
        reproducirSeleccionPlaylist(solicitud.params)
          .then(() => responder(null, { ok: true }))
          .catch((error) => responder(null, { ok: false, error: String(error.message || error) }))
      }
    },

    // Envía cada log de imagen en tiempo real al reloj para verlo al instante en Device logs
    logImg(msg) {
      console.log(msg)
      try {
        this.call({ tipo: 'IMG_LOG', msg })
      } catch (e) {}
    },

    // Descarga siguiendo la plantilla oficial Zepp OS 3.0 (zeus-cli/template/os3.0/app/download):
    // 1) this.download(url, { headers: {}, timeout: 60000, filePath: `${Date.now()}.png` })
    // 2) convertLib.convert({ filePath: data.filePath, targetFilePath: data.filePath })
    descargarUnoOficial(url, nombreUnico, etiqueta) {
      let tareaActiva = null
      return conTimeout(
        new Promise((resolver, rechazar) => {
          const tarea = tareaActiva = this.download(url, {
            headers: {},
            timeout: 60000,
            filePath: nombreUnico
          })
          if (!tarea) {
            rechazar(new Error('download returned null'))
            return
          }
          tarea.onSuccess = (datos) => {
            const codigo = datos && datos.statusCode
            if (codigo && codigo >= 400) {
              rechazar(new Error(`HTTP ${codigo}`))
              return
            }
            resolver(datos || {})
          }
          tarea.onFail = (e) => rechazar(new Error(`dlFail ${JSON.stringify(e)}`))
        }),
        15000,
        `download(${etiqueta})`
      ).catch((e) => {
        try { if (tareaActiva && tareaActiva.cancel) tareaActiva.cancel() } catch (x) {}
        throw e
      })
    },

    async descargarYConvertirSpotify(infoUrl, tamano, prefijo, id) {
      const candidatos = construirCandidatosDesdeSpotify(infoUrl, tamano)
      if (!candidatos.length) throw new Error('No Spotify image URL available')

      const idCorto = String(id).slice(-8)
      let ultimoError = null

      for (let i = 0; i < candidatos.length; i++) {
        const cand = candidatos[i]
        // Nombre único basado en timestamp (exactamente como fileNameStamp() de la plantilla oficial)
        const nombreUnico = `${Date.now()}${i}.${cand.ext}`
        this.logImg(`[IMG-SIDE] 1. Start ${cand.etiqueta} (${idCorto}) file=${nombreUnico}`)

        try {
          const datosDescarga = await this.descargarUnoOficial(cand.url, nombreUnico, cand.etiqueta)
          const rutaDescargada = datosDescarga.filePath || datosDescarga.tempFilePath || ('data://download/' + nombreUnico)
          this.logImg(`[IMG-SIDE] 2. Downloaded (${cand.etiqueta}) -> ${rutaDescargada}`)

          // Conversión in-place igual que image-convert-module.js oficial
          const resultado = await conTimeout(
            convertLib.convert({
              filePath: rutaDescargada,
              targetFilePath: rutaDescargada
            }),
            8000,
            `convert(${cand.etiqueta})`
          )

          const tamConvertido = resultado && resultado.options && resultado.options.size
          const finalPath = (resultado && resultado.targetFilePath) || rutaDescargada
          if (typeof tamConvertido === 'number' && tamConvertido < 64) {
            throw new Error(`Invalid converted size=${tamConvertido}`)
          }

          this.logImg(`[IMG-SIDE] 3. Converted OK (${cand.etiqueta}) size=${tamConvertido} -> ${finalPath}`)
          return finalPath
        } catch (errIntento) {
          ultimoError = errIntento
          this.logImg(`[IMG-SIDE] Fail ${cand.etiqueta}: ${errIntento.message || errIntento}`)
          await esperar(250)
        }
      }

      // Prueba diagnóstica única contra el PNG oficial de Zepp (confirma si el downloader de Zepp App funciona)
      try {
        const testDatos = await this.descargarUnoOficial(
          'https://docs.zepp.com/zh-cn/img/logo.png',
          `${Date.now()}9.png`,
          'zepp_logo_test'
        )
        this.logImg(`[IMG-SIDE] TEST zepp_logo OK -> ${testDatos.filePath || testDatos.tempFilePath}`)
      } catch (errTest) {
        this.logImg(`[IMG-SIDE] TEST zepp_logo FAIL -> ${errTest.message || errTest}`)
      }

      throw ultimoError || new Error('All Spotify image methods failed')
    },

    enviarArchivoConTimeout(rutaConvertida, metadatos) {
      const idCorto = String(metadatos.idAlbum || metadatos.idCaratula || '').slice(-8)
      this.logImg(`[IMG-SIDE] 4. Sending BLE (${metadatos.tipo} ${idCorto})`)
      const archivo = this.sendFile(rutaConvertida, metadatos)
      return new Promise((resolver) => {
        if (!archivo || !archivo.on) {
          this.logImg(`[IMG-SIDE] sendFile without emitter (${idCorto})`)
          return resolver()
        }
        const limite = setTimeout(() => {
          this.logImg(`[IMG-SIDE] BLE send timeout 10s (${idCorto})`)
          resolver()
        }, 10000)
        archivo.on('change', (evento) => {
          const estado = evento && evento.data && evento.data.readyState
          this.logImg(`[IMG-SIDE] BLE state (${idCorto}): ${estado}`)
          if (estado === 'transferred' || estado === 'error' || estado === 'canceled') {
            clearTimeout(limite)
            resolver()
          }
        })
      })
    },

    // Ejecuta una única tarea de red + conversión + BLE a la vez (deduplicando también la tarea activa)
    encolarTareaUnica(tareaNueva, prioritaria = false) {
      if (tareaImagenActiva && tareaImagenActiva.llave === tareaNueva.llave) {
        return tareaImagenActiva.promesa
      }
      const existente = colaTareasImagen.find((t) => t.llave === tareaNueva.llave)
      if (existente) {
        if (prioritaria) {
          colaTareasImagen = [existente, ...colaTareasImagen.filter((t) => t.llave !== tareaNueva.llave)]
        }
        return existente.promesa
      }

      let resolverExt, rechazarExt
      const promesa = new Promise((resolver, rechazar) => {
        resolverExt = resolver
        rechazarExt = rechazar
      })
      const envoltorio = { ...tareaNueva, promesa, resolver: resolverExt, rechazar: rechazarExt }
      if (prioritaria) {
        colaTareasImagen.unshift(envoltorio)
      } else {
        colaTareasImagen.push(envoltorio)
      }
      this.drenarColaTareasImagen()
      return promesa
    },

    async drenarColaTareasImagen() {
      if (procesandoColaImagen) return
      procesandoColaImagen = true
      while (colaTareasImagen.length > 0) {
        const actual = colaTareasImagen.shift()
        tareaImagenActiva = actual
        try {
          const res = await actual.ejecutar()
          actual.resolver(res)
        } catch (err) {
          actual.rechazar(err)
        } finally {
          tareaImagenActiva = null
        }
        if (colaTareasImagen.length > 0) {
          // Pausa entre descargas para evitar bloqueos -32501 en el teléfono
          await esperar(300)
        }
      }
      procesandoColaImagen = false
    },

    // 1) Carátula de fondo de Reproducción (233x233 px, prioridad máxima)
    enviarCaratulaFondo(idCaratula, tipo = 'caratula') {
      const esPrioritaria = tipo === 'caratula'
      return this.encolarTareaUnica({
        llave: `${tipo}:${idCaratula}`,
        categoria: tipo,
        ejecutar: async () => {
          let rutaConvertida = convertidasFondo[idCaratula]
          if (!rutaConvertida) {
            const infoUrl = await asegurarUrlCaratulaAlbum(idCaratula)
            if (!infoUrl) throw new Error('Unknown Spotify album cover URL')
            rutaConvertida = await this.descargarYConvertirSpotify(infoUrl, TAM_CARATULA_FONDO, 'bg', idCaratula)
            convertidasFondo[idCaratula] = rutaConvertida
          } else {
            this.logImg(`[IMG-SIDE] Phone cache hit (bg ${String(idCaratula).slice(-8)})`)
          }
          await this.enviarArchivoConTimeout(rutaConvertida, { tipo, idCaratula })
          return rutaConvertida
        }
      }, esPrioritaria)
    },

    // 2) Carátulas de Álbumes del artista desplegado en Biblioteca (56x56 px, en serie)
    encolarCaratulasLibreria(idsAlbumes) {
      colaTareasImagen = colaTareasImagen.filter((t) => t.categoria !== 'lib')
      const unicos = Array.from(new Set(idsAlbumes.filter(Boolean))).slice(0, 12)
      for (const idAlbum of unicos) {
        this.encolarTareaUnica({
          llave: `lib:${idAlbum}`,
          categoria: 'lib',
          ejecutar: async () => {
            let rutaConvertida = convertidasLib[idAlbum]
            if (!rutaConvertida) {
              const infoUrl = await asegurarUrlCaratulaAlbum(idAlbum)
              if (!infoUrl) throw new Error('No URL for album ' + idAlbum)
              rutaConvertida = await this.descargarYConvertirSpotify(infoUrl, TAM_CARATULA_LIB, 'lb', idAlbum)
              convertidasLib[idAlbum] = rutaConvertida
            } else {
              this.logImg(`[IMG-SIDE] Phone cache hit (lb ${String(idAlbum).slice(-8)})`)
            }
            await this.enviarArchivoConTimeout(rutaConvertida, {
              tipo: 'caratula_album_lib',
              idAlbum
            })
            return rutaConvertida
          }
        }, false).catch((e) => this.logImg(`[IMG-SIDE] Lib error (${String(idAlbum).slice(-8)}): ${e.message || e}`))
      }
    },

    async precargarSiguiente() {
      if (procesandoColaImagen || colaTareasImagen.length > 0) return
      try {
        const idSiguiente = await obtenerSiguienteCaratula()
        if (idSiguiente && idSiguiente !== ultimoIdActual) {
          await this.enviarCaratulaFondo(idSiguiente, 'precarga')
        }
      } catch (error) {}
    },

    onRun() { },
    onDestroy() { }
  })
)
