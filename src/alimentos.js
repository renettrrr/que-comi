// Decide si lo que se escribió es un alimento ya guardado en alimentos_custom.

// Palabras que no dicen qué se comió: "me comí unos colchones" = "colchones".
// Las cantidades ("2", "medio") NO van aquí: cambian los macros.
const RELLENO = new Set((
  'me mi mis el la los las un una uno unos unas 1 de del al a en y con para por que lo le ' +
  'comi comer como tome tomar bebi beber desayune desayunar almorce almorzar cene cenar merende merendar ' +
  'acabo eche fue fueron era eran hoy ayer ahorita ahora hace rato manana tarde noche ' +
  'desayuno almuerzo comida cena merienda snack otro otra otros otras tambien ademas solo porcion'
).split(' '));

const CANTIDADES = new Set(
  'medio media dos tres cuatro cinco seis siete ocho nueve diez doble triple'.split(' ')
);
const esCantidad = (p) => /\d/.test(p) || CANTIDADES.has(p);
// Si el nombre guardado las trae, el texto también debe traerlas:
// "hamburguesa" no es "Hamburguesa sin queso".
const esObligatoria = (p) => esCantidad(p) || p === 'sin';

function palabras(texto) {
  const limpio = texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return [...new Set(limpio.match(/[a-z0-9]+(?:[.,/]\d+)?/g) ?? [])].filter((p) => !RELLENO.has(p));
}

// true si las palabras difieren en una sola letra (de más, de menos o cambiada).
function unaLetraDistinta(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}

function misma(a, b) {
  if (a === b) return true;
  if (esCantidad(a) || esCantidad(b)) return false;
  const [corta, larga] = a.length <= b.length ? [a, b] : [b, a];
  if (larga === `${corta}s` || larga === `${corta}es`) return true;
  // Errores de dedo, solo en palabras largas para no confundir alimentos.
  return corta.length >= 6 && a[0] === b[0] && unaLetraDistinta(a, b);
}

// Regresa el alimento que corresponde al texto, o undefined si no hay uno claro.
// - Todo lo que dice el texto debe estar en el nombre: si menciona algo más
//   ("leche con chocomilk") o una cantidad ("2 colchones"), no es el guardado.
// - El nombre puede traer más palabras ("colchones" -> "Colchones Bimbo"), pero
//   al menos la mitad deben estar en el texto.
export function elegirAlimento(texto, alimentos) {
  const dichas = palabras(texto);
  if (!dichas.length) return undefined;

  const candidatos = alimentos
    .map((alimento) => {
      const nombre = palabras(alimento.nombre);
      const faltan = nombre.filter((n) => !dichas.some((d) => misma(d, n)));
      const sobra = dichas.some((d) => !nombre.some((n) => misma(d, n)));
      const cobertura = nombre.length ? 1 - faltan.length / nombre.length : 0;
      return { alimento, clave: nombre.sort().join(' '), cobertura, valido: !sobra && !faltan.some(esObligatoria) };
    })
    .filter((c) => c.valido && c.cobertura >= 0.5)
    // Entre guardados repetidos gana el que tiene porción y luego el más nuevo.
    .sort((a, b) =>
      b.cobertura - a.cobertura ||
      Boolean(b.alimento.porcion) - Boolean(a.alimento.porcion) ||
      String(b.alimento.created_at).localeCompare(String(a.alimento.created_at)));

  const [mejor] = candidatos;
  // "leche" con "Leche entera" y "Leche light" guardadas: no se sabe cuál es.
  const ambiguo = mejor?.cobertura < 1 &&
    candidatos.some((c) => c.cobertura === mejor.cobertura && c.clave !== mejor.clave);
  return ambiguo ? undefined : mejor?.alimento;
}
