// API de Vocatio en Azure: el componente en contenedor (App Service).
//
// Rutas:
//   GET  /                      cuestionario del alumno
//   POST /resultado             calcula el perfil, lo guarda en Cosmos DB y deja
//                               un mensaje en la cola "informes" (para la Function)
//   GET  /alumno/:clase/:id     resultado del alumno y estado de su informe PDF
//   GET  /informe/:id.pdf       descarga el PDF desde Blob Storage
//   GET  /clase/:codigo         panel del orientador con los alumnos de su clase
//   POST /demo/fallo            SOLO PARA LA DEMO: mete un mensaje roto en la cola
//   GET  /health                comprobación de que la app está viva
//
// Seguridad: no hay ni una clave en este código. La app entra en Cosmos DB y en
// Storage con su managed identity (DefaultAzureCredential). Las direcciones de
// los servicios llegan por variables de entorno (app settings de App Service).

const express = require('express');
const crypto = require('crypto');
const { DefaultAzureCredential } = require('@azure/identity');
const { CosmosClient } = require('@azure/cosmos');
const { QueueClient } = require('@azure/storage-queue');
const { BlobServiceClient } = require('@azure/storage-blob');
const { DIMENSIONES, PREGUNTAS, calcularPerfil, recomendarGrados } = require('./scoring');

const PORT = process.env.PORT || 8000;
const COSMOS_ENDPOINT = process.env.COSMOS_ENDPOINT; // https://<cuenta>.documents.azure.com:443/
const STORAGE_ACCOUNT = process.env.STORAGE_ACCOUNT; // nombre de la storage account
const QUEUE_NAME = process.env.QUEUE_NAME || 'informes';
const BLOB_CONTAINER = 'informes';

// ---------- Clientes de Azure (se crean la primera vez que hacen falta) ----------

const credential = new DefaultAzureCredential();
let resultados, cola, contenedorBlobs, colaLista = false;

function azureConfigurado() {
  return Boolean(COSMOS_ENDPOINT && STORAGE_ACCOUNT);
}

function clientes() {
  if (!azureConfigurado()) {
    throw new Error('Falta configuración: define COSMOS_ENDPOINT y STORAGE_ACCOUNT');
  }
  if (!resultados) {
    const cosmos = new CosmosClient({ endpoint: COSMOS_ENDPOINT, aadCredentials: credential });
    resultados = cosmos.database('vocatio').container('resultados');
    cola = new QueueClient(`https://${STORAGE_ACCOUNT}.queue.core.windows.net/${QUEUE_NAME}`, credential);
    contenedorBlobs = new BlobServiceClient(`https://${STORAGE_ACCOUNT}.blob.core.windows.net`, credential)
      .getContainerClient(BLOB_CONTAINER);
  }
  return { resultados, cola, contenedorBlobs };
}

// La Function lee los mensajes en base64 (es su formato por defecto),
// así que los codificamos antes de enviarlos.
async function enviarACola(objeto) {
  const { cola } = clientes();
  if (!colaLista) {
    await cola.createIfNotExists();
    colaLista = true;
  }
  await cola.sendMessage(Buffer.from(JSON.stringify(objeto)).toString('base64'));
}

async function informeExiste(id) {
  const { contenedorBlobs } = clientes();
  try {
    return await contenedorBlobs.getBlobClient(`${id}.pdf`).exists();
  } catch (e) {
    // Si el contenedor aún no existe (ningún informe generado), no hay informe.
    if (e.statusCode === 404) return false;
    throw e;
  }
}

// ---------- HTML ----------

const escapar = (s) => String(s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

function pagina(titulo, cuerpo) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapar(titulo)} · Vocatio</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 720px; margin: 2rem auto; padding: 0 1rem; color: #1B3A6B; }
  h1 { font-size: 1.6rem; } h2 { font-size: 1.2rem; margin-top: 2rem; }
  .pregunta { margin: 1rem 0; padding: .8rem; border: 1px solid #d6dde8; border-radius: 8px; }
  .escala label { margin-right: .8rem; }
  input[type=text] { padding: .4rem; width: 14rem; }
  button, .boton { background: #00B5B8; color: white; border: 0; border-radius: 6px; padding: .6rem 1.2rem; font-size: 1rem; cursor: pointer; text-decoration: none; display: inline-block; }
  table { border-collapse: collapse; width: 100%; } td, th { border-bottom: 1px solid #d6dde8; padding: .4rem; text-align: left; }
  .barra { background: #e8eef5; border-radius: 4px; height: 12px; } .barra div { background: #00B5B8; height: 12px; border-radius: 4px; }
  .nota { color: #5a6b85; font-size: .9rem; }
</style></head><body>${cuerpo}</body></html>`;
}

function formulario() {
  const preguntas = PREGUNTAS.map((p, i) => `
    <div class="pregunta"><p>${i + 1}. ${escapar(p.texto)}</p>
      <div class="escala">${[1, 2, 3, 4, 5].map((v) => `
        <label><input type="radio" name="${p.id}" value="${v}" required> ${v}</label>`).join('')}
      </div></div>`).join('');
  return pagina('Cuestionario', `
    <h1>Vocatio · ¿Qué te interesa?</h1>
    <p>Valora cada frase del 1 (nada que ver conmigo) al 5 (totalmente yo).</p>
    <form method="post" action="/resultado">
      <p><label>Tu alias (no pongas tu nombre real): <input type="text" name="alias" maxlength="30" required></label></p>
      <p><label>Código de clase: <input type="text" name="codigoClase" maxlength="20" placeholder="p. ej. 1BACH-A" required></label></p>
      ${preguntas}
      <button type="submit">Ver mi perfil</button>
    </form>`);
}

// ---------- Rutas ----------

const app = express();
app.use(express.urlencoded({ extended: false }));

app.get('/health', (_req, res) => res.json({ ok: true, azure: azureConfigurado() }));

app.get('/', (_req, res) => res.send(formulario()));

app.post('/resultado', async (req, res, next) => {
  try {
    const alias = String(req.body.alias || '').trim().slice(0, 30);
    const codigoClase = String(req.body.codigoClase || '').trim().toUpperCase();
    if (!alias || !/^[A-Z0-9-]{2,20}$/.test(codigoClase)) {
      return res.status(400).send(pagina('Error', '<p>Revisa el alias y el código de clase (letras, números y guiones).</p><a href="/">Volver</a>'));
    }
    let perfil;
    try {
      perfil = calcularPerfil(req.body);
    } catch {
      return res.status(400).send(pagina('Error', '<p>Responde a todas las preguntas.</p><a href="/">Volver</a>'));
    }

    const resultado = {
      id: crypto.randomUUID(),
      codigoClase, // partition key del contenedor de Cosmos DB
      alias,
      perfil,
      grados: recomendarGrados(perfil),
      fecha: new Date().toISOString(),
    };

    const { resultados } = clientes();
    await resultados.items.create(resultado); // 1. guardar el estado en Cosmos DB
    await enviarACola(resultado); // 2. encargar el PDF a la Function, sin esperarla

    res.redirect(303, `/alumno/${encodeURIComponent(codigoClase)}/${resultado.id}`);
  } catch (e) { next(e); }
});

app.get('/alumno/:clase/:id', async (req, res, next) => {
  try {
    const { resultados } = clientes();
    // Lectura directa por id + partition key: la consulta más barata en Cosmos DB.
    const { resource: r } = await resultados.item(req.params.id, req.params.clase).read();
    if (!r) return res.status(404).send(pagina('No encontrado', '<p>No existe ese resultado.</p>'));

    const listo = await informeExiste(r.id);
    const barras = DIMENSIONES.map((d) => `
      <tr><td>${d}</td><td style="width:60%"><div class="barra"><div style="width:${r.perfil[d]}%"></div></div></td><td>${r.perfil[d]}</td></tr>`).join('');
    const grados = r.grados.map((g) => `<li>${escapar(g.nombre)} (afinidad ${g.afinidad}%)</li>`).join('');
    const informe = listo
      ? `<a class="boton" href="/informe/${r.id}.pdf">Descargar informe PDF</a>`
      : `<p>Tu informe PDF se está generando… <a href="">recarga</a> en unos segundos.</p>
         <p class="nota">Lo genera una Azure Function a partir de un mensaje en una cola: la web no espera a que termine.</p>`;

    res.send(pagina('Tu perfil', `
      <h1>Hola, ${escapar(r.alias)}</h1>
      <p class="nota">Clase ${escapar(r.codigoClase)} · ${new Date(r.fecha).toLocaleString('es-ES')}</p>
      <h2>Tu perfil de intereses</h2><table>${barras}</table>
      <h2>Grados que encajan contigo</h2><ol>${grados}</ol>
      <h2>Tu informe</h2>${informe}
      <p><a href="/">Hacer otro cuestionario</a></p>`));
  } catch (e) { next(e); }
});

app.get('/informe/:id.pdf', async (req, res, next) => {
  try {
    if (!/^[0-9a-f-]{36}$/.test(req.params.id)) return res.status(400).send('id no válido');
    const { contenedorBlobs } = clientes();
    const blob = contenedorBlobs.getBlobClient(`${req.params.id}.pdf`);
    if (!(await blob.exists())) return res.status(404).send('El informe aún no está listo');
    const descarga = await blob.download();
    res.setHeader('Content-Type', 'application/pdf');
    descarga.readableStreamBody.pipe(res);
  } catch (e) { next(e); }
});

app.get('/clase/:codigo', async (req, res, next) => {
  try {
    const codigo = req.params.codigo.toUpperCase();
    const { resultados } = clientes();
    // Consulta dentro de UNA partición (la de la clase): por eso la partition key es codigoClase.
    const { resources } = await resultados.items.query(
      { query: 'SELECT * FROM c WHERE c.codigoClase = @c ORDER BY c.fecha DESC', parameters: [{ name: '@c', value: codigo }] },
      { partitionKey: codigo },
    ).fetchAll();

    const filas = await Promise.all(resources.map(async (r) => {
      const top = DIMENSIONES.reduce((a, b) => (r.perfil[a] >= r.perfil[b] ? a : b));
      const pdf = (await informeExiste(r.id)) ? `<a href="/informe/${r.id}.pdf">PDF</a>` : 'pendiente';
      return `<tr><td><a href="/alumno/${encodeURIComponent(codigo)}/${r.id}">${escapar(r.alias)}</a></td><td>${top}</td><td>${escapar(r.grados[0]?.nombre || '')}</td><td>${pdf}</td></tr>`;
    }));

    res.send(pagina(`Clase ${codigo}`, `
      <h1>Panel del orientador · clase ${escapar(codigo)}</h1>
      <p>${resources.length} alumno(s) han completado el cuestionario.</p>
      <table><tr><th>Alias</th><th>Interés principal</th><th>Grado más afín</th><th>Informe</th></tr>${filas.join('')}</table>`));
  } catch (e) { next(e); }
});

// Solo para la demo: un mensaje sin perfil hace fallar a la Function.
// Tras 5 intentos, Azure lo mueve a la cola "informes-poison".
app.post('/demo/fallo', async (_req, res, next) => {
  try {
    await enviarACola({ id: `roto-${Date.now()}`, motivo: 'mensaje de prueba sin perfil' });
    res.send(pagina('Fallo enviado', '<p>Mensaje roto enviado. En 1-2 minutos aparecerá en la cola <b>informes-poison</b>.</p>'));
  } catch (e) { next(e); }
});

app.get('/demo', (_req, res) => res.send(pagina('Demo', `
  <h1>Demo de fallo</h1>
  <form method="post" action="/demo/fallo"><button>Enviar un mensaje roto a la cola</button></form>`)));

// Errores: se registran en el log de App Service y el usuario ve un mensaje simple.
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).send(pagina('Error', `<p>Algo ha fallado: ${escapar(err.message)}</p><a href="/">Volver</a>`));
});

app.listen(PORT, () => console.log(`Vocatio API escuchando en el puerto ${PORT} (Azure configurado: ${azureConfigurado()})`));
