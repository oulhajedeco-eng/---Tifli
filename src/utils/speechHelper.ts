import type { AppLanguage } from '../types/tifli';

export const SPEECH_RECOGNITION_LANGS: Record<AppLanguage, string> = {
  ar: 'ar-MA',
  fr: 'fr-FR',
  en: 'en-US',
  es: 'es-ES',
  tzm: 'ar-MA',
  nl: 'nl-NL',
  de: 'de-DE',
  it: 'it-IT',
};

const LANG_PATTERNS: Array<{ lang: AppLanguage; regex: RegExp }> = [
  {
    lang: 'fr',
    regex:
      /(?<![A-Za-zÀ-ÿ])(bonjour|bonsoir|salut|comment|est-ce que|est-ce|merci|bébé|bebe|biberon|combien|poids|taille|vaccin|médicament|medicament|couche|sommeil|dormir|dormi|fièvre|fievre|manger|pourquoi|aujourd|médecin|medecin|quel|quelle|quoi)(?![A-Za-zÀ-ÿ])/i,
  },
  {
    lang: 'es',
    regex:
      /(?<![A-Za-zÀ-ÿ])(hola|como|cómo|gracias|bebé|bebe|cuánto|cuanto|peso|altura|vacuna|medicina|pañal|panal|sueño|sueno|dormir|dormido|fiebre|comer|médico|medico|por qué|porque|hoy)(?![A-Za-zÀ-ÿ])/i,
  },
  {
    lang: 'nl',
    regex:
      /(?<![A-Za-zÀ-ÿ])(hallo|bedankt|hoeveel|gewicht|lengte|vaccin|vaccinatie|medicijn|luier|slaap|geslapen|koorts|eten|dokter|arts|vandaag|waarom|wanneer|voeding)(?![A-Za-zÀ-ÿ])/i,
  },
  {
    lang: 'de',
    regex:
      /(?<![A-Za-zÀ-ÿ])(hallo|danke|wie viel|wieviel|gewicht|größe|groesse|impfung|medikament|medizin|windel|schlaf|geschlafen|fieber|essen|arzt|heute|warum|wann)(?![A-Za-zÀ-ÿ])/i,
  },
  {
    lang: 'it',
    regex:
      /(?<![A-Za-zÀ-ÿ])(ciao|grazie|quanto|peso|altezza|vaccino|medicina|medicinale|pannolino|sonno|dormito|febbre|mangiare|medico|oggi|perché|perche|quando|poppata)(?![A-Za-zÀ-ÿ])/i,
  },
  {
    lang: 'en',
    regex:
      /(?<![A-Za-zÀ-ÿ])(what|how|is|hello|hi|hey|thanks|thank you|weight|height|vaccine|medicine|diaper|sleep|slept|fever|eat|food|doctor|today|why|when|feeding|bottle|normal)(?![A-Za-zÀ-ÿ])/i,
  },
  {
    lang: 'tzm',
    regex: /(?<![A-Za-zÀ-ÿ])(azul|tanmirt|mchhal|manect|adttas|amellal|imensi|atbib|tawla|asafar|tagzzayt|tasaytt|ids)(?![A-Za-zÀ-ÿ])/i,
  },
];

export function isPredominantlyArabic(text: string): boolean {
  const arCount = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const latinCount = (text.match(/[A-Za-zÀ-ÿ]/g) || []).length;
  if (arCount === 0) return false;
  return arCount / (arCount + latinCount) >= 0.35;
}

export function detectLanguageFromText(text: string, fallback: AppLanguage = 'ar'): AppLanguage {
  const raw = text.trim();
  if (!raw) return fallback;

  // STRICT RULE 1: Predominantly Arabic script -> Moroccan Darija / Arabic
  // (Allows French/English questions containing an Arabic baby name like "آدم")
  if (isPredominantlyArabic(raw)) {
    return 'ar';
  }

  // Tifinagh script -> Tamazight
  if (/[\u2D30-\u2D7F]/.test(raw)) {
    return 'tzm';
  }

  // Strong French diacritic/contraction signal
  const lower = raw.toLowerCase();
  if (/[œçàâêîôûèéëïü]/.test(lower) && (lower.includes("d'") || lower.includes("l'") || lower.includes("qu'"))) {
    return 'fr';
  }

  for (const entry of LANG_PATTERNS) {
    if (entry.regex.test(lower)) {
      return entry.lang;
    }
  }

  return fallback;
}

export type ArabicVariant = 'darija' | 'msa';

const DARIJA_VARIANT_MARKERS = [
  'ديال', 'شنو', 'شحال', 'إمتى', 'امتى', 'علاش', 'كيفاش', 'واش', 'دابا', 'بزاف',
  'شوية', 'مزيان', 'ماشي', 'باقي', 'غادي', 'بغيت', 'بغيتي', 'خصو', 'خاصو', 'خاصني',
  'ندير', 'نعطيه', 'نعطي', 'كاين', 'ماكاينش', 'فين', 'شكون', 'واخا', 'عفاك', 'اللي',
  'فاش', 'حيت', 'غير', 'ولدك', 'بنتك', 'ولدي', 'بنتي', 'تخافيش', 'لباس', 'لاباس',
  'الجاي', 'فالمركز', 'تعطاش', 'مازال', 'كيبكي', 'كيتنفس', 'كيتقيأ', 'البارح', 'كيدير',
  'هادي', 'هاد', 'ديالو', 'ديالها', 'ديالنا', 'معايا', 'قولي', 'سول', 'سولتك',
];

const MSA_VARIANT_MARKERS = [
  'ما هو', 'ما هي', 'متى', 'كم', 'كيف', 'لماذا', 'هل', 'أين', 'من فضلك',
  'الذي', 'التي', 'يجب', 'يمكن', 'أريد', 'اللقاح', 'القادم', 'المقبل',
  'الموعد', 'الرضاعة', 'الحمى', 'طفلي', 'الرضيع', 'الدواء', 'أمس', 'ينبغي',
  'تطعيم', 'مطعوم', 'سوف', 'ليس', 'هذه', 'هذا', 'لدي', 'بخصوص', 'ماذا',
  'أعطيه', 'يتناول', 'يأخذ', 'المركز الصحي', 'ما عدد', 'ما وزن',
];

export function detectArabicVariant(text: string): ArabicVariant {
  const raw = text.trim();
  if (!raw) return 'darija';

  const tokens = raw.split(/[\s،,.;:!?؟()[\]{}"'«»\-/]+/).filter(Boolean);
  let darijaScore = 0;
  let msaScore = 0;

  for (const marker of DARIJA_VARIANT_MARKERS) {
    if (marker.includes(' ')) {
      if (raw.includes(marker)) darijaScore += 2;
    } else if (tokens.includes(marker)) {
      darijaScore += 2;
    }
  }

  for (const marker of MSA_VARIANT_MARKERS) {
    if (marker.includes(' ')) {
      if (raw.includes(marker)) msaScore += 2;
    } else if (tokens.includes(marker)) {
      msaScore += 2;
    }
  }

  if (msaScore > darijaScore) return 'msa';
  return 'darija';
}

export function resolveSpeechLocale(
  lang: AppLanguage,
  text: string,
  arabicVariant?: ArabicVariant
): string {
  if (lang === 'ar' || isPredominantlyArabic(text)) {
    const variant = arabicVariant ?? detectArabicVariant(text);
    return variant === 'msa' ? 'ar' : 'ar-MA';
  }
  if (lang === 'tzm') return 'ar-MA';
  return lang;
}

const DARIJA_ONES = [
  'صفر',
  'واحد',
  'جوج',
  'تلاتة',
  'ربعة',
  'خمسة',
  'ستة',
  'سبعة',
  'تمنية',
  'تسعود',
];

const DARIJA_NUM_0_19: string[] = [
  'صفر',
  'واحد',
  'جوج',
  'تلاتة',
  'ربعة',
  'خمسة',
  'ستة',
  'سبعة',
  'تمنية',
  'تسعود',
  'عشرة',
  'حداش',
  'طناش',
  'تلطاش',
  'ربعطاش',
  'خمسطاش',
  'سطاش',
  'سبعطاش',
  'تمنطاش',
  'تسعطاش',
];

const DARIJA_TENS: Record<number, string> = {
  20: 'عشرين',
  30: 'تلاتين',
  40: 'ربعين',
  50: 'خمسين',
  60: 'ستين',
  70: 'سبعين',
  80: 'تمنين',
  90: 'تسعين',
};

const DARIJA_HUNDREDS: Record<number, string> = {
  1: 'مية',
  2: 'ميتين',
  3: 'تلتمية',
  4: 'ربعمية',
  5: 'خمسمية',
  6: 'ستمية',
  7: 'سبعمية',
  8: 'تمنمية',
  9: 'تسعمية',
};

const DARIJA_THOUSANDS: Record<number, string> = {
  1: 'ألف',
  2: 'ألفين',
  3: 'تلتالاف',
  4: 'ربعلالاف',
  5: 'خمسالاف',
  6: 'ستالاف',
  7: 'سبعالاف',
  8: 'تمنالاف',
  9: 'تسعالاف',
};

const ARABIC_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'ماي',
  'يونيو',
  'يوليوز',
  'غشت',
  'شتنبر',
  'أكتوبر',
  'نونبر',
  'دجنبر',
];

const FOREIGN_MONTH_MAP: Array<[RegExp, string]> = [
  [/(?<![A-Za-zÀ-ÿ])(?:janvier|january|janv?\.?)(?![A-Za-zÀ-ÿ])/gi, 'يناير'],
  [/(?<![A-Za-zÀ-ÿ])(?:f[ée]vrier|february|f[ée]vr?\.?|feb\.?)(?![A-Za-zÀ-ÿ])/gi, 'فبراير'],
  [/(?<![A-Za-zÀ-ÿ])(?:mars|march)(?![A-Za-zÀ-ÿ])/gi, 'مارس'],
  [/(?<![A-Za-zÀ-ÿ])(?:avril|april|avr\.?|apr\.?)(?![A-Za-zÀ-ÿ])/gi, 'أبريل'],
  [/(?<![A-Za-zÀ-ÿ])(?:mai|may)(?![A-Za-zÀ-ÿ])/gi, 'ماي'],
  [/(?<![A-Za-zÀ-ÿ])(?:juin|june)(?![A-Za-zÀ-ÿ])/gi, 'يونيو'],
  [/(?<![A-Za-zÀ-ÿ])(?:juillet|july|juil\.?)(?![A-Za-zÀ-ÿ])/gi, 'يوليوز'],
  [/(?<![A-Za-zÀ-ÿ])(?:ao[ûu]t|august|aug\.?)(?![A-Za-zÀ-ÿ])/gi, 'غشت'],
  [/(?<![A-Za-zÀ-ÿ])(?:septembre|september|sept?\.?)(?![A-Za-zÀ-ÿ])/gi, 'شتنبر'],
  [/(?<![A-Za-zÀ-ÿ])(?:octobre|october|oct\.?)(?![A-Za-zÀ-ÿ])/gi, 'أكتوبر'],
  [/(?<![A-Za-zÀ-ÿ])(?:novembre|november|nov\.?)(?![A-Za-zÀ-ÿ])/gi, 'نونبر'],
  [/(?<![A-Za-zÀ-ÿ])(?:d[ée]cembre|december|d[ée]c\.?|dec\.?)(?![A-Za-zÀ-ÿ])/gi, 'دجنبر'],
];

const SPEECH_FRENCH_TO_DARIJA: Array<[RegExp, string]> = [
  [/(?<![A-Za-zÀ-ÿ])centre\s+de\s+sant[ée](?![A-Za-zÀ-ÿ])/gi, 'المركز الصحي'],
  [/(?<![A-Za-zÀ-ÿ])vaccins?|vaccinations?|vaccines?(?![A-Za-zÀ-ÿ])/gi, 'تلقيح'],
  [/(?<![A-Za-zÀ-ÿ])m[ée]dicaments?|medicines?|medications?(?![A-Za-zÀ-ÿ])/gi, 'دوا'],
  [/(?<![A-Za-zÀ-ÿ])biberons?|t[ée]t[ée]es?|feedings?|bottles?(?![A-Za-zÀ-ÿ])/gi, 'رضعة'],
  [/(?<![A-Za-zÀ-ÿ])fi[èe]vres?|fever(?![A-Za-zÀ-ÿ])/gi, 'سخونية'],
  [/(?<![A-Za-zÀ-ÿ])temp[ée]ratures?|temperature(?![A-Za-zÀ-ÿ])/gi, 'حرارة'],
  [/(?<![A-Za-zÀ-ÿ])m[ée]decins?|p[ée]diatres?|doctors?(?![A-Za-zÀ-ÿ])/gi, 'طبيب'],
  [/(?<![A-Za-zÀ-ÿ])couches?|diapers?(?![A-Za-zÀ-ÿ])/gi, 'حفاظة'],
  [/(?<![A-Za-zÀ-ÿ])sommeil|sleep(?![A-Za-zÀ-ÿ])/gi, 'نعاس'],
  [/(?<![A-Za-zÀ-ÿ])poids|weight(?![A-Za-zÀ-ÿ])/gi, 'وزن'],
  [/(?<![A-Za-zÀ-ÿ])taille|height(?![A-Za-zÀ-ÿ])/gi, 'طول'],
  [/(?<![A-Za-zÀ-ÿ])vitamines?|vitamins?(?![A-Za-zÀ-ÿ])/gi, 'فيتامين'],
  [/(?<![A-Za-zÀ-ÿ])semaines?|weeks?(?![A-Za-zÀ-ÿ])/gi, 'أسابيع'],
  [/(?<![A-Za-zÀ-ÿ])mois|months?(?![A-Za-zÀ-ÿ])/gi, 'شهور'],
  [/(?<![A-Za-zÀ-ÿ])jours?|days?(?![A-Za-zÀ-ÿ])/gi, 'أيام'],
  [/(?<![A-Za-zÀ-ÿ])heures?|hours?(?![A-Za-zÀ-ÿ])/gi, 'ساعات'],
  [/(?<![A-Za-zÀ-ÿ])minutes?(?![A-Za-zÀ-ÿ])/gi, 'دقائق'],
  [/(?<![A-Za-zÀ-ÿ])aujourd['’]hui(?![A-Za-zÀ-ÿ])/gi, 'اليوم'],
  [/(?<![A-Za-zÀ-ÿ])demain(?![A-Za-zÀ-ÿ])/gi, 'غدا'],
  [/(?<![A-Za-zÀ-ÿ])hier(?![A-Za-zÀ-ÿ])/gi, 'البارح'],
  [/(?<![A-Za-zÀ-ÿ])quinze(?![A-Za-zÀ-ÿ])/gi, 'خمسطاش'],
  [/(?<![A-Za-zÀ-ÿ])quatorze(?![A-Za-zÀ-ÿ])/gi, 'ربعطاش'],
  [/(?<![A-Za-zÀ-ÿ])treize(?![A-Za-zÀ-ÿ])/gi, 'تلطاش'],
  [/(?<![A-Za-zÀ-ÿ])douze(?![A-Za-zÀ-ÿ])/gi, 'طناش'],
  [/(?<![A-Za-zÀ-ÿ])onze(?![A-Za-zÀ-ÿ])/gi, 'حداش'],
  [/(?<![A-Za-zÀ-ÿ])dix(?![A-Za-zÀ-ÿ])/gi, 'عشرة'],
  [/(?<![A-Za-zÀ-ÿ])vingt(?![A-Za-zÀ-ÿ])/gi, 'عشرين'],
  [/(?<![A-Za-zÀ-ÿ])trente(?![A-Za-zÀ-ÿ])/gi, 'تلاتين'],
];

const MSA_ONES = [
  'صفر',
  'واحد',
  'اثنان',
  'ثلاثة',
  'أربعة',
  'خمسة',
  'ستة',
  'سبعة',
  'ثمانية',
  'تسعة',
];

const MSA_NUM_0_19: string[] = [
  'صفر',
  'واحد',
  'اثنان',
  'ثلاثة',
  'أربعة',
  'خمسة',
  'ستة',
  'سبعة',
  'ثمانية',
  'تسعة',
  'عشرة',
  'أحد عشر',
  'اثنا عشر',
  'ثلاثة عشر',
  'أربعة عشر',
  'خمسة عشر',
  'ستة عشر',
  'سبعة عشر',
  'ثمانية عشر',
  'تسعة عشر',
];

const MSA_TENS: Record<number, string> = {
  20: 'عشرون',
  30: 'ثلاثون',
  40: 'أربعون',
  50: 'خمسون',
  60: 'ستون',
  70: 'سبعون',
  80: 'ثمانون',
  90: 'تسعون',
};

const MSA_HUNDREDS: Record<number, string> = {
  1: 'مائة',
  2: 'مائتان',
  3: 'ثلاثمائة',
  4: 'أربعمائة',
  5: 'خمسمائة',
  6: 'ستمائة',
  7: 'سبعمائة',
  8: 'ثمانمائة',
  9: 'تسعمائة',
};

const MSA_THOUSANDS: Record<number, string> = {
  1: 'ألف',
  2: 'ألفان',
  3: 'ثلاثة آلاف',
  4: 'أربعة آلاف',
  5: 'خمسة آلاف',
  6: 'ستة آلاف',
  7: 'سبعة آلاف',
  8: 'ثمانية آلاف',
  9: 'تسعة آلاف',
};

function convertUnder1000(n: number, variant: ArabicVariant = 'darija'): string {
  if (n < 0) return convertUnder1000(Math.abs(n), variant);
  const nums = variant === 'msa' ? MSA_NUM_0_19 : DARIJA_NUM_0_19;
  const onesArr = variant === 'msa' ? MSA_ONES : DARIJA_ONES;
  const tensMap = variant === 'msa' ? MSA_TENS : DARIJA_TENS;
  const hundredsMap = variant === 'msa' ? MSA_HUNDREDS : DARIJA_HUNDREDS;
  const hundredWord = variant === 'msa' ? 'مائة' : 'مية';

  if (n < 20) return nums[n] || String(n);
  if (n < 100) {
    const tens = Math.floor(n / 10) * 10;
    const ones = n % 10;
    if (ones === 0) return tensMap[tens] || String(n);
    return `${onesArr[ones]} و${tensMap[tens]}`;
  }
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const hWord = hundredsMap[hundreds] || `${onesArr[hundreds]} ${hundredWord}`;
  if (rest === 0) return hWord;
  return `${hWord} و${convertUnder1000(rest, variant)}`;
}

export function numberToDarijaWord(n: number, variant: ArabicVariant = 'darija'): string {
  if (!Number.isFinite(n)) return '';
  const rounded = Math.round(Math.abs(n));
  if (rounded < 1000) return convertUnder1000(rounded, variant);
  const thousandsMap = variant === 'msa' ? MSA_THOUSANDS : DARIJA_THOUSANDS;
  const onesArr = variant === 'msa' ? MSA_ONES : DARIJA_ONES;
  if (rounded < 10000) {
    const thousands = Math.floor(rounded / 1000);
    const rest = rounded % 1000;
    const thWord = thousandsMap[thousands] || `${convertUnder1000(thousands, variant)} آلاف`;
    if (rest === 0) return thWord;
    return `${thWord} و${convertUnder1000(rest, variant)}`;
  }
  return String(rounded)
    .split('')
    .map((d) => onesArr[Number(d)] || d)
    .join(' ');
}

function normalizeDigitsToLatin(text: string): string {
  return text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function normalizeArabicForHumanSpeech(text: string, variant: ArabicVariant = 'darija'): string {
  const numWord = (n: number) => numberToDarijaWord(n, variant);
  const dayPrefix = variant === 'msa' ? 'يوم' : 'نهار';
  let out = normalizeDigitsToLatin(text);

  // Strip parenthetical codes like (RR1), (RR2), (BCG), (DTC), (HBV), (Polio)
  out = out.replace(/\([A-Za-z0-9\s/+_-]{1,24}\)/g, ' ');
  // Remove standalone parentheses characters while keeping their inner Arabic text
  out = out.replace(/[()（）]/g, ' ');

  // Remove standalone medical abbreviations that break natural Arabic reading
  out = out.replace(/(?<![A-Za-zÀ-ÿ])(?:RR1|RR2|BCG|DTC|HBV|VPI|Hib|Rota|Pneumo|Polio)(?![A-Za-zÀ-ÿ])/gi, ' ');

  // Translate any French or English month names into Arabic
  for (const [pattern, replacement] of FOREIGN_MONTH_MAP) {
    out = out.replace(pattern, replacement);
  }

  // Translate any leaked French/English words into Arabic/Darija
  for (const [pattern, replacement] of SPEECH_FRENCH_TO_DARIJA) {
    out = out.replace(pattern, replacement);
  }

  // Convert ISO dates: 2027-01-15 -> نهار خمسطاش يناير ألفين وسبعة وعشرين
  out = out.replace(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g, (_m, yStr: string, mStr: string, dStr: string) => {
    const year = Number(yStr);
    const month = Number(mStr);
    const day = Number(dStr);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${dayPrefix} ${numWord(day)} ${ARABIC_MONTHS[month - 1]} ${numWord(year)}`;
    }
    return `${numWord(day)} ${numWord(month)} ${numWord(year)}`;
  });

  // Convert slash dates: 15/01/2027 or 15/01
  out = out.replace(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g, (_match, aStr: string, bStr: string, yStr?: string) => {
    const a = Number(aStr);
    const b = Number(bStr);
    if (yStr) {
      const year = yStr.length === 2 ? 2000 + Number(yStr) : Number(yStr);
      if (b >= 1 && b <= 12 && a >= 1 && a <= 31) {
        return `${dayPrefix} ${numWord(a)} ${ARABIC_MONTHS[b - 1]} ${numWord(year)}`;
      }
    }
    if (b >= 1 && b <= 12 && a >= 1 && a <= 31 && (aStr.length === 2 || bStr.length === 2 || a > 12)) {
      return `${dayPrefix} ${numWord(a)} ${ARABIC_MONTHS[b - 1]}`;
    }
    return `${numWord(a)} من ${numWord(b)}`;
  });

  // Convert clock times: 09:30 -> الساعة تسعود وتلاتين دقيقة
  out = out.replace(/\b(\d{1,2}):(\d{2})\b/g, (_m, hStr: string, minStr: string) => {
    const h = Number(hStr);
    const min = Number(minStr);
    if (h > 23 || min > 59) return `${numWord(h)} و${numWord(min)}`;
    if (min === 0) return `الساعة ${numWord(h)}`;
    return `الساعة ${numWord(h)} و${numWord(min)} دقيقة`;
  });

  // Convert temperature: 38.5°C / 38,5°C / 38.5°
  out = out.replace(/(\d+)[.,](\d+)\s*°\s*[CF]?/gi, (_m, whole: string, frac: string) => {
    return `${numWord(Number(whole))} فاصلة ${numWord(Number(frac))} درجة`;
  });
  out = out.replace(/(\d+)\s*°\s*[CF]?/gi, (_m, whole: string) => {
    return `${numWord(Number(whole))} درجة`;
  });

  // Convert generic fractions like "2 / 8" -> "جوج من تمنية"
  out = out.replace(/(\d+)\s*\/\s*(\d+)/g, (_m, a: string, b: string) => {
    return `${numWord(Number(a))} من ${numWord(Number(b))}`;
  });

  // Smooth units (Arabic and Latin forms)
  out = out.replace(/(\d+(?:[.,]\d+)?)\s*(?:مل|ml)(?![A-Za-zÀ-ÿ])/gi, '$1 مليلتر');
  out = out.replace(/(\d+(?:[.,]\d+)?)\s*(?:كلغ|kg)(?![A-Za-zÀ-ÿ])/gi, '$1 كيلو');
  out = out.replace(/(\d+(?:[.,]\d+)?)\s*(?:سم|cm)(?![A-Za-zÀ-ÿ])/gi, '$1 سنتيم');
  out = out.replace(/(\d+)\s*س\s*و\s*(\d+)\s*د(?![\u0600-\u06FF])/g, '$1 ساعات و$2 دقيقة');
  out = out.replace(/(\d+)\s*س(?![\u0600-\u06FF])/g, '$1 ساعات');
  out = out.replace(/(\d+)\s*د(?![\u0600-\u06FF])/g, '$1 دقيقة');
  out = out.replace(/(\d+)\s*ش(?![\u0600-\u06FF])/g, '$1 شهور');

  // Replace decimal points/commas between digits with "فاصلة"
  out = out.replace(/(\d+)[.,](\d+)/g, (_m, whole: string, frac: string) => {
    return `${numWord(Number(whole))} فاصلة ${numWord(Number(frac))}`;
  });

  // Convert ALL remaining numbers (0..9999+) to Arabic/Darija words
  out = out.replace(/\d+/g, (numStr: string) => numWord(Number(numStr)));

  // Convert markdown table dividers & structural separators into smooth pauses
  out = out
    .replace(/\r?\n+/g, '، ')
    .replace(/\s*[-–—|·•+]+\s*/g, '، ')
    .replace(/\s*[:：]\s*/g, '، ');

  return out;
}

export function cleanTextForSpeech(
  text: string,
  lang: AppLanguage = 'ar',
  arabicVariant?: ArabicVariant
): string {
  let clean = text
    // Strip all emojis, pictographs, variation selectors
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, ' ')
    // Strip markdown symbols (*, #, _, `, ~, <, >, [, ])
    .replace(/[*#_`~<>[\]]+/g, ' ');

  if (lang === 'ar' || lang === 'tzm' || isPredominantlyArabic(clean)) {
    const resolvedVariant = arabicVariant ?? detectArabicVariant(clean);
    clean = normalizeArabicForHumanSpeech(clean, resolvedVariant);
  } else {
    // Keep full text for French/English/other languages; remove (RR1)-style codes & bare parens
    clean = clean.replace(/\([A-Z]{2,}[0-9]*\)/g, ' ').replace(/[()]/g, ' ');
  }

  return clean
    .replace(/نهار\s+نهار/g, 'نهار')
    .replace(/يوم\s+يوم/g, 'يوم')
    .replace(/الساعة[\s،,]+الساعة/g, 'الساعة')
    .replace(/(?:[،,]\s*){2,}/g, '، ')
    .replace(/\s+([،.,!؟?])/g, '$1')
    .replace(/([.!؟])\s*،/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[،,.\s]+|[،,\s]+$/g, '')
    .trim();
}

export function isBrowserTtsSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export function isHumanAudioSupported(): boolean {
  return isBrowserTtsSupported();
}

export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

export interface SpeechRecognitionErrorEventLike {
  error: string;
}

export interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

export function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

const BROWSER_TTS_LANGS: Record<AppLanguage, string> = {
  ar: 'ar-MA',
  fr: 'fr-FR',
  en: 'en-US',
  es: 'es-ES',
  tzm: 'ar-MA',
  nl: 'nl-NL',
  de: 'de-DE',
  it: 'it-IT',
};

const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

let activeAudioToken = 0;
let sharedAudioEl: HTMLAudioElement | null = null;
let audioUnlocked = false;
let activeAudio: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;
let activeUtterance: SpeechSynthesisUtterance | null = null;

function getSharedAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedAudioEl) {
    sharedAudioEl = new Audio();
    sharedAudioEl.preload = 'auto';
  }
  return sharedAudioEl;
}

export function unlockAudioOnGesture(): void {
  if (isBrowserTtsSupported()) {
    try {
      window.speechSynthesis.resume?.();
    } catch {
      // ignore
    }
  }

  if (audioUnlocked) return;
  const audio = getSharedAudio();
  if (!audio) return;

  try {
    audio.muted = true;
    audio.src = SILENT_WAV_DATA_URI;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          audio.pause();
          audio.currentTime = 0;
          audio.muted = false;
          audioUnlocked = true;
        })
        .catch(() => {
          audio.muted = false;
        });
    } else {
      audio.muted = false;
      audioUnlocked = true;
    }
  } catch {
    audio.muted = false;
  }
}

export function stopSpeaking(): void {
  activeAudioToken += 1;
  activeUtterance = null;
  if (activeAudio) {
    try {
      activeAudio.onended = null;
      activeAudio.onerror = null;
      activeAudio.pause();
      activeAudio.currentTime = 0;
    } catch {
      // ignore
    }
    activeAudio = null;
  }
  if (activeObjectUrl) {
    try {
      URL.revokeObjectURL(activeObjectUrl);
    } catch {
      // ignore
    }
    activeObjectUrl = null;
  }
  if (!isBrowserTtsSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}

const ARABIC_VOICE_NAME_RE =
  /arabic|عرب|laila|hoda|salma|zariyah|fatima|amira|amina|nour|tarik|majed|maged|naayf|shakir|hamed|youssef/i;
const ARABIC_FEMALE_NAME_RE = /laila|hoda|salma|zariyah|fatima|amira|amina|nour|female|woman/i;

function selectBrowserVoice(
  voices: SpeechSynthesisVoice[],
  lang: AppLanguage,
  speechLocale?: string
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;

  const normLang = (v: SpeechSynthesisVoice) => (v.lang || '').replace('_', '-').toLowerCase();

  if (lang === 'ar' || lang === 'tzm' || speechLocale === 'ar-MA' || speechLocale === 'ar') {
    const arVoices = voices.filter(
      (v) => normLang(v).startsWith('ar') || ARABIC_VOICE_NAME_RE.test(v.name || '')
    );
    if (arVoices.length === 0) return null;

    const pickPreferred = (list: SpeechSynthesisVoice[]) =>
      list.find((v) => ARABIC_FEMALE_NAME_RE.test(v.name || '')) || list[0];

    if (speechLocale === 'ar') {
      const msaVoices = arVoices.filter((v) => /^ar-(sa|001|eg|ae|jo|kw|qa)$/.test(normLang(v)) || normLang(v) === 'ar');
      if (msaVoices.length > 0) return pickPreferred(msaVoices);
      return pickPreferred(arVoices);
    }

    const maVoices = arVoices.filter((v) => normLang(v) === 'ar-ma');
    if (maVoices.length > 0) return pickPreferred(maVoices);

    const maghrebVoices = arVoices.filter((v) => /^ar-(dz|tn|ly)$/.test(normLang(v)));
    if (maghrebVoices.length > 0) return pickPreferred(maghrebVoices);

    const majorArVoices = arVoices.filter((v) => /^ar-(sa|eg|ae|001|kw|qa|jo)$/.test(normLang(v)));
    if (majorArVoices.length > 0) return pickPreferred(majorArVoices);

    return pickPreferred(arVoices);
  }

  const target = (BROWSER_TTS_LANGS[lang] || 'ar-MA').toLowerCase();
  const prefix = target.split('-')[0];
  return (
    voices.find((v) => normLang(v) === target) ||
    voices.find((v) => normLang(v).startsWith(prefix)) ||
    null
  );
}

function waitForBrowserVoices(timeoutMs = 600): Promise<SpeechSynthesisVoice[]> {
  if (!isBrowserTtsSupported()) return Promise.resolve([]);
  const existing = window.speechSynthesis.getVoices();
  if (existing.length > 0) return Promise.resolve(existing);

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try {
        window.speechSynthesis.removeEventListener('voiceschanged', finish);
      } catch {
        // ignore
      }
      resolve(window.speechSynthesis.getVoices());
    };
    const timer = window.setTimeout(finish, timeoutMs);
    try {
      window.speechSynthesis.addEventListener('voiceschanged', finish);
    } catch {
      finish();
    }
  });
}

function splitTextForBrowserSpeech(text: string, maxLen = 220): string[] {
  if (text.length <= maxLen) return [text];
  const rawParts = text.split(/(?<=[.!?؟،])\s+/).map((p) => p.trim()).filter(Boolean);
  if (rawParts.length <= 1) return [text];

  const chunks: string[] = [];
  let current = '';
  for (const part of rawParts) {
    if (!current) {
      current = part;
    } else if (current.length + 1 + part.length <= maxLen) {
      current = `${current} ${part}`;
    } else {
      chunks.push(current);
      current = part;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

interface SpeakCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
}

async function speakWithBrowser(
  cleanedText: string,
  effectiveLang: AppLanguage,
  speechLocale: string,
  token: number,
  callbacks?: SpeakCallbacks
): Promise<boolean> {
  if (!isBrowserTtsSupported()) {
    callbacks?.onEnd?.();
    return false;
  }

  try {
    const voices = await waitForBrowserVoices(600);
    if (token !== activeAudioToken) return false;

    const hasArabic = isPredominantlyArabic(cleanedText);
    const speakLang: AppLanguage = hasArabic ? 'ar' : effectiveLang;
    const effectiveLocale = hasArabic
      ? speechLocale === 'ar'
        ? 'ar'
        : 'ar-MA'
      : speechLocale;
    const matchedVoice = selectBrowserVoice(voices, speakLang, effectiveLocale);
    const targetBcp47 =
      effectiveLocale === 'ar-MA'
        ? 'ar-MA'
        : effectiveLocale === 'ar'
          ? 'ar'
          : BROWSER_TTS_LANGS[speakLang] || 'ar-MA';

    const chunks = splitTextForBrowserSpeech(cleanedText, 220);
    let started = false;

    const speakChunk = (index: number) => {
      if (token !== activeAudioToken) return;
      if (index >= chunks.length) {
        activeUtterance = null;
        callbacks?.onEnd?.();
        return;
      }

      const utterance = new SpeechSynthesisUtterance(chunks[index]);
      activeUtterance = utterance;
      utterance.lang = targetBcp47;
      utterance.rate = 0.95;
      utterance.pitch = 1.0;
      if (matchedVoice) {
        utterance.voice = matchedVoice;
      }

      utterance.onstart = () => {
        if (token !== activeAudioToken) return;
        if (!started) {
          started = true;
          callbacks?.onStart?.();
        }
      };
      utterance.onend = () => {
        if (activeUtterance === utterance) activeUtterance = null;
        if (token !== activeAudioToken) return;
        speakChunk(index + 1);
      };
      utterance.onerror = () => {
        if (activeUtterance === utterance) activeUtterance = null;
        if (token !== activeAudioToken) return;
        speakChunk(index + 1);
      };

      window.speechSynthesis.speak(utterance);
    };

    if (!started) {
      started = true;
      callbacks?.onStart?.();
    }
    speakChunk(0);
    return true;
  } catch {
    activeUtterance = null;
    callbacks?.onEnd?.();
    return false;
  }
}

export async function speakHuman(
  text: string,
  lang: AppLanguage,
  callbacks?: SpeakCallbacks,
  arabicVariant?: ArabicVariant
): Promise<boolean> {
  // Ignore browser/Chrome locale: ONLY the answer's language controls voice locale
  const effectiveLang: AppLanguage = isPredominantlyArabic(text)
    ? 'ar'
    : detectLanguageFromText(text, lang);
  const resolvedVariant: ArabicVariant | undefined =
    effectiveLang === 'ar' ? (arabicVariant ?? detectArabicVariant(text)) : undefined;
  const speechLocale = resolveSpeechLocale(effectiveLang, text, resolvedVariant);
  const cleanedText = cleanTextForSpeech(text, effectiveLang, resolvedVariant);
  if (!cleanedText) {
    callbacks?.onEnd?.();
    return false;
  }

  stopSpeaking();
  const token = activeAudioToken;

  // Try ONE plain HTTP fetch via backend (ElevenLabs eleven_multilingual_v2, NO WebSocket)
  try {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: cleanedText, lang: effectiveLang, speechLocale }),
    });
    if (token !== activeAudioToken) return false;

    if (res.ok) {
      const data = (await res.json()) as {
        ok?: boolean;
        audioBase64?: string;
        mimeType?: string;
      };
      if (token !== activeAudioToken) return false;

      if (data.ok && data.audioBase64) {
        const binary = atob(data.audioBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: data.mimeType || 'audio/mpeg' });
        const url = URL.createObjectURL(blob);
        const audio = getSharedAudio() || new Audio();
        audio.onended = null;
        audio.onerror = null;
        audio.muted = false;
        audio.src = url;
        audio.currentTime = 0;
        activeObjectUrl = url;
        activeAudio = audio;
        audio.onended = () => {
          if (token !== activeAudioToken) return;
          stopSpeaking();
          callbacks?.onEnd?.();
        };
        audio.onerror = () => {
          if (token !== activeAudioToken) return;
          stopSpeaking();
          void speakWithBrowser(cleanedText, effectiveLang, speechLocale, activeAudioToken, callbacks);
        };
        callbacks?.onStart?.();
        await audio.play();
        return true;
      }
    }
  } catch {
    if (token !== activeAudioToken) return false;
  }

  return speakWithBrowser(cleanedText, effectiveLang, speechLocale, token, callbacks);
}
