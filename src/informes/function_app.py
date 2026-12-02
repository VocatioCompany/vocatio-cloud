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
        raise ValueError(f"Mensaje {datos.get('id')} incompleto, faltan: {faltan} "
                         f"(intento {msg.dequeue_count} de 5)")

    pdf.set(generar_pdf(datos))
    logging.info("Informe generado para %s (clase %s), intento %s",
                 datos["id"], datos["codigoClase"], msg.dequeue_count)
