import { supabase } from './supabase.js';

const $ = (id) => document.getElementById(id);

// Chat de ayuda del menú ☰. La conversación vive en memoria: no se guarda.
// contexto() regresa { hoy, comidas }: los totales y la meta del día, y las
// últimas comidas registradas (null lo que no se haya podido cargar).
export function iniciarAyuda({ contexto, mensajeDeError }) {
  const form = $('ayuda-form');
  const campo = $('ayuda-texto');
  const enviar = $('ayuda-enviar');
  const chat = $('ayuda-mensajes');
  const conversacion = [];

  function agregar(clase, texto) {
    const li = document.createElement('li');
    li.className = `mensaje ${clase}`;
    li.textContent = texto;
    chat.append(li);
    return li;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pregunta = campo.value.trim();
    if (!pregunta || enviar.disabled) return;

    enviar.disabled = true;
    chat.querySelector('.mensaje-error')?.remove();
    const burbuja = agregar('mensaje-mio', pregunta);
    const espera = agregar('mensaje-espera', 'Pensando…');
    burbuja.scrollIntoView({ block: 'start' });
    campo.value = '';
    conversacion.push({ role: 'user', content: pregunta });

    let fallo = null;
    try {
      const { data, error } = await supabase.functions.invoke('asistente', {
        body: { mensajes: conversacion.slice(-9), ...(await contexto()) }
      });
      if (error || !data?.respuesta) {
        fallo = await mensajeDeError(error, data);
      } else {
        conversacion.push({ role: 'assistant', content: data.respuesta });
        espera.remove();
        agregar('', data.respuesta);
        // La pregunta queda arriba para leer la respuesta desde el principio.
        burbuja.scrollIntoView({ block: 'start' });
      }
    } catch (err) {
      fallo = err.message;
    } finally {
      enviar.disabled = false;
    }

    if (fallo) {
      // La pregunta vuelve al campo para poder reintentar.
      conversacion.pop();
      espera.remove();
      burbuja.remove();
      if (!campo.value) campo.value = pregunta;
      agregar('mensaje-error', `No se pudo responder: ${fallo}`).scrollIntoView({ block: 'start' });
    }
  });
}
