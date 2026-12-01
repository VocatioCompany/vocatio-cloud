"""Azure Function event-driven: genera el informe PDF de cada alumno.

Cómo se dispara: cuando la API guarda un resultado, deja un mensaje en la cola
"informes" de Storage. Este mensaje despierta a la Function (queue trigger).
Nadie espera a que termine: el alumno ya ha recibido su respuesta.

Qué hace: valida el mensaje, genera el PDF y lo guarda en Blob Storage como
informes/<id>.pdf. Usar el id como nombre hace que un reintento sobrescriba el
mismo PDF en vez de crear uno duplicado (la Function es idempotente).

Qué pasa si falla: si lanza una excepción, Azure vuelve a poner el mensaje en
la cola y lo reintenta. Tras 5 intentos lo mueve a la cola "informes-poison",
donde queda guardado para revisarlo y deja de bloquear al resto.

Conexión: "AzureWebJobsStorage" es la storage account de la Function, la misma
donde están la cola y los blobs. Es un app setting de Azure, no está en el repo.
"""

import json
import logging

import azure.functions as func

from informe_pdf import generar_pdf

app = func.FunctionApp()

CAMPOS_OBLIGATORIOS = ("id", "alias", "codigoClase", "perfil", "grados", "fecha")


@app.queue_trigger(arg_name="msg", queue_name="informes", connection="AzureWebJobsStorage")
@app.blob_output(arg_name="pdf", path="informes/{id}.pdf", connection="AzureWebJobsStorage",
                 data_type=func.DataType.BINARY)
def generar_informe(msg: func.QueueMessage, pdf: func.Out[bytes]) -> None:
    datos = json.loads(msg.get_body())

    faltan = [c for c in CAMPOS_OBLIGATORIOS if c not in datos]
    if faltan:
        # Lanzar una excepción = "este mensaje ha fallado". Azure lo reintentará
        # y, a la quinta, lo mandará a informes-poison.
        raise ValueError(f"Mensaje {datos.get('id')} incompleto, faltan: {faltan} "
                         f"(intento {msg.dequeue_count} de 5)")

    pdf.set(generar_pdf(datos))
    logging.info("Informe generado para %s (clase %s), intento %s",
                 datos["id"], datos["codigoClase"], msg.dequeue_count)
