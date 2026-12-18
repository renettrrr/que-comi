// Lee la tabla de información nutrimental de la foto de una etiqueta con Claude
// y regresa los valores por porción. No guarda nada en la base de datos.

const CLAUDE_MODEL = 'claude-haiku-5-5';

// Orígenes permitidos, separados por comas, en el secreto ALLOWED_ORIGINS
// (ej. "https://que-comi.vercel.app,http://localhost:5173").
// Si el secreto no existe se acepta cualquier origen.
const ORIGENES = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

function origenPermitido(req: Request) {
  return ORIGENES.length === 0 || ORIGENES.includes(req.headers.get('Origin') ?? '');
}

function corsHeaders(req: Request): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Vary': 'Origin',
  };
  if (ORIGENES.length === 0) headers['Access-Control-Allow-Origin'] = '*';
  else if (origenPermitido(req)) headers['Access-Control-Allow-Origin'] = req.headers.get('Origin')!;
  return headers;
}

const TIPOS_IMAGEN = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
// La API acepta imágenes de hasta 5 MB; en base64 eso son ~6.7 M caracteres.
const MAX_BASE64 = 6_900_000;

const SYSTEM_PROMPT = `Eres un asistente que lee etiquetas de información nutrimental de productos empacados (por ejemplo tablas mexicanas bajo la NOM-051, o "Nutrition Facts").
Lee la tabla de la foto y reporta los valores POR PORCIÓN, tal como vienen impresos; no los recalcules ni los estimes.
- Si la tabla tiene columna por porción, usa esa. Si solo trae "por 100 g" o "por 100 ml", usa esos valores y pon esa cantidad como porcion.
- nombre: el nombre del producto si se alcanza a leer en la foto; si no, null.
- porcion: el tamaño de porción como viene impreso, por ejemplo "1 scoop (30g)".
- calorias en kcal (si solo hay kJ, divide entre 4.184). sodio_mg en miligramos (si viene en g, multiplica por 1000).
- carbos_g son los carbohidratos totales (hidratos de carbono disponibles); azucar_g son los azúcares totales.
- Si un campo no aparece o no se puede leer con claridad, regrésalo como null. No adivines.`;

const nulo = (tipo: string) => ({ type: [tipo, 'null'] });

const ESQUEMA = {
  type: 'object',
  properties: {
    nombre: nulo('string'),
    porcion: nulo('string'),
    calorias: nulo('number'),
    proteina_g: nulo('number'),
    carbos_g: nulo('number'),
    grasa_g: nulo('number'),
    fibra_g: nulo('number'),
    azucar_g: nulo('number'),
    sodio_mg: nulo('number'),
  },
  required: ['nombre', 'porcion', 'calorias', 'proteina_g', 'carbos_g', 'grasa_g', 'fibra_g', 'azucar_g', 'sodio_mg'],
  additionalProperties: false,
};

Deno.serve(async (req) => {
  const cors = corsHeaders(req);
  const responder = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });

  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: cors });
  }
  // Rechaza antes de llamar a Claude si la petición viene de otro sitio.
  if (!origenPermitido(req)) {
    return responder({ error: 'Origen no permitido' }, 403);
  }

  try {
    const { imagen, media_type } = await req.json();
    if (!imagen || typeof imagen !== 'string') {
      return responder({ error: 'Falta la imagen' }, 400);
    }
    if (!TIPOS_IMAGEN.includes(media_type)) {
      return responder({ error: `Formato de imagen no soportado: ${media_type}` }, 400);
    }
    if (imagen.length > MAX_BASE64) {
      return responder({ error: 'La imagen es demasiado grande (máx. 5 MB)' }, 413);
    }

    const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
    if (!apiKey) {
      return responder({ error: 'ANTHROPIC_API_KEY no configurada' }, 500);
    }

    const claudeRes = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: CLAUDE_MODEL,
        max_tokens: 4096,
        thinking: { type: 'adaptive' },
        output_config: {
          effort: 'medium',
          format: { type: 'json_schema', schema: ESQUEMA },
        },
        system: SYSTEM_PROMPT,
        messages: [{
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type, data: imagen } },
            { type: 'text', text: 'Lee la información nutrimental de esta etiqueta.' },
          ],
        }],
      }),
    });

    if (!claudeRes.ok) {
      const errText = await claudeRes.text();
      return responder({ error: `Error de Claude: ${errText}` }, 502);
    }

    const claudeData = await claudeRes.json();
    if (claudeData.stop_reason === 'refusal') {
      return responder({ error: 'Claude no pudo procesar esta imagen' }, 422);
    }
    if (claudeData.stop_reason === 'max_tokens') {
      return responder({ error: 'La respuesta de Claude quedó incompleta' }, 502);
    }

    const textoRespuesta = claudeData.content?.find((b: { type: string }) => b.type === 'text')?.text;
    if (!textoRespuesta) {
      return responder({ error: 'Claude no devolvió texto' }, 502);
    }

    let etiqueta;
    try {
      etiqueta = JSON.parse(textoRespuesta);
    } catch {
      return responder({ error: 'Claude no devolvió JSON válido', raw: textoRespuesta }, 502);
    }

    const campos = ['calorias', 'proteina_g', 'carbos_g', 'grasa_g'];
    if (campos.every((k) => etiqueta[k] == null)) {
      return responder({ error: 'No se encontró una tabla nutrimental legible en la foto' }, 422);
    }

    return responder({ etiqueta });
  } catch (e) {
    return responder({ error: String(e) }, 500);
  }
});
