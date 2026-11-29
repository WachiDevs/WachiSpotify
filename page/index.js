import { createWidget, redraw, widget, align, prop, text_style } from '@zos/ui'
import { getDeviceInfo } from '@zos/device'
import { setPageBrightTime } from '@zos/display'
import { showToast, onGesture, offGesture, GESTURE_UP, GESTURE_DOWN } from '@zos/interaction'
import { push } from '@zos/router'
import { BasePage } from '@zeppos/zml/base-page'
import { formatearTiempo, recortarTexto } from '../utils/formato'
import { vibrarSuave } from '../utils/vibracion'
import {
  buscarCaratulaFondo,
  buscarCaratulaAlbumLib,
  suscribirArchivos
} from '../utils/archivos'

const { width: ANCHO } = getDeviceInfo()

// Diseño para 466 x 466 (pantalla redonda AMOLED con arco de progreso en el bisel)
const ALTO = ANCHO
const MARGEN_ARCO = 6
const GROSOR_ARCO = 10
const DIAMETRO_ARCO = ANCHO - MARGEN_ARCO * 2
const RADIO_ARCO = Math.floor(DIAMETRO_ARCO / 2 - GROSOR_ARCO / 2)
const ANGULO_INICIO = -90 // 12 en punto

const TAM_BOTON = 76
const SEPARACION_BOTONES = 20
const Y_BOTONES = 312

const INTERVALO_ARRANQUE_MS = 1200 // sondeo rápido mientras despierta el Side Service
const INTERVALO_NORMAL_MS = 3000   // sondeo estable una vez conectado
const TIMEOUT_SOLICITUD_MS = 2400

Page(
  BasePage({
    state: {
      cancion: null,
      marcaTiempoLocal: 0,
      enviandoControl: false,
      consultandoTelefono: false,
      sincronizadoInicial: false,
      idCaratulaActual: '',
      temporizadorSondeo: null,
      temporizadorProgreso: null,
      desuscribirArchivos: null,
      destruida: false,
      w: {}
    },

    build() {
      this.state.destruida = false
      setPageBrightTime({ brightTime: 60000 })
      this.crearInterfaz()
      this.registrarGestos()
      this.suscribirCaratulaDeFondo()
      this.programarSiguienteSondeo(0)
      this.state.temporizadorProgreso = setInterval(() => this.actualizarProgreso(), 1000)
    },

    suscribirCaratulaDeFondo() {
      this.state.desuscribirArchivos = suscribirArchivos((params, ruta) => {
        if (this.state.destruida) return
        const idRecibido = params.idCaratula || params.idAlbum || ''
        if (idRecibido !== this.state.idCaratulaActual) return

        if (params.tipo === 'caratula' || params.tipo === 'precarga') {
          this.actualizarImagenFondo(ruta)
        } else if (params.tipo === 'caratula_album_lib' && !buscarCaratulaFondo(idRecibido)) {
          // Si llegó primero la miniatura de biblioteca, úsala como vista previa inmediata
          this.actualizarImagenFondo(ruta)
        }
      })
    },

    actualizarImagenFondo(ruta) {
      if (!this.state.w.caratula || !ruta) return
      const ok = this.state.w.caratula.setProperty(prop.SRC, ruta)
      console.log(`[IMG-WATCH] Player bg SRC=${ruta} applied=${ok}`)
      if (typeof redraw === 'function') redraw()
    },

    // ---------------- Interfaz ----------------
    crearInterfaz() {
      const w = this.state.w

      // 1) Fondo: carátula escalada a 466 x 466 + velo oscuro para legibilidad
      w.caratula = createWidget(widget.IMG, {
        x: 0, y: 0, w: ANCHO, h: ALTO, auto_scale: true, src: 'bg_empty.png'
      })
      createWidget(widget.IMG, {
        x: 0, y: 0, w: ANCHO, h: ALTO, auto_scale: true, src: 'velo_oscuro.png'
      })

      // 2) Anillo de progreso circular alrededor del bisel de 466 x 466 px
      createWidget(widget.ARC, {
        x: MARGEN_ARCO, y: MARGEN_ARCO, w: DIAMETRO_ARCO, h: DIAMETRO_ARCO,
        radius: RADIO_ARCO, line_width: GROSOR_ARCO,
        start_angle: ANGULO_INICIO, end_angle: ANGULO_INICIO + 360,
        color: 0x2c2c2c
      })
      w.arcoProgreso = createWidget(widget.ARC, {
        x: MARGEN_ARCO, y: MARGEN_ARCO, w: DIAMETRO_ARCO, h: DIAMETRO_ARCO,
        radius: RADIO_ARCO, line_width: GROSOR_ARCO,
        start_angle: ANGULO_INICIO, end_angle: ANGULO_INICIO + 1,
        color: 0x1ed760
      })

      // 3) Botón superior: Library (Playlists y Albums)
      const anchoPildora = 160
      createWidget(widget.BUTTON, {
        x: (ANCHO - anchoPildora) / 2, y: 30, w: anchoPildora, h: 38, radius: 19,
        normal_color: 0x242424, press_color: 0x3d3d3d,
        text: 'Library', text_size: 21, color: 0xe0e0e0,
        click_func: () => this.irAPagina('page/playlists')
      })

      // 4) Información central amplia
      w.titulo = createWidget(widget.TEXT, {
        x: 46, y: 80, w: ANCHO - 92, h: 100,
        text: 'Connecting…', text_size: 38, color: 0xffffff,
        align_h: align.CENTER_H, align_v: align.CENTER_V, text_style: text_style.WRAP
      })

      w.artista = createWidget(widget.TEXT, {
        x: 38, y: 184, w: ANCHO - 76, h: 42,
        text: '', text_size: 30, color: 0x1ed760,
        align_h: align.CENTER_H, align_v: align.CENTER_V, text_style: text_style.ELLIPSIS
      })

      w.album = createWidget(widget.TEXT, {
        x: 46, y: 228, w: ANCHO - 92, h: 34,
        text: 'Syncing with Spotify…', text_size: 24, color: 0xcccccc,
        align_h: align.CENTER_H, align_v: align.CENTER_V, text_style: text_style.ELLIPSIS
      })

      w.tiempo = createWidget(widget.TEXT, {
        x: 80, y: 268, w: ANCHO - 160, h: 32,
        text: '0:00 / 0:00', text_size: 23, color: 0xeeeeee,
        align_h: align.CENTER_H, align_v: align.CENTER_V
      })

      // 5) Controles de reproducción con respuesta háptica
      const crearBoton = (indice, texto, color, accion) => createWidget(widget.BUTTON, {
        x: ANCHO / 2 - TAM_BOTON / 2 + indice * (TAM_BOTON + SEPARACION_BOTONES),
        y: Y_BOTONES, w: TAM_BOTON, h: TAM_BOTON, radius: TAM_BOTON / 2,
        normal_color: color, press_color: 0x555555,
        text: texto, text_size: 32, click_func: accion
      })
      crearBoton(-1, '<<', 0x333333, () => {
        vibrarSuave()
        this.enviarControl('ANTERIOR')
      })
      w.botonPlay = crearBoton(0, '>', 0x1db954, () => {
        vibrarSuave()
        this.alternarReproduccion()
      })
      crearBoton(1, '>>', 0x333333, () => {
        vibrarSuave()
        this.enviarControl('SIGUIENTE')
      })

      // 6) Acceso inferior a la Cola (también se abre deslizando hacia abajo)
      createWidget(widget.BUTTON, {
        x: (ANCHO - anchoPildora) / 2, y: 400, w: anchoPildora, h: 36, radius: 18,
        normal_color: 0x242424, press_color: 0x3d3d3d,
        text: 'Up Next', text_size: 20, color: 0xcccccc,
        click_func: () => this.irAPagina('page/cola')
      })
    },

    registrarGestos() {
      onGesture({
        callback: (evento) => {
          if (evento === GESTURE_UP) {
            this.irAPagina('page/cola')
            return true
          }
          if (evento === GESTURE_DOWN) {
            this.irAPagina('page/playlists')
            return true
          }
          return false
        }
      })
    },

    irAPagina(url) {
      vibrarSuave()
      push({ url })
    },

    // ---------------- Controles ----------------
    alternarReproduccion() {
      const reproduciendo = !!(this.state.cancion && this.state.cancion.reproduciendo)
      if (this.state.cancion) {
        this.actualizarProgreso()
        this.state.cancion.progresoMs = this.calcularProgreso()
        this.state.marcaTiempoLocal = Date.now()
        this.state.cancion.reproduciendo = !reproduciendo
        this.state.w.botonPlay.setProperty(prop.TEXT, reproduciendo ? '>' : '||')
      } else {
        this.state.w.album.setProperty(prop.TEXT, 'Starting on phone…')
      }
      this.enviarControl(reproduciendo ? 'PAUSAR' : 'REPRODUCIR')
    },

    enviarControl(accion) {
      if (this.state.enviandoControl) return
      this.state.enviandoControl = true
      this.request({ method: 'CONTROL', params: { accion } })
        .then((respuesta) => {
          if (respuesta && !respuesta.ok) {
            this.state.w.album.setProperty(prop.TEXT, recortarTexto(respuesta.error, 40))
            if (respuesta.codigo === 'SIN_DISPOSITIVO') {
              showToast({ content: respuesta.error })
            }
          }
        })
        .catch(() => {})
        .finally(() => {
          this.state.enviandoControl = false
          this.programarSiguienteSondeo(800)
        })
    },

    // ---------------- Sondeo adaptativo sin bloqueos ----------------
    programarSiguienteSondeo(demoraMs) {
      if (this.state.destruida) return
      if (this.state.temporizadorSondeo) {
        clearTimeout(this.state.temporizadorSondeo)
      }
      this.state.temporizadorSondeo = setTimeout(() => {
        this.consultarTelefono()
      }, demoraMs)
    },

    consultarTelefono() {
      if (this.state.destruida) return
      if (this.state.consultandoTelefono) {
        this.programarSiguienteSondeo(INTERVALO_ARRANQUE_MS)
        return
      }

      this.state.consultandoTelefono = true
      let liberado = false
      const liberar = () => {
        if (liberado) return
        liberado = true
        this.state.consultandoTelefono = false
      }

      // Si el primer mensaje BLE se pierde mientras Zepp App despierta el Side Service,
      // libera el bloqueo rápido para volver a consultar enseguida.
      const guardiaTimeout = setTimeout(() => {
        liberar()
        if (!this.state.sincronizadoInicial) {
          this.programarSiguienteSondeo(400)
        }
      }, TIMEOUT_SOLICITUD_MS)

      this.request({ method: 'OBTENER_CANCION_ACTUAL' })
        .then((respuesta) => {
          clearTimeout(guardiaTimeout)
          liberar()
          if (this.state.destruida) return

          if (respuesta && respuesta.ok) {
            this.state.sincronizadoInicial = true
            if (respuesta.cancion) {
              this.mostrarCancion(respuesta.cancion)
            } else {
              this.state.cancion = null
              this.state.w.titulo.setProperty(prop.TEXT, 'Nothing playing')
              this.state.w.artista.setProperty(prop.TEXT, '')
              this.state.w.botonPlay.setProperty(prop.TEXT, '>')
              this.state.w.album.setProperty(prop.TEXT, 'Tap > or open Library')
            }
          } else if (respuesta && !respuesta.ok) {
            this.state.w.album.setProperty(prop.TEXT, recortarTexto(respuesta.error, 40))
          }

          const proximoIntervalo = this.state.sincronizadoInicial
            ? INTERVALO_NORMAL_MS
            : INTERVALO_ARRANQUE_MS
          this.programarSiguienteSondeo(proximoIntervalo)
        })
        .catch(() => {
          clearTimeout(guardiaTimeout)
          liberar()
          const proximoIntervalo = this.state.sincronizadoInicial
            ? INTERVALO_NORMAL_MS
            : INTERVALO_ARRANQUE_MS
          this.programarSiguienteSondeo(proximoIntervalo)
        })
    },

    // ---------------- Render ----------------
    mostrarCancion(cancion) {
      const w = this.state.w
      this.state.cancion = cancion
      this.state.marcaTiempoLocal = Date.now()

      w.titulo.setProperty(prop.TEXT, recortarTexto(cancion.titulo, 45) || 'Nothing playing')
      w.artista.setProperty(prop.TEXT, recortarTexto(cancion.artista, 40))
      w.album.setProperty(prop.TEXT, recortarTexto(cancion.album, 40))
      w.botonPlay.setProperty(prop.TEXT, cancion.reproduciendo ? '||' : '>')

      if (cancion.idCaratula && cancion.idCaratula !== this.state.idCaratulaActual) {
        this.state.idCaratulaActual = cancion.idCaratula
        const rutaEnCache = buscarCaratulaFondo(cancion.idCaratula)
        if (rutaEnCache) {
          console.log(`[IMG-WATCH] Player cache hit (${cancion.idCaratula}): ${rutaEnCache}`)
          this.actualizarImagenFondo(rutaEnCache)
        } else {
          const vistaPrevia = buscarCaratulaAlbumLib(cancion.idCaratula)
          this.actualizarImagenFondo(vistaPrevia || 'bg_empty.png')
          console.log(`[IMG-WATCH] Requesting cover from Spotify (${cancion.idCaratula})`)
          this.request({ method: 'ENVIAR_CARATULA', params: { idCaratula: cancion.idCaratula } })
            .then((r) => {
              if (r && !r.ok) {
                console.log('[IMG-WATCH] Cover request failed: ' + r.error)
                this.state.idCaratulaActual = ''
              }
            })
            .catch((error) => {
              console.log('[IMG-WATCH] Cover RPC error: ' + error)
              this.state.idCaratulaActual = ''
            })
        }
      }
      this.actualizarProgreso()
    },

    calcularProgreso() {
      const cancion = this.state.cancion
      let progreso = cancion.progresoMs
      if (cancion.reproduciendo) progreso += Date.now() - this.state.marcaTiempoLocal
      return Math.min(progreso, cancion.duracionMs)
    },

    actualizarProgreso() {
      const cancion = this.state.cancion
      if (!cancion || !cancion.duracionMs) return
      const progreso = this.calcularProgreso()
      const grados = Math.max(1, Math.round((progreso / cancion.duracionMs) * 360))

      this.state.w.arcoProgreso.setProperty(prop.MORE, {
        x: MARGEN_ARCO, y: MARGEN_ARCO, w: DIAMETRO_ARCO, h: DIAMETRO_ARCO,
        radius: RADIO_ARCO, line_width: GROSOR_ARCO,
        start_angle: ANGULO_INICIO, end_angle: ANGULO_INICIO + grados,
        color: 0x1ed760
      })
      this.state.w.tiempo.setProperty(
        prop.TEXT,
        `${formatearTiempo(progreso)} / ${formatearTiempo(cancion.duracionMs)}`
      )
    },

    onDestroy() {
      this.state.destruida = true
      offGesture()
      if (this.state.desuscribirArchivos) this.state.desuscribirArchivos()
      if (this.state.temporizadorSondeo) clearTimeout(this.state.temporizadorSondeo)
      if (this.state.temporizadorProgreso) clearInterval(this.state.temporizadorProgreso)
    }
  })
)
