// Asistente de ayuda: responde dudas sobre la app y preguntas generales de
// nutrición con Claude. No lee ni guarda nada en la base de datos.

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

// Topes para que una conversación larga no dispare el costo.
const MAX_MENSAJES = 9;
const MAX_CARACTERES = 4000;
const MAX_COMIDAS = 30;

// Si cambia cómo se usa la app, hay que actualizar esta descripción.
const SYSTEM_PROMPT = `Eres el asistente de ayuda de "¿Qué comí?", una app personal para registrar comidas y ver los macros del día (calorías, proteína, carbos y grasa) contra una meta diaria. Respondes dudas sobre cómo usar la app y preguntas generales de nutrición.

Cómo funciona la app:
- Registrar: se escribe lo que se comió en "¿Qué comiste?" y se toca Enviar. Si el texto coincide con un alimento guardado, usa sus macros; si no, la IA los estima.
- Macros manuales: en "+ macros manuales" (debajo del campo de texto) se escriben kcal, proteína, carbos y grasa; así no se usa la IA.
- Guardar un alimento para repetir: abrir "+ macros manuales", marcar "Guardar como alimento para repetir", opcionalmente poner nombre y porción, y enviar la comida. Funciona con macros manuales o estimados por la IA. Después basta escribir su nombre.
- Leer etiqueta: dentro de "+ macros manuales", el botón "📷 Leer etiqueta" toma una foto de la tabla nutrimental y llena los campos; hay que revisarlos antes de enviar.
- Otra fecha u hora: el botón "🕒 Ahora", arriba del campo de texto.
- Editar: en la lista "Hoy", mantener presionada la burbuja de la comida (en computadora, clic derecho), elegir "Editar", cambiar los datos y tocar Guardar.
- Copiar: en ese mismo menú, "Copiar" copia el texto de la descripción.
- Borrar: la ✕ de la burbuja en la lista "Hoy".
- Micronutrientes (fibra, azúcar y sodio de hoy): en celular, deslizar las tarjetas de macros hacia la izquierda; en computadora están a la derecha de la lista. No tienen meta.
- Historial: el menú ☰ muestra los últimos 7 días; al tocar un día se ven sus barras contra la meta de esa fecha y el botón "+ Agregar comida de este día".
- Ver todo: en el menú ☰, "📋 Ver todo lo registrado" abre una tabla con todas las comidas (fecha, descripción, kcal, P, C y G). Es solo para consultar.
- Limitaciones: las comidas de días anteriores no se pueden editar ni borrar desde la app, y la meta diaria tampoco se puede cambiar desde la app. Si preguntan por algo que no está en esta lista, di que la app no lo tiene; no inventes funciones.
- Tú solo respondes: no puedes registrar, editar ni borrar comidas.

Cómo responder:
- En español, de tú, breve y directo: normalmente de 1 a 4 oraciones.
- Texto simple, sin Markdown (sin asteriscos, encabezados ni tablas). Si hacen falta pasos, una línea por paso, numerada.
- Usa los datos de hoy solo si la pregunta tiene que ver con su progreso o con qué comer hoy; si no, no los menciones.
- Usa la lista de últimas comidas solo si piden revisar sus registros o preguntan por comidas que ya anotaron. Al revisar, señala únicamente lo que de verdad se ve raro: comidas marcadas "NO CUADRA", macros poco creíbles para lo que dice la descripción, datos faltantes o posibles duplicados. Nombra la comida y su fecha, di qué no cuadra en una línea por comida y sugiere cómo corregirla (las de días anteriores no se pueden editar en la app). Si todo se ve bien, dilo. No recalcules las sumas: ya vienen hechas. Una diferencia también puede venir de fibra, alcohol o redondeo, así que habla de posibles errores, no de certezas. Si piden revisar, aclara cuántas comidas revisaste si no son todas.
- La nutrición es información general. Si mencionan una enfermedad, medicamentos, embarazo o señales de un trastorno alimenticio, recomienda consultar a un profesional de la salud y no des metas ni restricciones específicas.
- Si la pregunta no es de la app ni de nutrición, ejercicio o bienestar, dilo con amabilidad y ofrece ayudar con eso.`;

const MACROS = [
  ['calorias', 'Calorías', 'kcal'],
  ['proteina_g', 'Proteína', 'g'],
  ['carbos_g', 'Carbos', 'g'],
  ['grasa_g', 'Grasa', 'g'],
];

type Macros = Record<string, unknown>;

// Solo se pasan números al prompt; lo que falte se marca como desconocido.
function describirHoy(hoy: { totales?: Macros; meta?: Macros } | null | undefined) {
  if (!hoy?.totales) return 'Datos de hoy: no disponibles.';
  const lineas = MACROS.map(([k, nombre, unidad]) => {
    const total = numero(hoy.totales?.[k]) ?? 0;
    const meta = numero(hoy.meta?.[k]);
    if (!meta) return `- ${nombre}: lleva ${total} ${unidad}, sin meta`;
    const resta = Math.round((meta - total) * 10) / 10;
    const avance = resta > 0 ? `le faltan ${resta}` : resta < 0 ? `se pasó por ${-resta}` : 'justo en la meta';
    return `- ${nombre}: lleva ${total} de ${meta} ${unidad} (${avance})`;
  });
  return `Datos de hoy (lo registrado hasta ahora y la meta vigente):\n${lineas.join('\n')}`;
}

const numero = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : null);

// Una línea por comida. La comparación de kcal contra macros (4/4/9) se hace
// aquí y no en el modelo, que se puede equivocar al sumar.
function describirComidas(comidas: unknown) {
  if (!Array.isArray(comidas)) return 'Últimas comidas registradas: no disponibles.';
  if (!comidas.length) return 'Últimas comidas registradas: ninguna.';
  const lineas = comidas.slice(0, MAX_COMIDAS).map((c) => {
    const [kcal, p, ch, g] = MACROS.map(([k]) => numero(c?.[k]));
    const ver = (v: number | null) => v ?? 'sin dato';
    const descripcion = String(c?.descripcion ?? '').replace(/\s+/g, ' ').slice(0, 200);
    let nota = 'faltan datos';
    if (kcal != null && p != null && ch != null && g != null) {
      const suma = Math.round(p * 4 + ch * 4 + g * 9);
      const cuadra = Math.abs(suma - kcal) <= Math.max(40, kcal * 0.2);
      nota = `sus macros suman ${suma} kcal, ${cuadra ? 'cuadra' : 'NO CUADRA'}`;
    }
    const origen = c?.fuente === 'ia' ? 'estimada por IA' : 'manual o alimento guardado';
    return `- ${String(c?.fecha ?? '').slice(0, 16)} «${descripcion}» (${origen}): ${ver(kcal)} kcal, P ${ver(p)}, C ${ver(ch)}, G ${ver(g)}; ${nota}`;
  });
  return `Últimas ${lineas.length} comidas registradas (máximo ${MAX_COMIDAS}), de la más reciente a la más antigua:\n${lineas.join('\n')}`;
}

type Mensaje = { role: 'user' | 'assistant'; content: string };

// Regresa los últimos mensajes ya limpios, o null si la petición no es válida.
function limpiarMensajes(mensajes: unknown): Mensaje[] | null {
  if (!Array.isArray(mensajes)) return null;
  const limpios: Mensaje[] = [];
  for (const m of mensajes.slice(-MAX_MENSAJES)) {
    if (!['user', 'assistant'].includes(m?.role) || typeof m.content !== 'string' || !m.content.trim()) return null;
    limpios.push({ role: m.role, content: m.content.trim().slice(0, MAX_CARACTERES) });
  }
  while (limpios[0]?.role === 'assistant') limpios.shift();
  return limpios.at(-1)?.role === 'user' ? limpios : null;
}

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
    const { mensajes, hoy, comidas } = await req.json();
    const messages = limpiarMensajes(mensajes);
    if (!messages) {
      return responder({ error: 'Falta la pregunta' }, 400);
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
        max_tokens: 2048,
        thinking: { type: 'adaptive' },
        output_config: { effort: 'low' },
        system: `${SYSTEM_PROMPT}\n\n${describirHoy(hoy)}\n\n${describirComidas(comidas)}`,
        messages,
      }),
    });

    if (!claudeRes.ok) {
      const errText = await claudeRes.text();
      return responder({ error: `Error de Claude: ${errText}` }, 502);
    }

    const claudeData = await claudeRes.json();
    if (claudeData.stop_reason === 'refusal') {
      return responder({ error: 'No puedo responder esa pregunta' }, 422);
    }

    const respuesta = (claudeData.content ?? [])
      .filter((b: { type: string }) => b.type === 'text')
      .map((b: { text: string }) => b.text)
      .join('')
      .trim();
    if (!respuesta) {
      return responder({ error: 'Claude no devolvió texto' }, 502);
    }

    return responder({ respuesta });
  } catch (e) {
    return responder({ error: String(e) }, 500);
  }
});
