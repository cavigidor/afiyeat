// CP26: the hand-checked parts of Afiyeat's geography, on top of Natural Earth's countries and first-level
// subdivisions. Everything here is documented in docs/release/cp26/GEO_DATA.md (definitions and sources).
//
//   - English names for subdivision groupings (Italy's regions, Spain's autonomous communities, France's
//     regions, the UK's four countries), built from Natural Earth's own grouping columns;
//   - multi-country regions, each a fixed, documented list of countries;
//   - wine and coffee regions, each with the areas used to draw it (or none, when no reliable boundary
//     exists in the datasets used - then the app says so instead of shading something else);
//   - the words autofill may act on: cuisine adjectives, notable wines and appellations, coffee origins
//     and travel areas. Nothing is guessed from grape varieties, product types, roasters or addresses.

/** Countries whose subdivisions are grouped into larger named regions, and the column that groups them. */
export const GROUPED_COUNTRIES: Record<string, 'region' | 'geonunit'> = { ITA: 'region', FRA: 'region', ESP: 'region', GBR: 'geonunit' };

/** English names (and other spellings) for those groupings; a grouping not listed keeps its own name. */
export const GROUP_NAMES: Record<string, Record<string, { name: string; aliases?: string[] }>> = {
  ITA: {
    Toscana: { name: 'Tuscany', aliases: ['toscana'] },
    Piemonte: { name: 'Piedmont', aliases: ['piemonte'] },
    Lombardia: { name: 'Lombardy', aliases: ['lombardia'] },
    Sicily: { name: 'Sicily', aliases: ['sicilia'] },
    Sardegna: { name: 'Sardinia', aliases: ['sardegna'] },
    Apulia: { name: 'Apulia', aliases: ['puglia'] },
    'Trentino-Alto Adige': { name: 'Trentino-South Tyrol', aliases: ['trentino-alto adige', 'trentino alto adige', 'trentino', 'south tyrol', 'alto adige', 'sudtirol'] },
    "Valle d'Aosta": { name: 'Aosta Valley', aliases: ["valle d'aosta", 'valle daosta'] },
    Lazio: { name: 'Lazio', aliases: ['latium'] },
    'Friuli-Venezia Giulia': { name: 'Friuli-Venezia Giulia', aliases: ['friuli'] },
  },
  FRA: {
    Bretagne: { name: 'Brittany', aliases: ['bretagne'] },
    Normandie: { name: 'Normandy', aliases: ['normandie'] },
    Corse: { name: 'Corsica', aliases: ['corse'] },
    "Provence-Alpes-Côte-d'Azur": { name: "Provence-Alpes-Côte d'Azur", aliases: ['paca', "provence-alpes-cote d'azur"] },
    'Île-de-France': { name: 'Île-de-France', aliases: ['ile-de-france', 'ile de france'] },
    'Guyane française': { name: 'French Guiana', aliases: ['guyane'] },
  },
  ESP: {
    'Andalucía': { name: 'Andalusia', aliases: ['andalucia'] },
    'Aragón': { name: 'Aragon', aliases: ['aragon'] },
    'Canary Is.': { name: 'Canary Islands', aliases: ['canarias', 'islas canarias'] },
    'Castilla y León': { name: 'Castile and León', aliases: ['castilla y leon', 'castile and leon'] },
    'Castilla-La Mancha': { name: 'Castilla–La Mancha', aliases: ['castilla-la mancha', 'castile-la mancha'] },
    'Cataluña': { name: 'Catalonia', aliases: ['cataluna', 'catalunya'] },
    'Foral de Navarra': { name: 'Navarre', aliases: ['navarra'] },
    'Islas Baleares': { name: 'Balearic Islands', aliases: ['baleares', 'illes balears'] },
    'País Vasco': { name: 'Basque Country', aliases: ['pais vasco', 'euskadi'] },
    Valenciana: { name: 'Valencian Community', aliases: ['comunidad valenciana', 'valencia region'] },
  },
};

/**
 * Multi-country regions. Each is a fixed list of the app's country names (achievements/normalize.ts), from
 * the definition named in `basis`. Selecting one never counts as visiting, or eating in, each country.
 */
export interface GroupDef { id: string; name: string; aliases: string[]; adjectives: string[]; basis: string; countries: string[] }

export const GROUPS: GroupDef[] = [
  { id: 'middle-east', name: 'Middle East', aliases: ['mideast'], adjectives: ['middle eastern'], basis: 'The 17 states of the common modern definition of the Middle East',
    countries: ['Bahrain', 'Cyprus', 'Egypt', 'Iran', 'Iraq', 'Israel', 'Jordan', 'Kuwait', 'Lebanon', 'Oman', 'Palestine', 'Qatar', 'Saudi Arabia', 'Syria', 'Türkiye', 'United Arab Emirates', 'Yemen'] },
  { id: 'levant', name: 'Levant', aliases: [], adjectives: ['levantine'], basis: 'The Levant in its narrow, modern sense',
    countries: ['Israel', 'Jordan', 'Lebanon', 'Palestine', 'Syria'] },
  { id: 'gulf', name: 'Gulf states', aliases: ['gcc', 'arabian gulf states', 'persian gulf states'], adjectives: [], basis: 'Members of the Gulf Cooperation Council',
    countries: ['Bahrain', 'Kuwait', 'Oman', 'Qatar', 'Saudi Arabia', 'United Arab Emirates'] },
  { id: 'maghreb', name: 'Maghreb', aliases: [], adjectives: ['maghrebi', 'maghrebian'], basis: 'Members of the Arab Maghreb Union',
    countries: ['Algeria', 'Libya', 'Mauritania', 'Morocco', 'Tunisia'] },
  { id: 'north-africa', name: 'North Africa', aliases: ['northern africa'], adjectives: ['north african'], basis: 'UN M49 Northern Africa (sovereign states)',
    countries: ['Algeria', 'Egypt', 'Libya', 'Morocco', 'Sudan', 'Tunisia'] },
  { id: 'west-africa', name: 'West Africa', aliases: ['western africa'], adjectives: ['west african'], basis: 'UN M49 Western Africa',
    countries: ['Benin', 'Burkina Faso', 'Cabo Verde', "Côte d'Ivoire", 'Gambia', 'Ghana', 'Guinea', 'Guinea-Bissau', 'Liberia', 'Mali', 'Mauritania', 'Niger', 'Nigeria', 'Senegal', 'Sierra Leone', 'Togo'] },
  { id: 'east-africa', name: 'East Africa', aliases: ['eastern africa'], adjectives: ['east african'], basis: 'East African Community members and the Horn of Africa',
    countries: ['Burundi', 'DR Congo', 'Djibouti', 'Eritrea', 'Ethiopia', 'Kenya', 'Rwanda', 'Somalia', 'South Sudan', 'Tanzania', 'Uganda'] },
  { id: 'southern-africa', name: 'Southern Africa', aliases: [], adjectives: ['southern african'], basis: 'UN M49 Southern Africa',
    countries: ['Botswana', 'Eswatini', 'Lesotho', 'Namibia', 'South Africa'] },
  { id: 'balkans', name: 'Balkans', aliases: ['the balkans', 'balkan peninsula'], adjectives: ['balkan'], basis: 'Countries wholly or mostly on the Balkan Peninsula',
    countries: ['Albania', 'Bosnia and Herzegovina', 'Bulgaria', 'Croatia', 'Greece', 'Kosovo', 'Montenegro', 'North Macedonia', 'Serbia'] },
  { id: 'scandinavia', name: 'Scandinavia', aliases: [], adjectives: ['scandinavian'], basis: 'Scandinavia in its strict sense',
    countries: ['Denmark', 'Norway', 'Sweden'] },
  { id: 'nordic', name: 'Nordic countries', aliases: ['nordics', 'the nordics'], adjectives: ['nordic'], basis: 'Members of the Nordic Council (sovereign states)',
    countries: ['Denmark', 'Finland', 'Iceland', 'Norway', 'Sweden'] },
  { id: 'baltics', name: 'Baltic states', aliases: ['baltics', 'the baltics'], adjectives: ['baltic'], basis: 'Estonia, Latvia and Lithuania',
    countries: ['Estonia', 'Latvia', 'Lithuania'] },
  { id: 'benelux', name: 'Benelux', aliases: [], adjectives: [], basis: 'Members of the Benelux Union',
    countries: ['Belgium', 'Luxembourg', 'Netherlands'] },
  { id: 'iberia', name: 'Iberian Peninsula', aliases: ['iberia'], adjectives: ['iberian'], basis: 'Sovereign states on the Iberian Peninsula',
    countries: ['Andorra', 'Portugal', 'Spain'] },
  { id: 'british-isles', name: 'British Isles', aliases: [], adjectives: [], basis: 'The sovereign states of the British Isles',
    countries: ['Ireland', 'United Kingdom'] },
  { id: 'caucasus', name: 'South Caucasus', aliases: ['caucasus', 'transcaucasia'], adjectives: [], basis: 'The three South Caucasus states',
    countries: ['Armenia', 'Azerbaijan', 'Georgia'] },
  { id: 'central-asia', name: 'Central Asia', aliases: [], adjectives: ['central asian'], basis: 'UN M49 Central Asia',
    countries: ['Kazakhstan', 'Kyrgyzstan', 'Tajikistan', 'Turkmenistan', 'Uzbekistan'] },
  { id: 'south-asia', name: 'South Asia', aliases: ['indian subcontinent'], adjectives: ['south asian'], basis: 'Members of SAARC',
    countries: ['Afghanistan', 'Bangladesh', 'Bhutan', 'India', 'Maldives', 'Nepal', 'Pakistan', 'Sri Lanka'] },
  { id: 'southeast-asia', name: 'Southeast Asia', aliases: ['south-east asia', 'south east asia'], adjectives: ['southeast asian', 'south-east asian'], basis: 'UN M49 South-eastern Asia',
    countries: ['Brunei', 'Cambodia', 'Indonesia', 'Laos', 'Malaysia', 'Myanmar', 'Philippines', 'Singapore', 'Thailand', 'Timor-Leste', 'Vietnam'] },
  { id: 'east-asia', name: 'East Asia', aliases: ['eastern asia'], adjectives: ['east asian'], basis: 'UN M49 Eastern Asia (sovereign states and Taiwan)',
    countries: ['China', 'Japan', 'Mongolia', 'North Korea', 'South Korea', 'Taiwan'] },
  { id: 'central-america', name: 'Central America', aliases: [], adjectives: ['central american'], basis: 'The seven states of the Central American isthmus',
    countries: ['Belize', 'Costa Rica', 'El Salvador', 'Guatemala', 'Honduras', 'Nicaragua', 'Panama'] },
  { id: 'caribbean', name: 'Caribbean', aliases: ['the caribbean', 'west indies'], adjectives: ['caribbean'], basis: 'UN M49 Caribbean (sovereign states)',
    countries: ['Antigua and Barbuda', 'Bahamas', 'Barbados', 'Cuba', 'Dominica', 'Dominican Republic', 'Grenada', 'Haiti', 'Jamaica', 'Saint Kitts and Nevis', 'Saint Lucia', 'Saint Vincent and the Grenadines', 'Trinidad and Tobago'] },
  { id: 'south-america', name: 'South America', aliases: [], adjectives: ['south american'], basis: 'UN M49 South America (sovereign states)',
    countries: ['Argentina', 'Bolivia', 'Brazil', 'Chile', 'Colombia', 'Ecuador', 'Guyana', 'Paraguay', 'Peru', 'Suriname', 'Uruguay', 'Venezuela'] },
  { id: 'mediterranean', name: 'Mediterranean', aliases: ['the mediterranean', 'mediterranean region'], adjectives: ['mediterranean'], basis: 'Countries with a Mediterranean Sea coast',
    countries: ['Albania', 'Algeria', 'Bosnia and Herzegovina', 'Croatia', 'Cyprus', 'Egypt', 'France', 'Greece', 'Israel', 'Italy', 'Lebanon', 'Libya', 'Malta', 'Monaco', 'Montenegro', 'Morocco', 'Palestine', 'Slovenia', 'Spain', 'Syria', 'Tunisia', 'Türkiye'] },
];

/** How a curated area is drawn: subdivisions by ISO 3166-2 code (or an extra area's code), or nothing. */
export interface AreaDef {
  id: string;
  name: string;
  /** The app's country name. */
  country: string;
  kind: 'wine' | 'coffee';
  aliases: string[];
  /** Subdivisions that make up the area; empty means no reliable boundary in the datasets used. */
  areas: string[];
  /** Said beside the highlight when the shading is an approximation, or when there's none. */
  note?: string;
}

export const AREAS: AreaDef[] = [
  // Wine regions
  { id: 'bordeaux', name: 'Bordeaux', country: 'France', kind: 'wine', aliases: ['bordeaux wine region', 'bordelais'], areas: ['FR-33'],
    note: 'Shown as the Gironde department, which holds the Bordeaux appellations.' },
  { id: 'burgundy', name: 'Burgundy', country: 'France', kind: 'wine', aliases: ['bourgogne'], areas: ['FR-21', 'FR-71', 'FR-89'],
    note: 'Shown as the Côte-d’Or, Saône-et-Loire and Yonne departments.' },
  { id: 'champagne', name: 'Champagne', country: 'France', kind: 'wine', aliases: ['champagne region'], areas: ['FR-51', 'FR-10', 'FR-02'],
    note: 'Shown as the Marne, Aube and Aisne departments; a few vineyards lie just outside them.' },
  { id: 'alsace', name: 'Alsace', country: 'France', kind: 'wine', aliases: [], areas: ['FR-67', 'FR-68'], note: 'Shown as the Bas-Rhin and Haut-Rhin departments.' },
  { id: 'loire', name: 'Loire Valley', country: 'France', kind: 'wine', aliases: ['loire', 'val de loire'], areas: [] },
  { id: 'rhone', name: 'Rhône Valley', country: 'France', kind: 'wine', aliases: ['rhone', 'rhone valley', 'cotes du rhone', 'côtes du rhône'], areas: [] },
  { id: 'provence-wine', name: 'Provence', country: 'France', kind: 'wine', aliases: [], areas: [] },
  { id: 'languedoc', name: 'Languedoc-Roussillon', country: 'France', kind: 'wine', aliases: ['languedoc'], areas: [] },
  { id: 'rioja', name: 'Rioja', country: 'Spain', kind: 'wine', aliases: ['rioja doca'], areas: ['ES-LO'],
    note: 'Shown as La Rioja; the appellation also reaches into Álava and Navarre.' },
  { id: 'ribera-del-duero', name: 'Ribera del Duero', country: 'Spain', kind: 'wine', aliases: [], areas: [] },
  { id: 'priorat', name: 'Priorat', country: 'Spain', kind: 'wine', aliases: ['priorato'], areas: [] },
  { id: 'douro', name: 'Douro', country: 'Portugal', kind: 'wine', aliases: ['douro valley'], areas: [] },
  { id: 'mosel', name: 'Mosel', country: 'Germany', kind: 'wine', aliases: ['moselle valley', 'mosel valley'], areas: [] },
  { id: 'napa', name: 'Napa Valley', country: 'United States', kind: 'wine', aliases: ['napa'], areas: [] },
  { id: 'sonoma', name: 'Sonoma County', country: 'United States', kind: 'wine', aliases: ['sonoma'], areas: [] },
  { id: 'willamette', name: 'Willamette Valley', country: 'United States', kind: 'wine', aliases: ['willamette'], areas: [] },
  { id: 'barossa', name: 'Barossa Valley', country: 'Australia', kind: 'wine', aliases: ['barossa'], areas: [] },
  // Coffee regions
  { id: 'yirgacheffe', name: 'Yirgacheffe', country: 'Ethiopia', kind: 'coffee', aliases: ['yirgachefe', 'yirga cheffe', 'yirgachefe woreda'], areas: ['ETH-ADM3-Yirgachefe'],
    note: 'Shown as the Yirgachefe woreda (district). Boundary © geoBoundaries contributors, ODbL 1.0.' },
  { id: 'sidama', name: 'Sidama', country: 'Ethiopia', kind: 'coffee', aliases: ['sidamo'], areas: [] },
  { id: 'guji', name: 'Guji', country: 'Ethiopia', kind: 'coffee', aliases: [], areas: [] },
  { id: 'harrar', name: 'Harrar', country: 'Ethiopia', kind: 'coffee', aliases: ['harar'], areas: [] },
  { id: 'limu', name: 'Limu', country: 'Ethiopia', kind: 'coffee', aliases: [], areas: [] },
  { id: 'sumatra', name: 'Sumatra', country: 'Indonesia', kind: 'coffee', aliases: ['sumatera'], areas: ['ID-AC', 'ID-SU', 'ID-SB', 'ID-RI', 'ID-JA', 'ID-BE', 'ID-SS', 'ID-LA'],
    note: 'Shown as the provinces on Sumatra.' },
  { id: 'java', name: 'Java', country: 'Indonesia', kind: 'coffee', aliases: ['jawa'], areas: ['ID-BT', 'ID-JK', 'ID-JB', 'ID-JT', 'ID-YO', 'ID-JI'], note: 'Shown as the provinces on Java.' },
  { id: 'sulawesi', name: 'Sulawesi', country: 'Indonesia', kind: 'coffee', aliases: ['celebes', 'toraja'], areas: ['ID-SA', 'ID-GO', 'ID-ST', 'ID-SR', 'ID-SN', 'ID-SG'], note: 'Shown as the provinces on Sulawesi.' },
  { id: 'kona', name: 'Kona', country: 'United States', kind: 'coffee', aliases: [], areas: [] },
  { id: 'blue-mountain', name: 'Blue Mountains (Jamaica)', country: 'Jamaica', kind: 'coffee', aliases: ['blue mountain', 'jamaica blue mountain'], areas: [] },
  { id: 'tarrazu', name: 'Tarrazú', country: 'Costa Rica', kind: 'coffee', aliases: ['tarrazu'], areas: [] },
  { id: 'cerrado', name: 'Cerrado Mineiro', country: 'Brazil', kind: 'coffee', aliases: ['cerrado'], areas: [] },
  { id: 'sul-de-minas', name: 'Sul de Minas', country: 'Brazil', kind: 'coffee', aliases: [], areas: [] },
  { id: 'mogiana', name: 'Mogiana', country: 'Brazil', kind: 'coffee', aliases: [], areas: [] },
  { id: 'kiambu', name: 'Kiambu', country: 'Kenya', kind: 'coffee', aliases: [], areas: [] },
  { id: 'nyeri', name: 'Nyeri', country: 'Kenya', kind: 'coffee', aliases: [], areas: [] },
  { id: 'kirinyaga', name: 'Kirinyaga', country: 'Kenya', kind: 'coffee', aliases: [], areas: [] },
  { id: 'boquete', name: 'Boquete', country: 'Panama', kind: 'coffee', aliases: [], areas: [] },
];

/**
 * Words that name a place's food. Country cuisines come from achievements/normalize.ts; these are the
 * regional and multi-country ones (by place id). "Asian", "European", "Latin", "fusion" and the like are
 * never classified.
 */
export const REGIONAL_CUISINES: Record<string, string> = {
  tuscan: 'reg:ITA:Toscana', sicilian: 'reg:ITA:Sicily', sardinian: 'reg:ITA:Sardegna', neapolitan: 'reg:ITA:Campania', roman: 'reg:ITA:Lazio',
  venetian: 'reg:ITA:Veneto', ligurian: 'reg:ITA:Liguria', apulian: 'reg:ITA:Apulia', pugliese: 'reg:ITA:Apulia', calabrian: 'reg:ITA:Calabria',
  piedmontese: 'reg:ITA:Piemonte',
  catalan: 'reg:ESP:Cataluña', andalusian: 'reg:ESP:Andalucía', galician: 'reg:ESP:Galicia',
  breton: 'reg:FRA:Bretagne', corsican: 'reg:FRA:Corse', 'provencal': 'reg:FRA:Provence-Alpes-Côte-d\'Azur', alsatian: 'area:alsace', burgundian: 'area:burgundy',
  scottish: 'reg:GBR:Scotland', welsh: 'reg:GBR:Wales',
  sichuan: 'adm:CN-SC', szechuan: 'adm:CN-SC', cantonese: 'adm:CN-GD', hunan: 'adm:CN-HN', shanghainese: 'adm:CN-SH', yunnanese: 'adm:CN-YN',
  tibetan: 'adm:CN-XZ', uyghur: 'adm:CN-XJ',
  bavarian: 'adm:DE-BY', hawaiian: 'adm:US-HI', texan: 'adm:US-TX', keralan: 'adm:IN-KL', kerala: 'adm:IN-KL', goan: 'adm:IN-GA',
  okinawan: 'adm:JP-47', oaxacan: 'adm:MX-OAX', yucatecan: 'adm:MX-YUC', bahian: 'adm:BR-BA',
};

/**
 * Wine names and appellations that place a wine in one region, by place id. Appellation names are matched
 * as whole words in the wine's name, label name, producer or vineyard. Grapes and styles never are.
 */
export const WINE_NAMES: Record<string, string> = {
  // Bordeaux appellations and estates
  margaux: 'area:bordeaux', pauillac: 'area:bordeaux', 'saint-julien': 'area:bordeaux', 'st-julien': 'area:bordeaux', 'saint-estephe': 'area:bordeaux',
  'saint-emilion': 'area:bordeaux', 'st-emilion': 'area:bordeaux', pomerol: 'area:bordeaux', 'pessac-leognan': 'area:bordeaux', sauternes: 'area:bordeaux',
  'haut-medoc': 'area:bordeaux', medoc: 'area:bordeaux', 'entre-deux-mers': 'area:bordeaux', petrus: 'area:bordeaux', yquem: 'area:bordeaux',
  'lafite rothschild': 'area:bordeaux', 'mouton rothschild': 'area:bordeaux', 'haut-brion': 'area:bordeaux', 'chateau latour': 'area:bordeaux',
  // Burgundy
  chablis: 'area:burgundy', meursault: 'area:burgundy', 'puligny-montrachet': 'area:burgundy', 'chassagne-montrachet': 'area:burgundy', montrachet: 'area:burgundy',
  'gevrey-chambertin': 'area:burgundy', 'nuits-saint-georges': 'area:burgundy', pommard: 'area:burgundy', volnay: 'area:burgundy', 'vosne-romanee': 'area:burgundy',
  'pouilly-fuisse': 'area:burgundy', 'romanee-conti': 'area:burgundy', 'clos de vougeot': 'area:burgundy', 'corton-charlemagne': 'area:burgundy',
  // Champagne
  'dom perignon': 'area:champagne', 'veuve clicquot': 'area:champagne', krug: 'area:champagne', bollinger: 'area:champagne', 'moet & chandon': 'area:champagne',
  'moet et chandon': 'area:champagne', 'louis roederer': 'area:champagne', 'taittinger': 'area:champagne',
  // Rhône and Loire
  'chateauneuf-du-pape': 'area:rhone', hermitage: 'area:rhone', 'crozes-hermitage': 'area:rhone', 'cote-rotie': 'area:rhone', gigondas: 'area:rhone', condrieu: 'area:rhone',
  sancerre: 'area:loire', vouvray: 'area:loire', 'pouilly-fume': 'area:loire', muscadet: 'area:loire', chinon: 'area:loire',
  // Italy
  barolo: 'reg:ITA:Piemonte', barbaresco: 'reg:ITA:Piemonte', gavi: 'reg:ITA:Piemonte', 'barbera d\'alba': 'reg:ITA:Piemonte', 'barbera d\'asti': 'reg:ITA:Piemonte',
  chianti: 'reg:ITA:Toscana', 'brunello di montalcino': 'reg:ITA:Toscana', montalcino: 'reg:ITA:Toscana', bolgheri: 'reg:ITA:Toscana',
  'vino nobile di montepulciano': 'reg:ITA:Toscana', sassicaia: 'reg:ITA:Toscana', tignanello: 'reg:ITA:Toscana', ornellaia: 'reg:ITA:Toscana', solaia: 'reg:ITA:Toscana',
  amarone: 'reg:ITA:Veneto', valpolicella: 'reg:ITA:Veneto', soave: 'reg:ITA:Veneto', bardolino: 'reg:ITA:Veneto',
  franciacorta: 'reg:ITA:Lombardia', 'etna rosso': 'reg:ITA:Sicily', 'etna bianco': 'reg:ITA:Sicily', marsala: 'reg:ITA:Sicily',
  'taurasi': 'reg:ITA:Campania', 'greco di tufo': 'reg:ITA:Campania', 'fiano di avellino': 'reg:ITA:Campania',
  // Spain and Portugal
  'vega sicilia': 'area:ribera-del-duero', 'pingus': 'area:ribera-del-duero', 'ribera del duero': 'area:ribera-del-duero', priorat: 'area:priorat',
  rioja: 'area:rioja', 'marques de riscal': 'area:rioja',
  'port wine': 'area:douro', 'vintage port': 'area:douro', 'tawny port': 'area:douro',
  // New World
  'opus one': 'area:napa', 'screaming eagle': 'area:napa', 'stags leap': 'area:napa', 'harlan estate': 'area:napa',
};

/** Travel areas people name that sit wholly inside one subdivision, by place id. */
export const TRAVEL_AREAS: Record<string, string> = {
  'amalfi coast': 'reg:ITA:Campania', 'costiera amalfitana': 'reg:ITA:Campania', positano: 'reg:ITA:Campania', capri: 'reg:ITA:Campania', pompeii: 'reg:ITA:Campania',
  'cinque terre': 'reg:ITA:Liguria', 'lake como': 'reg:ITA:Lombardia', 'lago di como': 'reg:ITA:Lombardia', 'chianti': 'reg:ITA:Toscana',
  'french riviera': "reg:FRA:Provence-Alpes-Côte-d'Azur", "cote d'azur": "reg:FRA:Provence-Alpes-Côte-d'Azur", provence: "reg:FRA:Provence-Alpes-Côte-d'Azur",
  'scottish highlands': 'reg:GBR:Scotland', 'isle of skye': 'reg:GBR:Scotland', 'loch ness': 'reg:GBR:Scotland',
  algarve: 'adm:PT-08', santorini: 'adm:GR-L', mykonos: 'adm:GR-L', 'machu picchu': 'adm:PE-CUS', 'sacred valley': 'adm:PE-CUS',
  bali: 'adm:ID-BA', ubud: 'adm:ID-BA', maui: 'adm:US-HI', oahu: 'adm:US-HI', 'big island': 'adm:US-HI', 'napa valley': 'area:napa',
  'yosemite': 'adm:US-CA', 'big sur': 'adm:US-CA', 'grand canyon': 'adm:US-AZ',
};
