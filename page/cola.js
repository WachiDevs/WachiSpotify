import { createWidget, widget, align, prop, text_style } from '@zos/ui'
import { getDeviceInfo } from '@zos/device'
import { setPageBrightTime } from '@zos/display'
import { showToast } from '@zos/interaction'
import { back } from '@zos/router'
import { BasePage } from '@zeppos/zml/base-page'
import { formatearTiempo, recortarTexto } from '../utils/formato'
import { vibrarSuave } from '../utils/vibracion'

const { width: ANCHO, height: ALTO_INFO } = getDeviceInfo()
const ALTO = ALTO_INFO || ANCHO
const MARGEN_X = 36
const ANCHO_LISTA = ANCHO - MARGEN_X * 2

Page(
  BasePage({
    state: {
      cola: [],
      reproduciendoSeleccion: false,
      w: {}
    },

    build() {
      setPageBrightTime({ brightTime: 60000 })
      this.crearEncabezado()
      this.cargarCola()
    },

    crearEncabezado() {
      this.state.w.encabezado = createWidget(widget.TEXT, {
        x: 50, y: 24, w: ANCHO - 100, h: 42,
        text: 'Up Next', text_size: 27, color: 0x1ed760,
        align_h: align.CENTER_H, align_v: align.CENTER_V
      })

      this.state.w.estado = createWidget(widget.TEXT, {
        x: 48, y: 180, w: ANCHO - 96, h: 100,
        text: 'Loading queue…', text_size: 25, color: 0xcccccc,
        align_h: align.CENTER_H, align_v: align.CENTER_V, text_style: text_style.WRAP
      })
    },

    cargarCola() {
      this.request({ method: 'OBTENER_COLA' })
        .then((respuesta) => {
          if (!respuesta || !respuesta.ok) {
            const mensaje = (respuesta && respuesta.error) || 'Could not load queue'
            this.state.w.estado.setProperty(prop.TEXT, mensaje)
            return
          }
          const cola = respuesta.cola || []
          if (!cola.length) {
            this.state.w.estado.setProperty(prop.TEXT, 'Queue is empty')
            return
          }
          this.state.cola = cola
          this.state.w.encabezado.setProperty(prop.TEXT, `Up Next · ${cola.length}`)
          this.state.w.estado.setProperty(prop.VISIBLE, false)
          this.renderizarLista(cola)
        })
        .catch(() => {
          this.state.w.estado.setProperty(prop.TEXT, 'Phone disconnected')
        })
    },

    renderizarLista(cola) {
      const datosLista = cola.map((pista, indice) => ({
        titulo: `${indice + 1}. ${recortarTexto(pista.titulo, 26)}`,
        subtitulo: `${recortarTexto(pista.artista, 22)} · ${formatearTiempo(pista.duracionMs)}`
      }))

      const configuracionFila = [
        {
          type_id: 1,
          item_height: 82,
          item_bg_color: 0x181a1d,
          item_bg_radius: 22,
          text_view: [
            {
              x: 20, y: 11, w: ANCHO_LISTA - 40, h: 34,
              key: 'titulo', color: 0xffffff, text_size: 24
            },
            {
              x: 20, y: 47, w: ANCHO_LISTA - 40, h: 26,
              key: 'subtitulo', color: 0x9aa0a6, text_size: 19
            }
          ],
          text_view_count: 2
        }
      ]

      createWidget(widget.SCROLL_LIST, {
        x: MARGEN_X,
        y: 74,
        w: ANCHO_LISTA,
        h: ALTO - 104,
        item_space: 8,
        item_config: configuracionFila,
        item_config_count: configuracionFila.length,
        data_type_config: [{ start: 0, end: datosLista.length - 1, type_id: 1 }],
        data_type_config_count: 1,
        data_array: datosLista,
        data_count: datosLista.length,
        item_click_func: (_lista, indice) => this.seleccionarPista(indice)
      })
    },

    seleccionarPista(indice) {
      if (this.state.reproduciendoSeleccion) return
      const seleccion = this.state.cola[indice]
      if (!seleccion) return

      vibrarSuave()
      this.state.reproduciendoSeleccion = true
      showToast({ content: `Playing ${recortarTexto(seleccion.titulo, 20)}…` })

      this.request({
        method: 'REPRODUCIR_PISTA_COLA',
        params: { indice, uri: seleccion.uri }
      })
        .then((respuesta) => {
          if (respuesta && !respuesta.ok) {
            showToast({ content: recortarTexto(respuesta.error, 30) })
            this.state.reproduciendoSeleccion = false
            return
          }
          back()
        })
        .catch(() => {
          showToast({ content: 'Playback failed' })
          this.state.reproduciendoSeleccion = false
        })
    }
  })
)
