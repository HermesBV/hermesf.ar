"""Arma js/datos.js para la maqueta a partir de bds/Biblioteca.csv.

Los libros son los reales (la lista ya es pública en el sitio actual). Todo lo privado (a quién se prestó, los usuarios,
las invitaciones y el registro de accesos) es inventado, con fechas fijas para que las capturas se repitan iguales.

Uso, desde la raíz del repo:  python3 docs/diseno/maqueta/generar_datos.py
"""

from __future__ import annotations

import csv
import json
from collections import Counter
from pathlib import Path

raiz = Path(__file__).resolve().parents[3]
salida = Path(__file__).resolve().parent / "js" / "datos.js"

with open(raiz / "legado" / "bds" / "Biblioteca.csv", encoding="utf-8-sig", newline="") as archivo:
    filas = list(csv.DictReader(archivo))

# A quién se prestó: inventado, para la vista privada.
personas = ["Lucía M.", "Martín G.", "Sofía R.", "Joaquín", "Pía N.", "Tomás", "Valentina", "Segundo L."]
libros = []
n_prestado = 0
for i, fila in enumerate(filas, start=1):
    prestado = fila["Prestado"].strip().lower().startswith("s")
    libro = [i, fila["Titulo"].strip(), fila["Autor"].strip(), fila["Editorial"].strip(),
             fila["Anio"].strip(), fila["Pais"].strip(), 1 if prestado else 0]
    if prestado:
        libro.append(personas[n_prestado % len(personas)])
        libro.append(f"2026-{(n_prestado % 11) + 1:02d}-{(n_prestado * 7) % 27 + 1:02d}")
        n_prestado += 1
    libros.append(libro)

paises = Counter(f["Pais"].strip() for f in filas if f["Pais"].strip())

datos = {
    "hoy": "2026-12-22",
    "libros": libros,
    "paises": [p for p, _ in paises.most_common()],
    "resumen": {"libros": len(libros), "prestados": n_prestado, "paises": len(paises)},
}

salida.write_text("/* Generado por generar_datos.py: no editar a mano. */\nwindow.DATOS = "
                  + json.dumps(datos, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
print(f"{len(libros)} libros, {n_prestado} prestados, {len(paises)} países -> {salida}")
