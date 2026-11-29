import { Vibrator, VIBRATOR_SCENE_SHORT_LIGHT } from '@zos/sensor'

let instanciaVibrador = null

// Microvibración táctil suave para botones, gestos y selección en listas
export function vibrarSuave() {
  try {
    if (!instanciaVibrador) instanciaVibrador = new Vibrator()
    instanciaVibrador.stop()

    // En API 3.6+ (Zepp OS 3.5 / 4.x / 5.0) usa el pulso corto suave de corona/toque
    if (typeof instanciaVibrador.getType === 'function') {
      const tipos = instanciaVibrador.getType()
      if (tipos && tipos.GENTLE_SHORT !== undefined) {
        instanciaVibrador.start([{ type: tipos.GENTLE_SHORT, duration: 35 }])
        return
      }
    }

    // Respaldo compatible con API 3.0
    instanciaVibrador.setMode(VIBRATOR_SCENE_SHORT_LIGHT)
    instanciaVibrador.start()
  } catch (error) {
    // Silenciado para mantener limpios los logs de imágenes
  }
}
