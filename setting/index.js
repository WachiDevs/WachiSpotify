// Settings App: shown in Zepp App -> Profile -> Your Watch -> App Settings
AppSettingsPage({
  build(props) {
    const campo = (etiqueta, clave, oculto) =>
      TextInput({
        label: etiqueta,
        value: props.settingsStorage.getItem(clave) || '',
        subStyle: { color: '#333', fontSize: '14px' },
        labelStyle: { fontSize: '16px', fontWeight: 'bold' },
        onChange: (valor) => props.settingsStorage.setItem(clave, valor.trim()),
        ...(oculto ? { type: 'password' } : {})
      })

    return View({ style: { padding: '16px' } }, [
      Text({ style: { fontSize: '20px', fontWeight: 'bold' } }, 'Spotify Connection'),
      Text({ style: { fontSize: '13px', color: '#666', margin: '8px 0 16px' } },
        'Create an app at developer.spotify.com, generate a refresh token with scopes ' +
        '"user-read-currently-playing user-read-playback-state user-modify-playback-state ' +
        'playlist-read-private playlist-read-collaborative user-library-read", and paste your credentials here.'),
      campo('Client ID', 'spotify_client_id'),
      campo('Client Secret', 'spotify_client_secret', true),
      campo('Refresh Token', 'spotify_refresh_token', true),
      Text({ style: { fontSize: '18px', fontWeight: 'bold', marginTop: '20px' } },
        'Wake Phone (Optional)'),
      Text({ style: { fontSize: '13px', color: '#666', margin: '6px 0 12px' } },
        'If Android closes Spotify completely, paste a MacroDroid or Tasker Webhook URL ' +
        'that launches Spotify and triggers Play, so playback starts without leaving WachiMusic.'),
      campo('Webhook URL', 'url_despertar')
    ])
  }
})
