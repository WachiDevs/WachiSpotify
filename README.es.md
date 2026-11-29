<p align="center">
  <img src="assets/active2-round/icon.png" alt="Logo de WachiMusic" width="128" height="128" />
</p>

<h1 align="center">WachiMusic</h1>

<p align="center">
  <strong>Controlador de Spotify, gestor de cola y explorador de biblioteca para Amazfit Active 2 (Round) — Zepp OS 3.0+</strong>
</p>

<p align="center">
  <a href="README.md">English</a> · <strong>Español</strong>
</p>

---

## Descripción general

**WachiMusic** es un Mini Program para **Zepp OS 3.0+** diseñado específicamente para el **Amazfit Active 2 (Round)** (pantalla AMOLED circular de `466 × 466 px`). Se conecta a la **API Web de Spotify** mediante el Side Service de Zepp App para mostrar la canción en reproducción, controlar la música, explorar la cola de reproducción y reproducir playlists, canciones en *Me gusta* o álbumes guardados directamente desde la muñeca, sin salir de la aplicación.

---

## Funcionalidades

- **Reproductor principal (`page/index.js`)**:
  - Muestra título, artista, álbum, tiempo transcurrido/total y un **arco de progreso de 360° en el bisel** (`widget.ARC`).
  - Controles de reproducción (`Anterior`, `Reproducir / Pausa`, `Siguiente`) con respuesta háptica sutil (`Vibrator` de `@zos/sensor`).
  - Fondo de pantalla completa con velo oscuro optimizado para lectura en AMOLED.
  - Detección rápida al abrir la app (sondeo adaptativo + renovación automática de token OAuth) y **Webhook opcional para despertar el teléfono** (MacroDroid / Tasker) si Android cerró Spotify por completo.
- **Cola de reproducción — Up Next (`page/cola.js`)**:
  - Supera el límite de 20 canciones de `/me/player/queue`, mostrando hasta **120 pistas** de la playlist, álbum o *Liked Songs* activos.
  - Permite saltar directamente a cualquier canción sin romper el modo de repetición (`repeat: context`).
- **Biblioteca — Library (`page/playlists.js`)**:
  - Selector segmentado entre **Playlists** y **Albums**.
  - **Playlists**: Incluye *Liked Songs* y todas tus playlists públicas, privadas y colaborativas (con paginación completa).
  - **Albums**: Agrupados alfabéticamente por **Artista (A–Z)** con avatares locales de inicial (`A–Z`, `#`). Al tocar un artista se despliegan sus álbumes guardados ordenados **del más nuevo al más antiguo** (`release_date` descendente).

---

## Arquitectura

```mermaid
flowchart LR
  W["App del reloj (Zepp OS 3.0+)\npage/index.js · cola.js · playlists.js"] -- "RPC BLE (ZML)" --> S["Side Service (Zepp App)\napp-side/index.js"]
  S -- "fetch HTTPS" --> API["Spotify Web API\n/me/player · /playlists · /albums"]
  S -- "TransferFile (BLE)" --> W
  CFG["Ajustes de app (Zepp App)\nsetting/index.js"] -- "settingsStorage" --> S
  S -. "HTTP GET opcional" .-> WH["MacroDroid / Tasker\nWebhook de despertar"]
```

### Estructura del proyecto

```text
WachiSpotify/
├── app.json                 # Manifiesto Zepp OS v3, permisos y deviceSources
├── app.js                   # Punto de entrada BaseApp y receptor global de TransferFile
├── app-side/
│   └── index.js             # Side Service: OAuth de Spotify, Web API, cola e imágenes
├── setting/
│   └── index.js             # Pantalla de ajustes en Zepp App (credenciales y webhook)
├── page/
│   ├── index.js             # Pantalla principal de reproducción
│   ├── cola.js              # Pantalla de cola (Up Next)
│   └── playlists.js         # Pantalla de biblioteca (Playlists y Artistas -> Álbumes)
├── utils/
│   ├── archivos.js          # Índice de caché local, suscriptor de archivos y avatares
│   ├── formato.js           # Utilidades de formato de tiempo y texto
│   └── vibracion.js         # Utilidad de vibración háptica
└── assets/
    └── active2-round/       # Íconos 466x466, avatares de iniciales (av_a..z) y fondo
```

---

## Requisitos

- **Reloj**: Amazfit Active 2 (Round) con **Zepp OS 3.0+** (`apiVersion: 3.0.0`, objetivo `3.6.0`).
- **Teléfono**: **Zepp App** con el **Modo Desarrollador** activado (`Perfil → Ajustes → Acerca de → tocar 7 veces el ícono de Zepp`).
- **Cuenta de Spotify**: Una app creada en Spotify for Developers (gratuita). Spotify exige **Spotify Premium** en su API Web para controlar la reproducción (`play`, `pause`, `next`, `previous`, iniciar playlists/álbumes o saltar en la cola).
- **Computadora**: **Node.js** (recomendado v18+) y **Zeus CLI** (`@zeppos/zeus-cli`).

---

## Permisos y Scopes

### 1. Permisos de Zepp OS (`app.json`)

| Permiso | Propósito |
| :--- | :--- |
| `data:os.device.info` | Lee el tamaño de la pantalla (`466 × 466`) para posicionar y escalar los widgets. |
| `device:os.local_storage` | Guarda el índice de caché local en el reloj (`@zos/storage`). |
| `device:os.ble` | Habilita la comunicación Bluetooth (`ZML` RPC y `TransferFile`) con el Side Service de Zepp App. |

### 2. Permisos (Scopes) de Spotify Web API

Los 6 scopes siguientes son necesarios al generar tu `refresh_token`:

| Scope | Propósito |
| :--- | :--- |
| `user-read-currently-playing` | Obtiene la canción o episodio de podcast que está sonando. |
| `user-read-playback-state` | Consulta el dispositivo activo, estado play/pausa, progreso, repetición y contexto. |
| `user-modify-playback-state` | Permite controlar play/pausa, siguiente/anterior, saltos en la cola e iniciar playlists/álbumes. |
| `playlist-read-private` | Muestra tus playlists privadas en **Library → Playlists**. |
| `playlist-read-collaborative` | Muestra tus playlists colaborativas. |
| `user-library-read` | Carga **Liked Songs** y tus **Álbumes** guardados agrupados por artista. |

---

## Instalación y configuración paso a paso

### Paso 1: Instalar Zeus CLI y dependencias del proyecto

```powershell
# Instalar Zeus CLI de forma global (si aún no lo tienes)
npm install -g @zeppos/zeus-cli

# Entrar a la carpeta del proyecto e instalar dependencias
cd WachiSpotify
npm install
```

### Paso 2: Configurar tu `appId` de Zepp

1. Inicia sesión en [Zepp Developer Console](https://console.zepp.com/) y crea un Mini Program (o usa uno existente).
2. Abre `app.json` y coloca tu `app.appId` numérico real.

### Paso 3: Crear tu app en Spotify y obtener el `refresh_token`

1. Entra al [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) y haz clic en **Create app**.
2. Agrega una Redirect URI (por ejemplo):
   ```text
   http://127.0.0.1:8888/callback
   ```
3. Copia tu **Client ID** y **Client Secret**.
4. Abre esta URL en tu navegador (reemplaza `TU_CLIENT_ID` por tu Client ID real):
   ```text
   https://accounts.spotify.com/authorize?client_id=TU_CLIENT_ID&response_type=code&redirect_uri=http://127.0.0.1:8888/callback&scope=user-read-currently-playing%20user-read-playback-state%20user-modify-playback-state%20playlist-read-private%20playlist-read-collaborative%20user-library-read&show_dialog=true
   ```
5. Autoriza tu cuenta. El navegador te redirigirá a `http://127.0.0.1:8888/callback?code=...` (es normal que la página no cargue). Copia el texto que aparece después de `code=`.
6. Canjea ese `code` por un `refresh_token`:

   **Windows (PowerShell):**
   ```powershell
   curl.exe -X POST "https://accounts.spotify.com/api/token" `
     -u "TU_CLIENT_ID:TU_CLIENT_SECRET" `
     -d "grant_type=authorization_code" `
     -d "code=TU_CODIGO" `
     -d "redirect_uri=http://127.0.0.1:8888/callback"
   ```

   **macOS / Linux (Bash):**
   ```bash
   curl -X POST "https://accounts.spotify.com/api/token" \
     -u "TU_CLIENT_ID:TU_CLIENT_SECRET" \
     -d "grant_type=authorization_code" \
     -d "code=TU_CODIGO" \
     -d "redirect_uri=http://127.0.0.1:8888/callback"
   ```

7. Guarda el campo **`refresh_token`** que devuelve la respuesta JSON.

### Paso 4: Compilar e instalar en el reloj

```powershell
# 1. Iniciar sesión con tu cuenta de desarrollador de Zepp (solo la primera vez)
zeus login

# 2. Compilar y generar código QR para instalar directamente en el reloj
zeus preview
```

En **Zepp App** desde tu celular:
1. Ve a **Perfil → Amazfit Active 2 → Modo Desarrollador → Mini Program → Escanear**.
2. Escanea el código QR generado por `zeus preview`.

### Paso 5: Ingresar credenciales en Zepp App

1. En **Zepp App**, abre **Perfil → Amazfit Active 2 → Ajustes de la app → WachiMusic** (o desde **Modo Desarrollador → Mini Program → WachiMusic → Settings**).
2. Ingresa:
   - **Client ID**
   - **Client Secret**
   - **Refresh Token**
   - **Webhook URL** *(Opcional)*: URL de disparo HTTP de MacroDroid o Tasker que abra Spotify y ejecute *Play* si Android cerró Spotify en segundo plano.

---

## Comandos útiles

| Comando | Descripción |
| :--- | :--- |
| `npm install` | Instala `@zeppos/zml`, `jpeg-js` y `@zeppos/device-types`. |
| `zeus login` | Inicia sesión en Zeus CLI con tu cuenta de desarrollador de Zepp. |
| `zeus dev` | Ejecuta la app en el simulador de Zepp OS con recarga automática. |
| `zeus preview` | Empaqueta la app y genera un QR para instalarla en un reloj real. |
| `zeus build` | Genera el paquete de producción `.zab` dentro de `dist/`. |

---

## Navegación y gestos en el reloj

| Pantalla | Gesto / Botón | Acción |
| :--- | :--- | :--- |
| **Reproductor** | Tocar `<<` / `> \|\|` / `>>` | Canción anterior, Play/Pausa, Siguiente |
| **Reproductor** | Deslizar **hacia abajo** o tocar `Library` | Abrir **Biblioteca** (Playlists y Álbumes) |
| **Reproductor** | Deslizar **hacia arriba** o tocar `Up Next` | Abrir cola de reproducción (**Up Next**) |
| **Biblioteca** | Tocar `Playlists` / `Albums` | Cambiar de sección |
| **Biblioteca (Álbumes)** | Tocar un Artista | Desplegar sus álbumes guardados (más nuevos primero) |
| **Biblioteca (Artista)** | Deslizar **a la derecha** o tocar `← Artists` | Volver a la lista de artistas |
| **Cola / Biblioteca** | Deslizar **a la derecha** | Volver al **Reproductor** |

---

## Solución de problemas

- **"No active Spotify device"**: Abre Spotify una vez en tu teléfono (o configura la **Webhook URL** opcional con MacroDroid/Tasker para que WachiMusic pueda despertarlo automáticamente).
- **No aparecen playlists privadas o *Liked Songs***: Genera de nuevo el `refresh_token` asegurándote de incluir los scopes `playlist-read-private`, `playlist-read-collaborative` y `user-library-read`, y pega el nuevo token en los ajustes de Zepp App.
- **Error al escanear el QR de `zeus preview`**: Vuelve a ejecutar `zeus preview` para generar un token nuevo y verifica que la cuenta de Zepp App coincida con la usada en `zeus login`.
