// Marathi for names that are stored in English (products, shops) or as a code
// (ingredients), so that what the customer gets reads in Marathi. A Marathi
// name saved in the dashboard always wins; this only fills the gaps.

const PHRASES = [
  [/\bhirvya mirchi cha kharda\b/gi, 'हिरव्या मिरचीचा खर्डा'],
  [/\bpack of (\d+)\b/gi, '$1 चा पॅक'],
  [/(\d)\s*(?:kg|kilo)\b/gi, '$1 किलो'],
  [/(\d)\s*(?:gms?|grams?|g)\b/gi, '$1 ग्रॅम'],
];

// Spellings follow the product list, which writes some words several ways.
const WORDS = {
  aagri: 'आगरी', agri: 'आगरी', amboli: 'आंबोळी',
  basmati: 'बासमती', bhaji: 'भाजी', bhajani: 'भाजणी', bhajini: 'भाजणी', biryani: 'बिर्याणी',
  brahmani: 'ब्राह्मणी', bramhani: 'ब्राह्मणी',
  chaat: 'चाट', chat: 'चाट', chicken: 'चिकन', chole: 'छोले', chutney: 'चटणी', combo: 'कॉम्बो', curry: 'करी',
  dangar: 'डांगर', dhana: 'धना', everyday: 'एव्हरीडे',
  fish: 'फिश', fry: 'फ्राय',
  garam: 'गरम', gavati: 'गवती', gavti: 'गावठी', ghati: 'घाटी', ghavan: 'घावन', god: 'गोड', goda: 'गोडा',
  halad: 'हळद', haldi: 'हळद', hirvi: 'हिरवी', induri: 'इंदुरी',
  javas: 'जवस', jeera: 'जीरा',
  kairi: 'कैरी', kala: 'काळा', karal: 'कारळ', kashmiri: 'काश्मिरी', kharda: 'खर्डा', khobra: 'खोबरे', king: 'किंग',
  kitchen: 'किचन', kolhapuri: 'कोल्हापुरी', koli: 'कोळी', kombdi: 'कोंबडी', komdi: 'कोंबडी', kulith: 'कुळीथ',
  lal: 'लाल', lasun: 'लसूण', limbu: 'लिंबू', lolipop: 'लॉलीपॉप', lollipop: 'लॉलीपॉप', lonch: 'लोणचे', loncha: 'लोणचे',
  malavani: 'मालवणी', malvani: 'मालवणी', malwani: 'मालवणी', manchurian: 'मंचुरियन', masala: 'मसाला', masale: 'मसाले',
  mirchi: 'मिरची', misal: 'मिसळ', mix: 'मिक्स', modak: 'मोदक', muramba: 'मुरंबा', mutton: 'मटण',
  nashik: 'नाशिक', pack: 'पॅक', paneer: 'पनीर', panner: 'पनीर', pav: 'पाव', pavbhaj: 'पावभाजी', pavbhaji: 'पावभाजी',
  pith: 'पीठ', powder: 'पावडर', premium: 'प्रीमियम', pulav: 'पुलाव',
  rajvadi: 'राजवाडी', rajwadi: 'राजवाडी', royal: 'रॉयल',
  saavji: 'सावजी', saoji: 'सावजी', sambar: 'सांबार', satari: 'सातारी', selam: 'सेलम', shahi: 'शाही', shengdana: 'शेंगदाणा',
  shindraj: 'शिंदराज', solapuri: 'सोलापुरी', special: 'स्पेशल', sunday: 'संडे', super: 'सुपर',
  tandoor: 'तंदूर', tea: 'चहा', techa: 'ठेचा', thali: 'थाली', thalipeeth: 'थालीपीठ', thecha: 'ठेचा', thikhat: 'तिखट',
  tikhat: 'तिखट', tikhatlal: 'तिखट लाल', tilkut: 'तिळकूट',
  udid: 'उडीद', udith: 'उडीद', usal: 'उसळ', vada: 'वडा', vade: 'वडे', value: 'व्हॅल्यू', variety: 'व्हरायटी',
  // Shops
  karad: 'कराड', lalbaug: 'लालबाग', online: 'ऑनलाइन', sewri: 'शिवडी',
};

const INGREDIENTS = {
  ABDC: 'बेडगी मिरची', AKDC: 'काश्मिरी मिरची', BDN: 'बाद्यान', BDP: 'बडीशेप', DL: 'दालचिनी / तज', DN: 'धने',
  DP: 'दगडफूल', GLB: 'गुलाब फुल', GPDC: 'पांडी मिरची', GTDC: 'लवंगी मिरची', HIG: 'हिंग', HLD: 'हळकुंड',
  HV: 'हिरवी वेलची', JF: 'जायफळ', JP: 'जायपत्री', JR: 'जीरा', KBCN: 'कबाब चिनी', KMT: 'कस्तुरी मेथी', KND: 'कांदे',
  KOBR: 'खोबरे', KS: 'खसखस', LSN: 'लसूण', LVG: 'लवंग', MEI: 'मेथी', MIT: 'मीठ', MORI: 'मोहरी', MP: 'मायपत्री',
  MR: 'काळी मिरी', MV: 'मसाला वेलची', NKR: 'नाकेश्वर', OIL: 'तेल', Relish: 'रेलीस बेडगी', SHJ: 'शहाजीरा',
  SKV: 'संकेश्वर मिरची', STI: 'सफेद तीळ', SUT: 'सुंठ', TP: 'तेजपत्ता', TRP: 'त्रिफळा',
};

const UNITS = { piece: 'नग', kg: 'किलो', g: 'ग्रॅम' };

/** `saved` is the Marathi name from the dashboard, if any. A word that isn't known stays as typed. */
export function marathiName(name, saved) {
  if (saved?.trim()) return saved.trim();
  const phrased = PHRASES.reduce((text, [pattern, marathi]) => text.replace(pattern, marathi), name || '');
  return phrased.replace(/[a-z]+/gi, (word) => WORDS[word.toLowerCase()] ?? word);
}

export function marathiIngredient(code, rateCard) {
  return rateCard?.[code]?.name_mr || INGREDIENTS[code] || code;
}

export function marathiQty(qty, unit) {
  return `${qty} ${UNITS[unit] ?? UNITS.g}`;
}
