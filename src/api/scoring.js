// Motor de puntuación simplificado de Vocatio.
//
// Idea: el alumno valora 12 frases del 1 al 5. Cada frase pertenece a una de
// las 6 dimensiones de interés (basadas en el modelo RIASEC). La media de cada
// dimensión, pasada a 0-100, es su perfil. Después comparamos ese perfil con el
// perfil de cada grado del catálogo (similitud del coseno) y nos quedamos con
// los 3 más parecidos.
//
// La versión real de Vocatio usa un catálogo de 982 grados; aquí hay una
// muestra pequeña e inventada, suficiente para el proyecto.

const DIMENSIONES = ['Manos', 'Cabeza', 'Arte', 'Gente', 'Mando', 'Orden'];

const PREGUNTAS = [
  { id: 'p1', dim: 'Manos', texto: 'Me gusta arreglar, montar o construir cosas con las manos.' },
  { id: 'p2', dim: 'Manos', texto: 'Prefiero aprender haciendo que leyendo.' },
  { id: 'p3', dim: 'Cabeza', texto: 'Disfruto resolviendo problemas de lógica o de matemáticas.' },
  { id: 'p4', dim: 'Cabeza', texto: 'Me pregunto cómo funcionan las cosas y busco la respuesta.' },
  { id: 'p5', dim: 'Arte', texto: 'Me gusta dibujar, escribir, hacer música o diseñar.' },
  { id: 'p6', dim: 'Arte', texto: 'Prefiero las tareas donde puedo ser original.' },
  { id: 'p7', dim: 'Gente', texto: 'Me gusta ayudar a otras personas con sus problemas.' },
  { id: 'p8', dim: 'Gente', texto: 'Se me da bien explicar cosas a los demás.' },
  { id: 'p9', dim: 'Mando', texto: 'Me gusta liderar un grupo y tomar decisiones.' },
  { id: 'p10', dim: 'Mando', texto: 'Me veo convenciendo a otros o montando un negocio.' },
  { id: 'p11', dim: 'Orden', texto: 'Me gusta tener las cosas organizadas y planificadas.' },
  { id: 'p12', dim: 'Orden', texto: 'Disfruto trabajando con datos, tablas o números.' },
];

// Cada grado tiene un perfil: cuánto pesa cada dimensión (0 a 1),
// en el mismo orden que DIMENSIONES.
const CATALOGO = [
  { nombre: 'Ingeniería Informática', perfil: [0.5, 1.0, 0.3, 0.1, 0.2, 0.6] },
  { nombre: 'Matemáticas', perfil: [0.1, 1.0, 0.2, 0.1, 0.1, 0.8] },
  { nombre: 'Física', perfil: [0.4, 1.0, 0.2, 0.1, 0.1, 0.5] },
  { nombre: 'Ingeniería Mecánica', perfil: [1.0, 0.8, 0.2, 0.1, 0.2, 0.5] },
  { nombre: 'Arquitectura', perfil: [0.6, 0.6, 1.0, 0.2, 0.3, 0.5] },
  { nombre: 'Bellas Artes', perfil: [0.6, 0.2, 1.0, 0.2, 0.1, 0.1] },
  { nombre: 'Diseño', perfil: [0.4, 0.3, 1.0, 0.3, 0.4, 0.3] },
  { nombre: 'Periodismo', perfil: [0.1, 0.4, 0.8, 0.7, 0.5, 0.2] },
  { nombre: 'Medicina', perfil: [0.5, 0.9, 0.1, 1.0, 0.3, 0.5] },
  { nombre: 'Enfermería', perfil: [0.6, 0.5, 0.1, 1.0, 0.2, 0.5] },
  { nombre: 'Psicología', perfil: [0.1, 0.7, 0.3, 1.0, 0.2, 0.3] },
  { nombre: 'Magisterio', perfil: [0.3, 0.4, 0.5, 1.0, 0.4, 0.4] },
  { nombre: 'Derecho', perfil: [0.1, 0.6, 0.2, 0.6, 0.8, 0.7] },
  { nombre: 'Administración de Empresas', perfil: [0.1, 0.5, 0.2, 0.5, 1.0, 0.7] },
  { nombre: 'Marketing', perfil: [0.1, 0.3, 0.7, 0.6, 0.9, 0.4] },
  { nombre: 'Economía', perfil: [0.1, 0.8, 0.1, 0.3, 0.6, 0.9] },
  { nombre: 'Contabilidad y Finanzas', perfil: [0.1, 0.6, 0.1, 0.2, 0.5, 1.0] },
  { nombre: 'Ciencias de la Actividad Física y del Deporte', perfil: [1.0, 0.3, 0.1, 0.8, 0.4, 0.3] },
];

// respuestas: { p1: '4', p2: '5', ... }  ->  { Manos: 88, Cabeza: 50, ... }
function calcularPerfil(respuestas) {
  const perfil = {};
  for (const dim of DIMENSIONES) {
    const valores = PREGUNTAS
      .filter((p) => p.dim === dim)
      .map((p) => Number(respuestas[p.id]));
    if (valores.some((v) => !Number.isInteger(v) || v < 1 || v > 5)) {
      throw new Error('Faltan respuestas o hay valores fuera de 1-5');
    }
    const media = valores.reduce((a, b) => a + b, 0) / valores.length;
    perfil[dim] = Math.round(((media - 1) / 4) * 100); // 1..5 -> 0..100
  }
  return perfil;
}

function coseno(a, b) {
  let prod = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    prod += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na === 0 || nb === 0 ? 0 : prod / (Math.sqrt(na) * Math.sqrt(nb));
}

// Devuelve los n grados más afines: [{ nombre, afinidad: 0-100 }, ...]
function recomendarGrados(perfil, n = 3) {
  const vector = DIMENSIONES.map((d) => perfil[d]);
  return CATALOGO
    .map((g) => ({ nombre: g.nombre, afinidad: Math.round(coseno(vector, g.perfil) * 100) }))
    .sort((a, b) => b.afinidad - a.afinidad)
    .slice(0, n);
}

module.exports = { DIMENSIONES, PREGUNTAS, calcularPerfil, recomendarGrados };
