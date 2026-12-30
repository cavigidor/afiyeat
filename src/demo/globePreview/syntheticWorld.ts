// CP22A My World preview: SYNTHETIC records, invented for the demo and clearly labelled as such. They are
// shaped exactly like the person's real records (AchievementData) so they go through the same adapter
// (lib/globe/world.ts) CP22B will use with real, owner-scoped data. Demo builds only.
import type { AchievementData, ItemRow } from '@/lib/achievements/compute';

export type WorldDistribution = 'empty' | 'limited' | 'substantial' | 'incomplete' | 'regional';

type Spec = { name: string; done: boolean; field?: string; address?: string };

const LISTS = [
  { id: 'syn-travel', icon: '🌍', name: 'Travel (synthetic)', statuses: ['Planned', 'Visited'] },
  { id: 'syn-food', icon: '🍽️', name: 'Restaurants (synthetic)', statuses: ['Want to Go', 'Been'] },
  { id: 'syn-coffee', icon: '🫘', name: 'Coffee (synthetic)', statuses: ['Want to Try', 'Tried'] },
  { id: 'syn-food-2', icon: '🍽️', name: 'Date nights (synthetic)', statuses: ['Want to Go', 'Been'] },
  // CP26: wines, for regional highlighting (synthetic).
  { id: 'syn-wine', icon: '🍷', name: 'Cellar (synthetic)', statuses: ['Want to Try', 'Tried'] },
  { id: 'syn-wine-2', icon: '🍷', name: 'Wish list (synthetic)', statuses: ['Want to Try', 'Tried'] },
] as const;

const FIELD: Record<string, string> = { 'syn-travel': 'c_country', 'syn-food': 'c_cuisine', 'syn-food-2': 'c_cuisine', 'syn-coffee': 'c_origin', 'syn-wine': 'c_region', 'syn-wine-2': 'c_region' };

const T = (name: string, country: string | undefined, done = true): Spec => ({ name, done, field: country });

const TRAVEL_LIMITED: Spec[] = [T('Kyoto', 'Japan'), T('Lisbon', 'Portugal'), T('Cappadocia', 'Türkiye'), T('Reykjavík', 'Iceland', false)];
const TRAVEL_SUBSTANTIAL: Spec[] = [
  ...TRAVEL_LIMITED,
  T('Rome', 'Italy'), T('Florence', 'Italy'), T('Venice', 'Italy'), T('Amalfi Coast', 'Italy'), T('Sicily', 'Italy', false), T('Lake Como', 'Italy', false),
  T('Paris', 'France'), T('Barcelona', 'Spain'), T('Athens', 'Greece'), T('Santorini', 'Greece'), T('Istanbul', 'Türkiye'), T('Marrakesh', 'Morocco'),
  T('Cairo', 'Egypt'), T('Petra', 'Jordan'), T('Dubai', 'United Arab Emirates'), T('Delhi', 'India'), T('Kathmandu', 'Nepal'),
  T('Bangkok', 'Thailand'), T('Bali', 'Indonesia'), T('Manila', 'Philippines'), T('Singapore', 'Singapore'), T('Tokyo', 'Japan'),
  T('Seoul', 'South Korea'), T('Sydney', 'Australia'), T('Queenstown', 'New Zealand'), T('Nadi', 'Fiji'), T('Cusco', 'Peru'),
  T('Patagonia', 'Chile'), T('Mexico City', 'Mexico'), T('New York', 'United States'), T('Banff', 'Canada'), T('Reykjavík', 'Iceland'),
  T('Valletta', 'Malta'), T('Vatican Museums', 'Vatican City'), T('Monte Carlo', 'Monaco'), T('Malé', 'Maldives'), T('Tromsø', 'Norway'),
  T('Cape Town', 'South Africa'), T('Zanzibar', 'Tanzania'), T('Nairobi', 'Kenya', false), T('Hanoi', 'Vietnam', false),
];

const C = (name: string, cuisine: string | undefined, done = true, address?: string): Spec => ({ name, done, field: cuisine, address });
const FOOD_LIMITED: Spec[] = [C('Sushi Kaz', 'Japanese', true, 'Chicago, IL'), C('Trattoria Nonna', 'Italian', true, 'Chicago, IL'), C('Taqueria Sol', 'Mexican'), C('Baan Thai', 'Thai'), C('Ramen Ya', 'Japanese', false)];
const FOOD_SUBSTANTIAL: Spec[] = [
  ...FOOD_LIMITED,
  C('Izakaya Mori', 'Japanese'), C('Kappo Hana', 'Japanese'), C('Soba House', 'Japanese'), C('Tempura Ten', 'Japanese'), C('Yakitori Bar', 'Japanese'),
  C('Omakase 8', 'Japanese'), C('Udon Kobo', 'Japanese', false), C('Robata', 'Japanese', false),
  C('Pizzeria Uno Due', 'Neapolitan'), C('Osteria Lupa', 'Italian'), C('Bistro Lune', 'French'), C('Tapas Rioja', 'Spanish'),
  C('Meze Taverna', 'Greek'), C('Kebab Ustası', 'Turkish'), C('Atlas Tagine', 'Moroccan'), C('Addis Café', 'Ethiopian'),
  C('Saffron', 'Indian'), C('Lahore Grill', 'Pakistani'), C('Pho 88', 'Vietnamese'), C('Seoul Garden', 'Korean'),
  C('Dim Sum Palace', 'Cantonese'), C('Peru Ceviche', 'Peruvian'), C('Asado', 'Argentinian'), C('Beirut Kitchen', 'Lebanese'),
  C('Georgian Supra', 'Georgian'), C('Jerk Shack', 'Jamaican'), C('Lagos Kitchen', 'Nigerian', false), C('Kopi Tiam', 'Malaysian', false),
];

const B = (name: string, origin: string | undefined, done = true, roaster?: string): Spec => ({ name, done, field: origin, address: roaster });
const COFFEE_LIMITED: Spec[] = [B('Yirgacheffe Natural', 'Ethiopia', true, 'Roasted in Portland'), B('Huila Washed', 'Colombia')];
const COFFEE_SUBSTANTIAL: Spec[] = [
  ...COFFEE_LIMITED,
  B('Guji Highland', 'Ethiopia Guji'), B('Sidama Honey', 'Sidama'), B('Limu', 'Ethiopia', false), B('Harrar Longberry', 'Harrar', false),
  B('Kenya AA Kiambu', 'Kenya'), B('Sumatra Mandheling', 'Sumatra'), B('Tarrazú', 'Costa Rica'), B('Huehuetenango', 'Guatemala'),
  B('Cerrado Natural', 'Brazil'), B('Geisha Boquete', 'Panama'), B('Kona Extra Fancy', 'Kona'), B('Yunnan Catimor', 'Yunnan'),
  B('Rwanda Nyamasheke', 'Rwanda'), B('Burundi Kayanza', 'Burundi', false),
];

// Unknown, ambiguous and duplicate values: they must stay out of the highlighted countries exactly as
// they stay out of My Passport's counts.
const TRAVEL_INCOMPLETE: Spec[] = [...TRAVEL_LIMITED, T('Somewhere sunny', undefined), T('Savannah', 'Georgia, USA'), T('Atlantis', 'Atlantis'), T('Kyoto', 'Japan')];
const FOOD_INCOMPLETE: Spec[] = [...FOOD_LIMITED, C('Fusion Lab', 'Asian fusion'), C('Medi', 'Mediterranean'), C('No cuisine yet', undefined), C('Sushi Kaz', 'Japanese', true, 'Chicago, IL')];
const COFFEE_INCOMPLETE: Spec[] = [...COFFEE_LIMITED, B('House Blend', 'Ethiopia & Kenya'), B('Mystery Bag', undefined), B('Espresso No. 5', 'Various')];

// CP26: places below and above country level - regions, wine and coffee regions, multi-country regions.
const TRAVEL_REGIONAL: Spec[] = [
  T('Florence and Chianti', 'Tuscany, Italy'), T('Positano', 'Campania, Italy'), T('Big Sur', 'California, United States'),
  T('Kyoto', 'Japan'), T('Lisbon', 'Portugal'), T('Scandinavia rail trip', 'Scandinavia'), T('Bali', 'Bali, Indonesia', false),
];
const FOOD_REGIONAL: Spec[] = [
  C('Trattoria Toscana', 'Tuscany, Italy'), C('Zaytoon', 'Middle East'), C('Chengdu Taste', 'Sichuan, China'), C('Sushi Kaz', 'Japan'),
  C('Anatolia Grill', 'Türkiye'), C('Levant Bakery', 'Levant', false),
];
const FOOD_REGIONAL_2: Spec[] = [C('Osteria Lupa', 'Italy'), C('Bistro Lune', 'France', false)];
const COFFEE_REGIONAL: Spec[] = [B('Yirgacheffe Natural', 'Yirgacheffe, Ethiopia', true, 'Roasted in Portland'), B('Huila Washed', 'Huila, Colombia'), B('Colombia Supremo', 'Colombia'), B('Kona Extra Fancy', 'Kona, United States', false)];
const W = (name: string, region: string | undefined, done = true): Spec => ({ name, done, field: region });
const WINE_REGIONAL: Spec[] = [W('Sassicaia 2019', 'Tuscany, Italy'), W('Château Margaux 2015', 'Bordeaux, France'), W('Rioja Reserva', 'Rioja, Spain'), W('Opus One', 'Napa Valley, United States'), W('Barolo', 'Piedmont, Italy', false), W('House Pinot Noir', undefined)];
const WINE_REGIONAL_2: Spec[] = [W('Champagne Brut', 'Champagne, France', false), W('Chablis', 'Burgundy, France')];

function build(sets: Record<string, Spec[]>): AchievementData {
  const statuses = LISTS.flatMap((l) => l.statuses.map((s, i) => ({ id: `${l.id}-s${i}`, list_id: l.id, name: s })));
  const items: ItemRow[] = [];
  const values: AchievementData['values'] = {};
  let n = 0;
  for (const [listId, specs] of Object.entries(sets)) {
    const list = LISTS.find((l) => l.id === listId)!;
    for (const s of specs) {
      n += 1;
      const id = `syn-${n}`;
      items.push({
        id, list_id: listId, name: s.name, address: s.address ?? null, latitude: null, longitude: null, apple_place_id: null,
        status_id: `${listId}-s${s.done ? list.statuses.length - 1 : 0}`,
      });
      values[id] = s.field ? { [FIELD[listId]]: s.field } : {};
    }
  }
  return { restaurants: [], lists: LISTS.map(({ id, icon, name }) => ({ id, icon, name })), statuses, items, values, restaurantValues: {} };
}

export function syntheticWorldData(d: WorldDistribution): AchievementData {
  switch (d) {
    case 'empty': return build({});
    case 'limited': return build({ 'syn-travel': TRAVEL_LIMITED, 'syn-food': FOOD_LIMITED, 'syn-coffee': COFFEE_LIMITED });
    case 'regional': return build({ 'syn-travel': TRAVEL_REGIONAL, 'syn-food': FOOD_REGIONAL, 'syn-food-2': FOOD_REGIONAL_2, 'syn-coffee': COFFEE_REGIONAL, 'syn-wine': WINE_REGIONAL, 'syn-wine-2': WINE_REGIONAL_2 });
    case 'incomplete': return build({ 'syn-travel': TRAVEL_INCOMPLETE, 'syn-food': FOOD_INCOMPLETE.slice(0, -1), 'syn-food-2': FOOD_INCOMPLETE.slice(-1), 'syn-coffee': COFFEE_INCOMPLETE });
    default: return build({ 'syn-travel': TRAVEL_SUBSTANTIAL, 'syn-food': FOOD_SUBSTANTIAL, 'syn-coffee': COFFEE_SUBSTANTIAL });
  }
}
