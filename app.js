import { BaseApp } from '@zeppos/zml/base-app'
import { procesarArchivoEntrante } from './utils/archivos'

App(
  BaseApp({
    globalData: {},
    onCreate() {},

    // Recibe en vivo los logs [IMG-SIDE] del teléfono para mostrarlos al instante en Device logs
    onCall(datos) {
      if (datos && datos.tipo === 'IMG_LOG' && datos.msg) {
        console.log(datos.msg)
      }
    },

    // Receptor global único de TransferFile (permanece activo al cambiar de página)
    onReceivedFile(archivo) {
      console.log('[IMG-WATCH] onReceivedFile event triggered')
      procesarArchivoEntrante(archivo)
      try {
        const lib = this.globalData && this.globalData.fileTransferLib
        if (lib && typeof lib.getFile === 'function') {
          let pendiente
          while ((pendiente = lib.getFile())) {
            procesarArchivoEntrante(pendiente)
          }
        }
      } catch (e) {
        console.log('[IMG-WATCH] inbox drain error: ' + e)
      }
    },

    onDestroy() {}
  })
)
