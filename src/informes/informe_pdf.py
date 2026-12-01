"""Genera el informe PDF de un alumno a partir del resultado que calculó la API.

Se separa de function_app.py para poder probarlo en local sin Azure:
    python informe_pdf.py   -> crea ejemplo.pdf
"""

from datetime import datetime

from fpdf import FPDF

DIMENSIONES = ["Manos", "Cabeza", "Arte", "Gente", "Mando", "Orden"]

DESCRIPCIONES = {
    "Manos": "Te atrae lo práctico: construir, reparar, moverte, ver resultados tangibles.",
    "Cabeza": "Te atrae entender cómo funcionan las cosas, investigar y resolver problemas.",
    "Arte": "Te atrae crear: diseñar, escribir, expresar ideas de forma original.",
    "Gente": "Te atrae ayudar, enseñar y trabajar con otras personas.",
    "Mando": "Te atrae liderar, convencer, emprender y tomar decisiones.",
    "Orden": "Te atrae organizar, planificar y trabajar con datos y procesos.",
}

AZUL = (27, 58, 107)
TURQUESA = (0, 181, 184)
GRIS = (90, 107, 133)


def _texto(valor) -> str:
    """Las fuentes básicas del PDF solo admiten latin-1 (tildes y ñ sí, emojis no)."""
    return str(valor).encode("latin-1", "replace").decode("latin-1")


def generar_pdf(datos: dict) -> bytes:
    """datos = {id, alias, codigoClase, perfil: {dim: 0-100}, grados: [{nombre, afinidad}], fecha}"""
    perfil = datos["perfil"]
    pdf = FPDF(format="A4")
    pdf.set_auto_page_break(auto=True, margin=15)
    pdf.add_page()

    # Cabecera
    pdf.set_text_color(*AZUL)
    pdf.set_font("Helvetica", "B", 22)
    pdf.cell(0, 12, "Vocatio - Informe de orientación", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 11)
    pdf.set_text_color(*GRIS)
    fecha = datetime.fromisoformat(datos["fecha"].replace("Z", "+00:00")).strftime("%d/%m/%Y")
    pdf.cell(0, 7, f"Alumno: {_texto(datos['alias'])}   ·   Clase: {_texto(datos['codigoClase'])}   ·   {fecha}",
             new_x="LMARGIN", new_y="NEXT")
    pdf.ln(6)

    # Perfil: una barra por dimensión
    pdf.set_text_color(*AZUL)
    pdf.set_font("Helvetica", "B", 14)
    pdf.cell(0, 9, "Tu perfil de intereses", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 11)
    ancho_max = 110
    for dim in DIMENSIONES:
        valor = int(perfil[dim])
        y = pdf.get_y()
        pdf.set_text_color(*AZUL)
        pdf.cell(30, 8, dim)
        pdf.set_fill_color(232, 238, 245)
        pdf.rect(45, y + 2, ancho_max, 4, style="F")
        pdf.set_fill_color(*TURQUESA)
        if valor > 0:
            pdf.rect(45, y + 2, ancho_max * valor / 100, 4, style="F")
        pdf.set_x(45 + ancho_max + 5)
        pdf.cell(15, 8, str(valor), new_x="LMARGIN", new_y="NEXT")
    pdf.ln(4)

    # Las dos dimensiones más altas, explicadas
    top = sorted(DIMENSIONES, key=lambda d: perfil[d], reverse=True)[:2]
    pdf.set_font("Helvetica", "B", 14)
    pdf.cell(0, 9, "Lo que más te define", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 11)
    for dim in top:
        pdf.multi_cell(0, 6, f"{dim}: {DESCRIPCIONES[dim]}", new_x="LMARGIN", new_y="NEXT")
        pdf.ln(1)
    pdf.ln(3)

    # Grados recomendados
    pdf.set_font("Helvetica", "B", 14)
    pdf.cell(0, 9, "Grados que encajan contigo", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 11)
    for i, grado in enumerate(datos["grados"], start=1):
        pdf.cell(0, 7, f"{i}. {_texto(grado['nombre'])}  (afinidad {grado['afinidad']}%)",
                 new_x="LMARGIN", new_y="NEXT")
    pdf.ln(6)

    pdf.set_text_color(*GRIS)
    pdf.set_font("Helvetica", "I", 9)
    pdf.multi_cell(0, 5, "Este informe es orientativo. Coméntalo con tu orientador y con tu familia "
                         "antes de decidir. Proyecto académico de Cloud Computing (IE University) "
                         "con datos de prueba.")

    return bytes(pdf.output())


if __name__ == "__main__":
    ejemplo = {
        "id": "ejemplo",
        "alias": "Alumno de prueba",
        "codigoClase": "1BACH-A",
        "perfil": {"Manos": 25, "Cabeza": 88, "Arte": 40, "Gente": 63, "Mando": 50, "Orden": 75},
        "grados": [{"nombre": "Economía", "afinidad": 93}, {"nombre": "Matemáticas", "afinidad": 90},
                   {"nombre": "Derecho", "afinidad": 88}],
        "fecha": "2026-12-01T10:00:00.000Z",
    }
    with open("ejemplo.pdf", "wb") as f:
        f.write(generar_pdf(ejemplo))
    print("ejemplo.pdf creado")
