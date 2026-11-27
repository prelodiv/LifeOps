// Tabla local de calorías aproximadas por porción típica en Colombia.
// Sirve para sugerir calorías sin gastar IA, y la IA la consulta antes de estimar.
// Son valores de referencia redondeados; varían según la preparación.

export interface Food {
  name: string;
  portion: string;
  kcal: number;
  aliases?: string[];
}

export const FOODS: Food[] = [
  // Platos
  { name: 'Corrientazo / almuerzo ejecutivo', portion: '1 plato', kcal: 850, aliases: ['corrientazo', 'ejecutivo', 'almuerzo del dia'] },
  { name: 'Bandeja paisa', portion: '1 plato', kcal: 1400, aliases: ['bandeja'] },
  { name: 'Sancocho', portion: '1 plato', kcal: 450 },
  { name: 'Ajiaco', portion: '1 plato', kcal: 500 },
  { name: 'Arroz con pollo', portion: '1 plato', kcal: 650 },
  { name: 'Hamburguesa', portion: '1 unidad', kcal: 650, aliases: ['burger'] },
  { name: 'Perro caliente', portion: '1 unidad', kcal: 450, aliases: ['perro'] },
  { name: 'Pizza', portion: '1 porción', kcal: 285 },
  { name: 'Salchipapa', portion: '1 porción', kcal: 750 },
  { name: 'Pollo asado', portion: '1/4 de pollo', kcal: 450 },
  { name: 'Sushi', portion: '8 piezas', kcal: 350 },
  { name: 'Ensalada', portion: '1 plato', kcal: 150 },
  { name: 'Sopa de verduras', portion: '1 plato', kcal: 150, aliases: ['sopa'] },
  { name: 'Lentejas', portion: '1 taza', kcal: 230 },
  { name: 'Frijoles', portion: '1 taza', kcal: 250, aliases: ['frisoles'] },
  // Bases
  { name: 'Arroz blanco', portion: '1 taza', kcal: 205, aliases: ['arroz'] },
  { name: 'Pasta', portion: '1 taza cocida', kcal: 220, aliases: ['espagueti', 'spaghetti'] },
  { name: 'Papa cocida', portion: '1 mediana', kcal: 130, aliases: ['papa'] },
  { name: 'Papas fritas', portion: '1 porción mediana', kcal: 365, aliases: ['papitas'] },
  { name: 'Patacón', portion: '1 unidad', kcal: 180, aliases: ['patacon'] },
  { name: 'Plátano maduro', portion: '1/2 plátano', kcal: 200, aliases: ['maduro', 'tajadas'] },
  { name: 'Yuca', portion: '1 trozo', kcal: 160 },
  { name: 'Arepa', portion: '1 mediana', kcal: 180 },
  { name: 'Arepa con queso', portion: '1 unidad', kcal: 300 },
  { name: 'Pan', portion: '1 unidad', kcal: 120, aliases: ['pan blanco', 'pan tajado'] },
  { name: 'Avena en hojuelas', portion: '1/2 taza', kcal: 150, aliases: ['avena'] },
  // Proteínas
  { name: 'Pechuga de pollo', portion: '150 g', kcal: 250, aliases: ['pollo', 'pechuga'] },
  { name: 'Carne de res', portion: '150 g', kcal: 330, aliases: ['carne', 'res', 'bistec'] },
  { name: 'Cerdo', portion: '150 g', kcal: 360, aliases: ['chuleta', 'lomo de cerdo'] },
  { name: 'Chicharrón', portion: '100 g', kcal: 540, aliases: ['chicharron'] },
  { name: 'Huevo', portion: '1 unidad', kcal: 75, aliases: ['huevos'] },
  { name: 'Huevo frito', portion: '1 unidad', kcal: 95 },
  { name: 'Atún en agua', portion: '1 lata', kcal: 120, aliases: ['atun'] },
  { name: 'Pescado', portion: '150 g', kcal: 200, aliases: ['tilapia', 'mojarra'] },
  { name: 'Salchicha', portion: '1 unidad', kcal: 150 },
  { name: 'Chorizo', portion: '1 unidad', kcal: 280 },
  { name: 'Queso', portion: '1 tajada (30 g)', kcal: 100, aliases: ['queso campesino'] },
  { name: 'Jamón', portion: '2 tajadas', kcal: 70, aliases: ['jamon'] },
  { name: 'Proteína en polvo', portion: '1 scoop', kcal: 120, aliases: ['whey', 'proteina'] },
  // Mecato
  { name: 'Empanada', portion: '1 unidad', kcal: 250, aliases: ['empanadas'] },
  { name: 'Buñuelo', portion: '1 unidad', kcal: 180, aliases: ['bunuelo'] },
  { name: 'Pandebono', portion: '1 unidad', kcal: 170 },
  { name: 'Almojábana', portion: '1 unidad', kcal: 190, aliases: ['almojabana'] },
  { name: 'Papas de paquete', portion: '1 paquete', kcal: 230, aliases: ['papas de paquete', 'chips'] },
  { name: 'Chocolatina', portion: '1 unidad', kcal: 230, aliases: ['chocolate'] },
  { name: 'Galletas', portion: '1 paquete pequeño', kcal: 200 },
  { name: 'Helado', portion: '1 bola', kcal: 140 },
  { name: 'Pastel / torta', portion: '1 porción', kcal: 350, aliases: ['torta', 'ponque'] },
  { name: 'Barra de proteína', portion: '1 unidad', kcal: 200 },
  // Frutas
  { name: 'Banano', portion: '1 unidad', kcal: 105, aliases: ['banana'] },
  { name: 'Manzana', portion: '1 unidad', kcal: 95 },
  { name: 'Mango', portion: '1 unidad', kcal: 200 },
  { name: 'Aguacate', portion: '1/2 unidad', kcal: 160 },
  { name: 'Fresas', portion: '1 taza', kcal: 50 },
  // Bebidas
  { name: 'Gaseosa', portion: '400 ml', kcal: 170, aliases: ['coca cola', 'gaseosa', 'cola'] },
  { name: 'Jugo natural en agua', portion: '1 vaso', kcal: 90, aliases: ['jugo'] },
  { name: 'Jugo en leche', portion: '1 vaso', kcal: 200 },
  { name: 'Café con leche', portion: '1 taza', kcal: 90, aliases: ['cafe con leche', 'perico'] },
  { name: 'Tinto', portion: '1 pocillo', kcal: 5, aliases: ['cafe'] },
  { name: 'Chocolate en leche', portion: '1 taza', kcal: 200 },
  { name: 'Leche entera', portion: '1 vaso', kcal: 150, aliases: ['leche'] },
  { name: 'Cerveza', portion: '330 ml', kcal: 150, aliases: ['pola'] },
  { name: 'Aguardiente', portion: '1 trago', kcal: 75, aliases: ['guaro'] },
  { name: 'Bebida energizante', portion: '1 lata', kcal: 110, aliases: ['monster', 'red bull', 'vive 100'] },
  { name: 'Batido de proteína', portion: '1 vaso', kcal: 250, aliases: ['batido'] },
];

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();

/** Busca alimentos que aparezcan en el texto ("arroz con pollo y un huevo" → varias coincidencias). */
export function findFoods(text: string, limit = 6): Food[] {
  const q = normalize(text);
  if (q.length < 3) return [];
  const scored = FOODS.map((f) => {
    const names = [f.name, ...(f.aliases ?? [])].map(normalize);
    // Coincidencia exacta de un nombre completo dentro del texto pesa más que una parcial.
    const full = names.some((n) => q.includes(n)) ? 2 : 0;
    const partial = names.some((n) => n.includes(q) || q.split(/\s+/).some((w) => w.length > 3 && n.startsWith(w))) ? 1 : 0;
    return { f, score: full + partial };
  }).filter((x) => x.score > 0);
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.f);
}
