import { createWidget, deleteWidget, redraw, widget, align, prop, text_style } from '@zos/ui'
import { getDeviceInfo } from '@zos/device'
import { setPageBrightTime } from '@zos/display'
import { showToast, onGesture, offGesture, GESTURE_RIGHT } from '@zos/interaction'
import { back } from '@zos/router'
import { BasePage } from '@zeppos/zml/base-page'
import { recortarTexto } from '../utils/formato'
import { vibrarSuave } from '../utils/vibracion'
import {
  buscarCaratulaAlbumLib,
  obtenerAvatarInicial,
  suscribirArchivos
} from '../utils/archivos'

const { width: ANCHO, height: ALTO_INFO } = getDeviceInfo()
const ALTO = ALTO_INFO || ANCHO

// Geometría optimizada para pantalla circular 466 x 466 px
const MARGEN_X = 34
const ANCHO_LISTA = ANCHO - MARGEN_X * 2
const Y_CONTENIDO = 104
const ALTO_CONTENIDO = ALTO - Y_CONTENIDO
const ALTO_FILA = 78
const ESPACIO_FILA = 8
const TAM_ICONO = 56

// Segmented Control (Dock de pestañas Playlists | Albums)
const ANCHO_DOCK = 296
const ALTO_DOCK = 46
const X_DOCK = Math.floor((ANCHO - ANCHO_DOCK) / 2)
const Y_DOCK = 48
const PAD_DOCK = 4
const ANCHO_PESTANA = Math.floor((ANCHO_DOCK - PAD_DOCK * 3) / 2)
const ALTO_PESTANA = ALTO_DOCK - PAD_DOCK * 2
const Y_PESTANAS = Y_DOCK + PAD_DOCK

const COLOR_ACTIVO_BG = 0x1ed760
const COLOR_ACTIVO_PRESS = 0x18b34f
const COLOR_ACTIVO_TXT = 0x0b0f0c
const COLOR_INACTIVO_BG = 0x141618
const COLOR_INACTIVO_PRESS = 0x25282c
const COLOR_INACTIVO_TXT = 0xa0a6ad

// Tonos alternados sutiles para distinguir filas consecutivas
const COLOR_FILA_OSCURA = 0x141619
const COLOR_FILA_CLARA = 0x1e2126

function obtenerPlantillasScrollList() {
  const xTexto = 14 + TAM_ICONO + 14
  const anchoTexto = ANCHO_LISTA - xTexto - 16

  const crearPlantilla = (typeId, colorFondo, colorTitulo, colorSubtitulo) => ({
    type_id: typeId,
    item_height: ALTO_FILA,
    item_bg_color: colorFondo,
    item_bg_radius: 22,
    image_view: [{ x: 14, y: 11, w: TAM_ICONO, h: TAM_ICONO, key: 'icono' }],
    image_view_count: 1,
    text_view: [
      {
        x: xTexto, y: 11, w: anchoTexto, h: 31,
        key: 'titulo', color: colorTitulo, text_size: 22
      },
      {
        x: xTexto, y: 44, w: anchoTexto, h: 24,
        key: 'subtitulo', color: colorSubtitulo, text_size: 18
      }
    ],
    text_view_count: 2
  })

  return [
    // Tipo 1: Liked Songs (destacado en verde bosque)
    crearPlantilla(1, 0x133822, 0x1ed760, 0xcbe8d6),
    // Tipo 2: Tarjeta oscura
    crearPlantilla(2, COLOR_FILA_OSCURA, 0xffffff, 0x9aa0a6),
    // Tipo 3: Tarjeta carbón alternada
    crearPlantilla(3, COLOR_FILA_CLARA, 0xffffff, 0xb0b6bc)
  ]
}

Page(
  BasePage({
    state: {
      seccionActiva: 'playlists', // 'playlists' | 'albumes'
      artistaAbierto: null,       // { nombre, albumes } cuando se despliegan los álbumes de un artista
      textoPestanaPlaylists: 'Playlists',
      textoPestanaAlbumes: 'Albums',
      playlists: [],
      artistasAlbumes: [],
      elementosVisibles: [],
      widgetsCaratulaAlbum: {},
      cargado: false,
      iniciando: false,
      desuscribirArchivos: null,
      w: {}
    },

    build() {
      setPageBrightTime({ brightTime: 60000 })
      this.crearEncabezadoYPestanas()
      this.registrarGestoAtras()
      this.suscribirCaratulasAlbumes()
      this.cargarBiblioteca()
    },

    // Cuando llega la carátula de un álbum por BLE, actualiza su widget.IMG con prop.SRC
    suscribirCaratulasAlbumes() {
      this.state.desuscribirArchivos = suscribirArchivos((params, ruta) => {
        const idRecibido = params.idAlbum || params.idCaratula || ''
        if (!idRecibido || !ruta) return
        if (params.tipo !== 'caratula_album_lib' && params.tipo !== 'caratula') return

        const infoImg = this.state.widgetsCaratulaAlbum[idRecibido]
        if (!infoImg || !infoImg.widget) return

        const ok = infoImg.widget.setProperty(prop.SRC, ruta)
        console.log(`[IMG-WATCH] Library album SRC=${ruta} (${idRecibido}) applied=${ok}`)
        if (typeof redraw === 'function') redraw()
      })
    },

    registrarGestoAtras() {
      onGesture({
        callback: (evento) => {
          if (evento === GESTURE_RIGHT && this.state.seccionActiva === 'albumes' && this.state.artistaAbierto) {
            vibrarSuave()
            this.state.artistaAbierto = null
            this.mostrarSeccionActual()
            return true
          }
          return false
        }
      })
    },

    crearEncabezadoYPestanas() {
      const w = this.state.w

      w.subtituloSuperior = createWidget(widget.TEXT, {
        x: 70, y: 14, w: ANCHO - 140, h: 28,
        text: 'LIBRARY', text_size: 18, color: 0x8e949b,
        align_h: align.CENTER_H, align_v: align.CENTER_V
      })

      // Segmented Control: borde exterior + contenedor interior
      createWidget(widget.FILL_RECT, {
        x: X_DOCK, y: Y_DOCK, w: ANCHO_DOCK, h: ALTO_DOCK,
        radius: ALTO_DOCK / 2, color: 0x2a2e33
      })
      createWidget(widget.FILL_RECT, {
        x: X_DOCK + 2, y: Y_DOCK + 2, w: ANCHO_DOCK - 4, h: ALTO_DOCK - 4,
        radius: (ALTO_DOCK - 4) / 2, color: COLOR_INACTIVO_BG
      })

      // Tab izquierda: Playlists
      w.pestanaPlaylists = createWidget(widget.BUTTON, {
        x: X_DOCK + PAD_DOCK,
        y: Y_PESTANAS,
        w: ANCHO_PESTANA,
        h: ALTO_PESTANA,
        radius: ALTO_PESTANA / 2,
        normal_color: COLOR_ACTIVO_BG,
        press_color: COLOR_ACTIVO_PRESS,
        text: 'Playlists',
        text_size: 19,
        color: COLOR_ACTIVO_TXT,
        click_func: () => this.cambiarSeccion('playlists')
      })

      // Tab derecha: Albums (agrupados por Artista)
      w.pestanaAlbumes = createWidget(widget.BUTTON, {
        x: X_DOCK + PAD_DOCK * 2 + ANCHO_PESTANA,
        y: Y_PESTANAS,
        w: ANCHO_PESTANA,
        h: ALTO_PESTANA,
        radius: ALTO_PESTANA / 2,
        normal_color: COLOR_INACTIVO_BG,
        press_color: COLOR_INACTIVO_PRESS,
        text: 'Albums',
        text_size: 19,
        color: COLOR_INACTIVO_TXT,
        click_func: () => this.cambiarSeccion('albumes')
      })

      w.estado = createWidget(widget.TEXT, {
        x: 44, y: 185, w: ANCHO - 88, h: 120,
        text: 'Loading library…', text_size: 24, color: 0xcccccc,
        align_h: align.CENTER_H, align_v: align.CENTER_V, text_style: text_style.WRAP
      })
    },

    cargarBiblioteca() {
      this.request({ method: 'OBTENER_PLAYLISTS' })
        .then((respuesta) => {
          if (!respuesta || !respuesta.ok) {
            const mensaje = (respuesta && respuesta.error) || 'Could not load library'
            this.state.w.estado.setProperty(prop.TEXT, mensaje)
            return
          }
          this.state.playlists = respuesta.playlists || []
          this.state.artistasAlbumes = respuesta.artistasAlbumes || []
          this.state.cargado = true

          const totalPlaylists = this.state.playlists.filter((p) => p.tipo !== 'aviso').length
          const totalArtistas = this.state.artistasAlbumes.length
          this.state.textoPestanaPlaylists = `Playlists · ${totalPlaylists}`
          this.state.textoPestanaAlbumes = `Albums · ${totalArtistas}`
          this.state.w.pestanaPlaylists.setProperty(prop.TEXT, this.state.textoPestanaPlaylists)
          this.state.w.pestanaAlbumes.setProperty(prop.TEXT, this.state.textoPestanaAlbumes)

          this.mostrarSeccionActual()
        })
        .catch(() => {
          this.state.w.estado.setProperty(prop.TEXT, 'Phone disconnected')
        })
    },

    actualizarSubtituloSuperior() {
      if (!this.state.w.subtituloSuperior) return
      if (!this.state.cargado) {
        this.state.w.subtituloSuperior.setProperty(prop.TEXT, 'LIBRARY')
        return
      }
      let texto = 'LIBRARY'
      if (this.state.seccionActiva === 'playlists') {
        const cant = this.state.playlists.filter((p) => p.tipo !== 'aviso').length
        texto = `LIBRARY · ${cant} ${cant === 1 ? 'PLAYLIST' : 'PLAYLISTS'}`
      } else if (this.state.artistaAbierto) {
        const cant = this.state.artistaAbierto.albumes.length
        texto = `ARTIST · ${cant} ${cant === 1 ? 'ALBUM' : 'ALBUMS'}`
      } else {
        const cant = this.state.artistasAlbumes.length
        texto = `LIBRARY · ${cant} ${cant === 1 ? 'ARTIST' : 'ARTISTS'}`
      }
      this.state.w.subtituloSuperior.setProperty(prop.TEXT, texto)
    },

    limpiarContenedoresLista() {
      const w = this.state.w
      if (w.listaScroll) {
        deleteWidget(w.listaScroll)
        w.listaScroll = null
      }
      if (w.barraScroll) {
        try { deleteWidget(w.barraScroll) } catch (e) { }
        w.barraScroll = null
      }
      if (w.contenedorAlbumes) {
        deleteWidget(w.contenedorAlbumes)
        w.contenedorAlbumes = null
      }
      this.state.widgetsCaratulaAlbum = {}
    },

    cambiarSeccion(nuevaSeccion) {
      if (this.state.seccionActiva === nuevaSeccion) {
        if (nuevaSeccion === 'albumes' && this.state.artistaAbierto) {
          vibrarSuave()
          this.state.artistaAbierto = null
          this.mostrarSeccionActual()
        }
        return
      }

      vibrarSuave()
      this.state.seccionActiva = nuevaSeccion
      this.state.artistaAbierto = null

      const esPlaylists = nuevaSeccion === 'playlists'
      this.state.w.pestanaPlaylists.setProperty(prop.MORE, {
        x: X_DOCK + PAD_DOCK,
        y: Y_PESTANAS,
        w: ANCHO_PESTANA,
        h: ALTO_PESTANA,
        radius: ALTO_PESTANA / 2,
        normal_color: esPlaylists ? COLOR_ACTIVO_BG : COLOR_INACTIVO_BG,
        press_color: esPlaylists ? COLOR_ACTIVO_PRESS : COLOR_INACTIVO_PRESS,
        color: esPlaylists ? COLOR_ACTIVO_TXT : COLOR_INACTIVO_TXT,
        text_size: 19,
        text: this.state.textoPestanaPlaylists
      })
      this.state.w.pestanaAlbumes.setProperty(prop.MORE, {
        x: X_DOCK + PAD_DOCK * 2 + ANCHO_PESTANA,
        y: Y_PESTANAS,
        w: ANCHO_PESTANA,
        h: ALTO_PESTANA,
        radius: ALTO_PESTANA / 2,
        normal_color: !esPlaylists ? COLOR_ACTIVO_BG : COLOR_INACTIVO_BG,
        press_color: !esPlaylists ? COLOR_ACTIVO_PRESS : COLOR_INACTIVO_PRESS,
        color: !esPlaylists ? COLOR_ACTIVO_TXT : COLOR_INACTIVO_TXT,
        text_size: 19,
        text: this.state.textoPestanaAlbumes
      })

      if (this.state.cargado) {
        this.mostrarSeccionActual()
      }
    },

    mostrarSeccionActual() {
      this.actualizarSubtituloSuperior()
      this.limpiarContenedoresLista()

      // Caso A: Álbumes de un Artista desplegado (ordenados del más nuevo al más viejo)
      if (this.state.seccionActiva === 'albumes' && this.state.artistaAbierto) {
        this.state.w.estado.setProperty(prop.VISIBLE, false)
        this.renderizarAlbumesDeArtista(this.state.artistaAbierto)
        return
      }

      // Caso B: Playlists o Lista de Artistas con la inicial de su nombre como carátula
      const elementos = this.state.seccionActiva === 'playlists'
        ? this.state.playlists.map((pl) => ({
          ...pl,
          icono: pl.tipo === 'me_gusta' ? 'ic_liked.png' : 'ic_playlist.png'
        }))
        : this.state.artistasAlbumes.map((artista) => {
          const cantidad = artista.albumes.length
          return {
            tipo: 'artista',
            artistaRef: artista,
            icono: obtenerAvatarInicial(artista.nombre),
            nombre: artista.nombre,
            detalle: cantidad === 1 ? '1 saved album' : `${cantidad} saved albums`
          }
        })

      this.state.elementosVisibles = elementos
      if (!elementos.length) {
        const vacio = this.state.seccionActiva === 'playlists'
          ? 'No saved playlists'
          : 'No saved albums in your library'
        this.state.w.estado.setProperty(prop.TEXT, vacio)
        this.state.w.estado.setProperty(prop.VISIBLE, true)
        return
      }

      this.state.w.estado.setProperty(prop.VISIBLE, false)
      this.renderizarScrollListLocal(elementos)
    },

    renderizarScrollListLocal(elementos) {
      const datosLista = elementos.map((item) => ({
        icono: item.icono || 'ic_playlist.png',
        titulo: recortarTexto(item.nombre, 21),
        subtitulo: recortarTexto(item.detalle, 26)
      }))

      const configuracionFilas = obtenerPlantillasScrollList()
      const tiposDatos = elementos.map((item, idx) => {
        if (idx === 0 && item.tipo === 'me_gusta') {
          return { start: 0, end: 0, type_id: 1 }
        }
        return { start: idx, end: idx, type_id: idx % 2 === 0 ? 2 : 3 }
      })

      this.state.w.listaScroll = createWidget(widget.SCROLL_LIST, {
        x: MARGEN_X,
        y: Y_CONTENIDO,
        w: ANCHO_LISTA,
        h: ALTO - Y_CONTENIDO - 20,
        item_space: ESPACIO_FILA,
        item_config: configuracionFilas,
        item_config_count: configuracionFilas.length,
        data_type_config: tiposDatos,
        data_type_config_count: tiposDatos.length,
        data_array: datosLista,
        data_count: datosLista.length,
        item_click_func: (_lista, indice) => this.alTocarElementoLocal(indice)
      })
    },

    // Renderiza los álbumes del artista usando widget.IMG nativo (soporta carátulas BLE en vivo)
    renderizarAlbumesDeArtista(artista) {
      const contenedor = createWidget(widget.VIEW_CONTAINER, {
        x: 0,
        y: Y_CONTENIDO,
        w: ANCHO,
        h: ALTO_CONTENIDO
      })
      this.state.w.contenedorAlbumes = contenedor

      const xTexto = MARGEN_X + 14 + TAM_ICONO + 14
      const anchoTexto = ANCHO_LISTA - (14 + TAM_ICONO + 14) - 16
      let yActual = 0

      // 1) Cabecera interactiva con la inicial del artista para volver a la lista de artistas
      contenedor.createWidget(widget.BUTTON, {
        x: MARGEN_X,
        y: yActual,
        w: ANCHO_LISTA,
        h: ALTO_FILA,
        radius: 22,
        normal_color: 0x133822,
        press_color: 0x1d5232,
        text: '',
        click_func: () => {
          vibrarSuave()
          this.state.artistaAbierto = null
          this.mostrarSeccionActual()
        }
      })
      contenedor.createWidget(widget.IMG, {
        x: MARGEN_X + 14,
        y: yActual + 11,
        w: TAM_ICONO,
        h: TAM_ICONO,
        auto_scale: true,
        enable: false,
        src: obtenerAvatarInicial(artista.nombre)
      })
      contenedor.createWidget(widget.TEXT, {
        x: xTexto, y: yActual + 11, w: anchoTexto, h: 31,
        text: recortarTexto(artista.nombre, 22),
        color: 0x1ed760, text_size: 23, align_v: align.CENTER_V,
        text_style: text_style.ELLIPSIS, enable: false
      })
      contenedor.createWidget(widget.TEXT, {
        x: xTexto, y: yActual + 44, w: anchoTexto, h: 24,
        text: '← Tap to view all artists',
        color: 0xcbe8d6, text_size: 18, align_v: align.CENTER_V,
        text_style: text_style.ELLIPSIS, enable: false
      })

      yActual += ALTO_FILA + ESPACIO_FILA

      // 2) Tarjetas de álbumes (ordenados del más reciente al más antiguo)
      const faltantes = []
      artista.albumes.forEach((album, idx) => {
        const colorFondo = idx % 2 === 0 ? COLOR_FILA_OSCURA : COLOR_FILA_CLARA
        const rutaCache = album.id ? buscarCaratulaAlbumLib(album.id) : ''
        if (!rutaCache && album.id) faltantes.push(album.id)

        contenedor.createWidget(widget.BUTTON, {
          x: MARGEN_X,
          y: yActual,
          w: ANCHO_LISTA,
          h: ALTO_FILA,
          radius: 22,
          normal_color: colorFondo,
          press_color: 0x2c3038,
          text: '',
          click_func: () => this.reproducirSeleccion(album)
        })

        const xImg = MARGEN_X + 14
        const yImg = yActual + 11
        const imgAlbum = contenedor.createWidget(widget.IMG, {
          x: xImg,
          y: yImg,
          w: TAM_ICONO,
          h: TAM_ICONO,
          auto_scale: true,
          enable: false,
          src: rutaCache || 'ic_album.png'
        })

        if (album.id) {
          this.state.widgetsCaratulaAlbum[album.id] = { widget: imgAlbum, x: xImg, y: yImg }
        }

        contenedor.createWidget(widget.TEXT, {
          x: xTexto, y: yActual + 11, w: anchoTexto, h: 31,
          text: recortarTexto(album.nombre, 22),
          color: 0xffffff, text_size: 22, align_v: align.CENTER_V,
          text_style: text_style.ELLIPSIS, enable: false
        })
        contenedor.createWidget(widget.TEXT, {
          x: xTexto, y: yActual + 44, w: anchoTexto, h: 24,
          text: recortarTexto(album.detalle, 26),
          color: 0x9aa0a6, text_size: 18, align_v: align.CENTER_V,
          text_style: text_style.ELLIPSIS, enable: false
        })

        yActual += ALTO_FILA + ESPACIO_FILA
      })

      // Espaciador inferior para hacer scroll cómodo hasta el último álbum en la pantalla circular
      contenedor.createWidget(widget.FILL_RECT, {
        x: 0, y: yActual, w: 1, h: 42, color: 0x000000, alpha: 0
      })

      try {
        const barra = createWidget(widget.PAGE_SCROLLBAR, {})
        barra.setProperty(prop.TARGET, contenedor)
        this.state.w.barraScroll = barra
      } catch (e) { }

      if (faltantes.length > 0) {
        console.log(`[IMG-WATCH] Requesting ${faltantes.length} album covers from Spotify`)
        this.request({
          method: 'SOLICITAR_CARATULAS_ALBUMES',
          params: { idsAlbumes: faltantes }
        })
          .then((r) => {
            if (r && Array.isArray(r.traza)) {
              r.traza.forEach((linea) => console.log(linea))
            }
          })
          .catch((e) => console.log('[IMG-WATCH] Album cover RPC error: ' + e))
      }
    },

    alTocarElementoLocal(indice) {
      const seleccion = this.state.elementosVisibles[indice]
      if (!seleccion) return

      if (seleccion.tipo === 'artista') {
        vibrarSuave()
        this.state.artistaAbierto = seleccion.artistaRef
        this.mostrarSeccionActual()
        return
      }

      if (seleccion.tipo === 'aviso') {
        vibrarSuave()
        showToast({ content: seleccion.detalle })
        return
      }

      this.reproducirSeleccion(seleccion)
    },

    reproducirSeleccion(seleccion) {
      if (this.state.iniciando) return
      vibrarSuave()
      this.state.iniciando = true
      showToast({ content: `Playing ${recortarTexto(seleccion.nombre, 20)}…` })

      this.request({
        method: 'REPRODUCIR_PLAYLIST',
        params: { tipo: seleccion.tipo, uri: seleccion.uri }
      })
        .then((respuesta) => {
          if (respuesta && !respuesta.ok) {
            showToast({ content: recortarTexto(respuesta.error, 32) })
            this.state.iniciando = false
            return
          }
          back()
        })
        .catch(() => {
          showToast({ content: 'Playback failed' })
          this.state.iniciando = false
        })
    },

    onDestroy() {
      offGesture()
      if (this.state.desuscribirArchivos) this.state.desuscribirArchivos()
    }
  })
)
