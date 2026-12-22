"""Junta la maqueta en un solo HTML (fuentes, foto, datos y código adentro) para publicarla como página.

Uso:  python3 docs/diseno/maqueta/empaquetar.py <salida.html>

La salida no lleva <html>, <head> ni <body>: la arma quien la publica.
"""

from __future__ import annotations

import base64
import re
import sys
from pathlib import Path

aqui = Path(__file__).resolve().parent


def datos_uri(ruta: Path, tipo: str) -> str:
    return f"data:{tipo};base64,{base64.b64encode(ruta.read_bytes()).decode()}"


def css_con_fuentes(nombre: str) -> str:
    css = (aqui / "css" / nombre).read_text(encoding="utf-8")
    return re.sub(r'url\("\.\./fuentes/([^"]+)"\)',
                  lambda m: f'url("{datos_uri(aqui / "fuentes" / m.group(1), "font/woff2")}")', css)


indice = (aqui / "index.html").read_text(encoding="utf-8")
cuerpo = indice[indice.index("<body>") + len("<body>"):indice.index("</body>")]
cuerpo = re.sub(r'\s*<script src="[^"]+"></script>', "", cuerpo)

datos = (aqui / "js" / "datos.js").read_text(encoding="utf-8").replace("</", "<\\/")
codigo = (aqui / "js" / "maqueta.js").read_text(encoding="utf-8")
codigo = codigo.replace("img/foto.jpg", datos_uri(aqui / "img" / "foto.jpg", "image/jpeg"))
if "</script" in codigo:
    sys.exit("maqueta.js trae «</script»: no se puede incrustar así")

titulo = re.search(r"<title>(.*?)</title>", indice).group(1)
salida = (f"<title>{titulo}</title>\n<style>\n{css_con_fuentes('identidad.css')}\n{css_con_fuentes('sitio.css')}\n</style>\n"
          f"{cuerpo.strip()}\n<script>\n{datos}</script>\n<script>\n{codigo}</script>\n")
Path(sys.argv[1]).write_text(salida, encoding="utf-8")
print(f"{len(salida.encode()) / 1024:.0f} KB -> {sys.argv[1]}")
