// Названия: у поставщиков одна пара зовётся «Y350 Onyx», «350 Onyx» и «YEEZY BOOST
// 350 V2 Onyx». Здесь — бренд, пол и приведение названия к читаемому виду.

const BRANDS: [string, RegExp][] = [
  ['Yeezy', /\b(yeezy|yzy|ytavis|y(350|380|450|500|700)(v[23])?|(350|380|450|500|700) ?(v[23]|mnvn|onyx|bone|zyon)|qntm|foam (rnnr|runner))\b/i],
  ['Jordan', /\b(jordan|aj ?\d+[a-z]?|jumpman)\b/i],
  ['New Balance', /\b(new balance|nb ?\d*\w*)\b/i],
  ['Nike', /\b(nike|nikr|dunk|dl|sb|air (force|max|trainer)|af1|cortez|vomero|acg|blazz?er|mercurial|vapor|shox)\b/i],
  ['adidas', /\b(adidas|samba|gazelle|spezial|campus|superstar|handball|adifom|climamog)\b/i],
  ['ASICS', /\b(asics|gel-)\b/i],
  ['On', /\b(on running|on cloud\w*|cloud(tilt|monster|surfer|nova|5|6|x)\w*)\b/i],
  ['Puma', /\b(puma|speed ?cat)\b/i],
  ['UGG', /\bugg\b/i],
  ['Vans', /\b(vans|knu skool)\b/i],
  ['Salomon', /\bsalomon\b/i],
  ['Hoka', /\bhoka\b/i],
  ['Crocs', /\bcrocs\b/i],
  ['Timberland', /\btimberland\b/i],
  ['Converse', /\bconverse\b/i],
  ['Longchamp', /\b(longchamp|le pliage)\b/i],
  ['Coach', /\bcoach\b/i],
  ['Jacquemus', /\bjacquemus\b/i],
  ['Under Armour', /\bunder armou?r\b/i],
  ['BAPE', /\b(bape|baby milo)\b/i],
  ['Birkenstock', /\bbirkenstock\b/i],
  ['Onitsuka Tiger', /\bonitsuka\b/i],
  ['Reebok', /\breebok\b/i],
  ['The North Face', /\b(the north face|tnf)\b|(^|\s)тнф(\s|$)/i],
  ['Stone Island', /\bstone island\b/i],
  ['C.P. Company', /\bc\.?p\.? company\b/i],
  ['Supreme', /\bsupreme\b/i],
  ['Fear of God', /\bfear of god\b/i],
  ['Pop Mart', /\bpop mart\b/i],
  ['Maison Margiela', /\bmargiela\b/i],
  ['Mihara Yasuhiro', /\bmihara\b/i],
  ['Miu Miu', /\bmiu miu\b/i],
  ['Prada', /\bprada\b/i],
  ['Louis Vuitton', /\b(louis vuitton|lv)\b/i],
  ['Drôle de Monsieur', /\bdr[oô]le de monsieur\b/i],
  ['Celine', /\bceline\b/i],
  ['Carhartt', /\bcarhartt\b/i],
  ['Hermès', /\bherm[eè]s\b/i],
  ['Dior', /\bdior\b/i],
  ['Mizuno', /\bmizuno\b/i],
  ['Swatch', /\bswatch\b/i],
  ['Hooeer', /\bhooeer\b/i],
]

export function brandOf(text: string): string | null {
  // Коллаб вида «Air Jordan 1 x Dior» — бренд силуэта, поэтому порядок важен.
  return BRANDS.find(([, re]) => re.test(text))?.[0] ?? null
}

export function genderOf(text: string): string | null {
  if (/\((gs|td|ps|kids?|infant)\)|\bgs\b|\bkids\b|детск/i.test(text)) return 'K'
  if (/\(w\)|\bwmns\b|\bwomen|женск|[a-z)] w$/i.test(text)) return 'W'
  return null
}

const EXPAND: [RegExp, string][] = [
  [/^n(ikr|ke)\b/i, 'Nike'], [/\bMeduim\b/, 'Medium'], [/\bNIke\b/, 'Nike'], [/^ytavis jumpman\b/i, 'Jordan Jumpman Jack Travis Scott'],
  [/\bAJ1L OG\b/i, 'Air Jordan 1 Low OG'], [/\bAJ ?1 ?L\b/i, 'Air Jordan 1 Low'], [/\bAJ ?1 ?M\b/i, 'Air Jordan 1 Mid'], [/\bAJ ?1 ?H\b/i, 'Air Jordan 1 High'],
  [/\bAJ ?(\d+)\b/i, 'Air Jordan $1'], [/\bAF1\b/i, 'Air Force 1'], [/^DL\b/, 'Dunk Low'],
  [/\bY(350|380|450|500|700)(v\d)?\b/i, 'Yeezy $1 $2'], [/\bNB ?(?=\d)/, 'New Balance '], [/^(350|380|450|500|700)\b/, 'Yeezy $1'], [/\b(YZY|YEZZY)\b/i, 'Yeezy'], [/\bQNTM\b/i, 'Quantum'],
  [/\bPRM\b/, 'Premium'], [/\bчб\b/i, 'Black White'], [/\bWMNS\b\s*/i, ''], [/^GS\s+/, ''],
]
const TYPE = /^(кроссовки|ботинки|кеды|сланцы|тапочки|угги|сапоги|куртка|_?архив)\s+/i
const KEEP_UPPER = new Set(['OG', 'SB', 'SP', 'UGG', 'ACG', 'RF', 'GTX', 'QS', 'PRM', 'V2', 'V3', 'MNVN', 'NYC', 'USA', 'UNC', 'FG', 'AG', 'SE', 'LV', 'GT', 'ON', 'TS', 'II', 'III', 'RM', 'MLB', 'MX', 'JW', 'PEI', 'CLOT', 'MM', 'PSG', 'PF'])

export function cleanName(raw: string, section?: string | null): string {
  let s = latin(raw).replace(/["“”«»]/g, ' ').replace(/(^|\s)'([^']+)'?/g, '$1$2').replace(/\s+/g, ' ').trim()
  while (TYPE.test(s)) s = s.replace(TYPE, '')
  s = s.replace(/\s*\d+ пар[аы]? в наличии/i, '').replace(/,?\s*(мужские|женские|детские)\b.*$/i, '').replace(/,?\s*(мужские|женские|детские)$/i, '')
  s = s.replace(/\s*\(как [^)]*\)/i, '').replace(/\s*\((w|m|gs|td|ps|kids?)\)/gi, '').replace(/\s+(W|M|GS)$/i, '').replace(/ GS (?=\S)/i, ' ').trim()

  // «TS» впереди — Travis Scott; иначе это часть названия.
  const travis = /^TS\s/.test(s) || /\bx TS\b/i.test(s)
  s = s.replace(/^TS\s+/, '').replace(/\bx TS\b/i, '')
  for (const [re, to] of EXPAND) s = s.replace(re, to)
  if (travis) s = s.replace(/^((?:Air )?Jordan \d+(?: Low| Mid| High)?(?: OG)?|\S+ \S+)/i, '$1 Travis Scott')
  if (!brandOf(s) && section && brandOf(section)) s = `${section.replace(/^TS x /, 'Travis Scott ')} ${s}`

  // КАПС → нормальный регистр, цифры и аббревиатуры не трогаем.
  s = s.split(' ').map((w) => (/^[A-ZА-Я-]{2,}$/.test(w) && !KEEP_UPPER.has(w) && !(brandOf(s) === 'ASICS' && w === 'ASICS') ? w[0] + w.slice(1).toLowerCase() : w)).join(' ')
  s = s.replace(/^Nike (Air )?Jordan\b/i, 'Air Jordan').replace(/^Jordan (?=\d)/, 'Air Jordan ').replace(/^On Running /i, 'On ').replace(/^ON (?=Cloud)/, 'On ').replace(/^Ugg\b/, 'UGG')
    .replace(/^Adidas\b/, 'adidas').replace(/^adidas Yeezy\b/i, 'Yeezy').replace(/^Asics\b/, 'ASICS').replace(/^(Dunk|Air Force|Air Max|Cortez)\b/i, 'Nike $1')
    .replace(/^(Samba|Gazelle|Spezial|Handball|Campus)\b/i, 'adidas $1').replace(/\bNew Balance ([\d]+)([a-z])\b/, (_, n, l) => `New Balance ${n}${l.toUpperCase()}`)
    .replace(/\bRetro (?=High|Low|Mid)/i, '')
  s = s.replace(/ [-–] /g, ' ').replace(/\b(Rm|Se|Qs|Og|Tr|Sl|Mx)\b/g, (w) => w.toUpperCase())
  return s.replace(/\s+/g, ' ').trim()
}

export function isFootwear(brand: string | null, name: string, eu: number | null): boolean {
  if (eu !== null) return true
  return !/сумк|bag|backpack|wallet|носк|sock|шарф|hoodie|tee|shirt|jacket|pants|cap\b|vinyl|figure|plush/i.test(name) && !['Longchamp', 'Coach', 'Jacquemus'].includes(brand ?? '')
}

// Кириллические двойники в латинских словах («Сity») ломают и вид, и поиск.
export function latin(s: string): string {
  const from = 'АВСЕНКМОРТХаеорсух'
  const to = 'ABCEHKMOPTXaeopcyx'
  return s.replace(/\S+/g, (w) => (/[a-z]/i.test(w) && /[а-я]/i.test(w) ? w.replace(/[А-Яа-я]/g, (c) => to[from.indexOf(c)] ?? c) : w))
}

// Линейка — с чем сравнивать цену, когда этой же расцветки ни у кого больше нет.
const LINES: [RegExp, string][] = [
  [/travis scott.*(jordan 1|air jordan 1) low|jordan 1 low.*travis scott/i, 'Jordan 1 Low Travis Scott'],
  [/travis scott/i, ''],
  [/air jordan (\d+)( rm| low| mid| high)?/i, 'Jordan $1$2'],
  [/dunk (low|high|mid)/i, 'Dunk $1'],
  [/samba (cow|clover|leopard)|high samba/i, ''],
  [/air force 1/i, 'Air Force 1'], [/air max (\d+|plus|dn)/i, 'Air Max $1'], [/cortez/i, 'Cortez'],
  [/yeezy.*(quantum)/i, 'Yeezy Quantum'], [/yeezy.*slide/i, 'Yeezy Slide'], [/yeezy.*foam/i, 'Yeezy Foam Runner'],
  [/yeezy (?:boost )?(\d{3})/i, 'Yeezy $1'],
  [/new balance (?:m|u|mr|ml|cm)?(\d{3,4})/i, 'New Balance $1'],
  [/(samba|gazelle|spezial|campus|superstar)/i, 'adidas $1'],
  [/\bon (cloud\w+)/i, 'On $1'],
  [/ugg.*?(tasman|tazz|classic ultra mini platform|classic ultra mini|classic mini|lowmel|disquette)/i, 'UGG $1'],
  [/speed ?cat/i, 'Puma Speedcat'], [/gel-(\w+)/i, 'ASICS Gel-$1'],
]
export function lineOf(name: string): string | null {
  for (const [re, to] of LINES) { const m = name.match(re); if (m) return to ? to.replace(/\$(\d)/g, (_, i) => m[i] ?? '').toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : null }
  return null
}
