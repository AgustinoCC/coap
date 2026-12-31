# coap

## Mi cocina

Recetario personal.

- `app/index.html`: la página publicada en Claude.
- `docs/`: la app propia instalable (GitHub Pages), con la IA que se elija usando una clave de API propia. Las claves se guardan solo en el navegador; nunca van al repositorio.

`docs/index.html` se genera desde `app/index.html`: después de cambiar la app, ejecutar `python3 build.py`.
