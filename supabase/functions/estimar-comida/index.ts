import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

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

const SYSTEM_PROMPT = `Eres un nutriologo. El usuario te describe en texto libre, en espanol, lo que acaba de comer.
Estima los valores nutricionales totales de esa comida (sumando todo lo que describe): calorias en kcal, proteina_g, carbos_g, grasa_g, fibra_g y azucar_g en gramos, y sodio_mg en miligramos.
Usa tu mejor estimacion basada en porciones tipicas mexicanas cuando no se den cantidades exactas. Todos los numeros deben ser razonables (no negativos, no absurdamente grandes).`;

// Structured outputs: la API garantiza que la respuesta sea un JSON con esta forma.
const ESQUEMA = {
  type: 'object',
  properties: {
    calorias: { type: 'number' },
    proteina_g: { type: 'number' },
    carbos_g: { type: 'number' },
    grasa_g: { type: 'number' },
    fibra_g: { type: 'number' },
    azucar_g: { type: 'number' },
    sodio_mg: { type: 'number' },
  },
  required: ['calorias', 'proteina_g', 'carbos_g', 'grasa_g', 'fibra_g', 'azucar_g', 'sodio_mg'],
  additionalProperties: false,
};

Deno.serve(async (req) => {
  const cors = corsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: cors });
  }
  // Rechaza antes de llamar a Claude si la petición viene de otro sitio.
  if (!origenPermitido(req)) {
    return new Response(JSON.stringify({ error: 'Origen no permitido' }), {
      status: 403,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
  }

  try {
    const { descripcion, fecha_hora } = await req.json();
    if (!descripcion || typeof descripcion !== 'string') {
      return new Response(JSON.stringify({ error: 'Falta descripcion' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    // Opcional: para registrar una comida de otro momento. Sin ella, la tabla usa now().
    if (fecha_hora != null && (typeof fecha_hora !== 'string' || Number.isNaN(Date.parse(fecha_hora)))) {
      return new Response(JSON.stringify({ error: 'fecha_hora no es una fecha valida' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
    if (!apiKey) {
      return new Response(JSON.stringify({ error: 'ANTHROPIC_API_KEY no configurada' }), {
        status: 500,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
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
        max_tokens: 2048,
        thinking: { type: 'adaptive' },
        output_config: {
          effort: 'low',
          format: { type: 'json_schema', schema: ESQUEMA },
        },
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: descripcion }],
      }),
    });

    if (!claudeRes.ok) {
      const errText = await claudeRes.text();
      return new Response(JSON.stringify({ error: `Error de Claude: ${errText}` }), {
        status: 502,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const claudeData = await claudeRes.json();
    if (claudeData.stop_reason === 'refusal') {
      return new Response(JSON.stringify({ error: 'Claude no pudo estimar esta comida' }), {
        status: 422,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }
    if (claudeData.stop_reason === 'max_tokens') {
      return new Response(JSON.stringify({ error: 'La respuesta de Claude quedo incompleta' }), {
        status: 502,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const bloqueTexto = claudeData.content?.find((b) => b.type === 'text');
    const textoRespuesta = bloqueTexto?.text;

    if (!textoRespuesta) {
      return new Response(JSON.stringify({ error: 'Claude no devolvio texto', raw: claudeData }), {
        status: 502,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    let macros;
    try {
      macros = JSON.parse(textoRespuesta);
    } catch {
      return new Response(JSON.stringify({ error: 'Claude no devolvio JSON valido', raw: textoRespuesta }), {
        status: 502,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    const { data, error } = await supabase
      .from('comidas')
      .insert({
        descripcion,
        fuente: 'ia',
        ...(fecha_hora ? { fecha_hora: new Date(fecha_hora).toISOString() } : {}),
        calorias: macros.calorias ?? null,
        proteina_g: macros.proteina_g ?? null,
        carbos_g: macros.carbos_g ?? null,
        grasa_g: macros.grasa_g ?? null,
        fibra_g: macros.fibra_g ?? null,
        azucar_g: macros.azucar_g ?? null,
        sodio_mg: macros.sodio_mg ?? null,
      })
      .select()
      .single();

    if (error) {
      return new Response(JSON.stringify({ error: `Error al guardar: ${error.message}` }), {
        status: 500,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ comida: data }), {
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
  }
});
