import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = 'gemini-helium';

const ALLOWED_LANGS = new Set(['ar', 'fr', 'en', 'es', 'tzm', 'nl', 'de', 'it']);

const LANG_NAMES: Record<string, string> = {
  ar: 'Moroccan Darija (الدارجة المغربية البسيطة) written in Arabic script',
  fr: 'French (Français)',
  en: 'English',
  es: 'Spanish (Español)',
  tzm: 'Tamazight (ⵜⴰⵎⴰⵣⵉⵖⵜ / Tarifit or Central Atlas Tamazight)',
  nl: 'Dutch (Nederlands)',
  de: 'German (Deutsch)',
  it: 'Italian (Italiano)',
};

const URGENT_PHRASES: Record<string, string> = {
  ar: 'سير للطبيب دابا.',
  fr: 'Allez voir un médecin maintenant.',
  en: 'See a doctor right now.',
  es: 'Ve al médico ahora mismo.',
  tzm: 'Ddu ɣer uṭbib imira.',
  nl: 'Ga nu meteen naar een dokter.',
  de: 'Geh sofort zum Arzt.',
  it: 'Vai subito dal medico.',
};

interface AskRequestBody {
  question?: unknown;
  userLang?: unknown;
  arabicVariant?: unknown;
  babyData?: unknown;
  history?: unknown;
}

type ArabicVariant = 'darija' | 'msa';

const DARIJA_MARKERS_SERVER = [
  'ديال', 'شنو', 'شحال', 'إمتى', 'امتى', 'علاش', 'كيفاش', 'واش', 'دابا', 'بزاف',
  'شوية', 'مزيان', 'ماشي', 'باقي', 'غادي', 'بغيت', 'بغيتي', 'خصو', 'خاصو', 'خاصني',
  'ندير', 'نعطيه', 'نعطي', 'كاين', 'ماكاينش', 'فين', 'شكون', 'واخا', 'عفاك', 'اللي',
  'فاش', 'حيت', 'غير', 'ولدك', 'بنتك', 'ولدي', 'بنتي', 'تخافيش', 'لباس', 'لاباس',
  'الجاي', 'فالمركز', 'تعطاش', 'مازال', 'كيبكي', 'كيتنفس', 'كيتقيأ', 'البارح', 'كيدير',
  'هادي', 'هاد', 'ديالو', 'ديالها', 'ديالنا', 'معايا', 'قولي', 'سول', 'سولتك',
];

const MSA_MARKERS_SERVER = [
  'ما هو', 'ما هي', 'متى', 'كم', 'كيف', 'لماذا', 'هل', 'أين', 'من فضلك',
  'الذي', 'التي', 'يجب', 'يمكن', 'أريد', 'اللقاح', 'القادم', 'المقبل',
  'الموعد', 'الرضاعة', 'الحمى', 'طفلي', 'الرضيع', 'الدواء', 'أمس', 'ينبغي',
  'تطعيم', 'مطعوم', 'سوف', 'ليس', 'هذه', 'هذا', 'لدي', 'بخصوص', 'ماذا',
  'أعطيه', 'يتناول', 'يأخذ', 'المركز الصحي', 'ما عدد', 'ما وزن',
];

function detectArabicVariantServer(text: string): ArabicVariant {
  const raw = text.trim();
  if (!raw) return 'darija';
  const tokens = raw.split(/[\s،,.;:!?؟()[\]{}"'«»\-/]+/).filter(Boolean);
  let darijaScore = 0;
  let msaScore = 0;
  for (const marker of DARIJA_MARKERS_SERVER) {
    if (marker.includes(' ')) {
      if (raw.includes(marker)) darijaScore += 2;
    } else if (tokens.includes(marker)) {
      darijaScore += 2;
    }
  }
  for (const marker of MSA_MARKERS_SERVER) {
    if (marker.includes(' ')) {
      if (raw.includes(marker)) msaScore += 2;
    } else if (tokens.includes(marker)) {
      msaScore += 2;
    }
  }
  return msaScore > darijaScore ? 'msa' : 'darija';
}

interface HistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

interface CitationSource {
  url: string;
  title?: string;
}

function isPredominantlyArabicServer(text: string): boolean {
  const arCount = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const latinCount = (text.match(/[A-Za-zÀ-ÿ]/g) || []).length;
  if (arCount === 0) return false;
  return arCount / (arCount + latinCount) >= 0.35;
}

function detectServerLang(text: string, fallback: string): string {
  const raw = text.trim();
  if (isPredominantlyArabicServer(raw)) return 'ar';
  if (/[\u2D30-\u2D7F]/.test(raw)) return 'tzm';
  const lower = ` ${raw.toLowerCase()} `;
  if (/(?<![A-Za-zÀ-ÿ])(bonjour|salut|comment|est-ce que|est-ce|merci|bébé|bebe|combien|poids|vaccin|médicament|medicament|fièvre|fievre|manger|dormi|dormir|couche|biberon|quel|quelle|pourquoi)(?![A-Za-zÀ-ÿ])/.test(lower)) return 'fr';
  if (/(?<![A-Za-zÀ-ÿ])(hola|como|cómo|gracias|cuánto|cuanto|peso|vacuna|medicina|fiebre|comer|pañal|panal|sueño|sueno|dormir)(?![A-Za-zÀ-ÿ])/.test(lower)) return 'es';
  if (/(?<![A-Za-zÀ-ÿ])(hallo|bedankt|hoeveel|gewicht|vaccinatie|medicijn|luier|koorts|slaap|eten)(?![A-Za-zÀ-ÿ])/.test(lower)) return 'nl';
  if (/(?<![A-Za-zÀ-ÿ])(wie viel|impfung|medikament|windel|fieber|schlaf|arzt|essen|hallo|danke)(?![A-Za-zÀ-ÿ])/.test(lower)) return 'de';
  if (/(?<![A-Za-zÀ-ÿ])(ciao|grazie|quanto|vaccino|pannolino|febbre|sonno|mangiare|medico)(?![A-Za-zÀ-ÿ])/.test(lower)) return 'it';
  if (/(?<![A-Za-zÀ-ÿ])(what|how|is|hello|hi|thanks|how much|how many|weight|vaccine|medicine|diaper|fever|sleep|eat|doctor)(?![A-Za-zÀ-ÿ])/.test(lower)) return 'en';
  return fallback;
}

let cachedAudioAi: GoogleGenAI | null = null;
let cachedAudioKey: string | null = null;

function getGenAIClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function getAudioGenAIClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (cachedAudioAi && cachedAudioKey === apiKey) {
    return cachedAudioAi;
  }
  // Audio transcription requires v1beta
  cachedAudioAi = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  cachedAudioKey = apiKey;
  return cachedAudioAi;
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizeBabyData(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const allowedKeys = [
    'name',
    'age',
    'gender',
    'weight',
    'height',
    'headCm',
    'feedsToday',
    'sleepToday',
    'diapersToday',
    'nextVaccine',
    'medicine',
    'latestFever',
    'allergies',
    'mealsToday',
    'upcomingAppointment',
  ];
  const clean: Record<string, string> = {};
  const record = raw as Record<string, unknown>;
  for (const key of allowedKeys) {
    const val = record[key];
    if (typeof val === 'string' && val.trim()) {
      clean[key] = val.trim().slice(0, 240);
    }
  }
  return clean;
}

function buildAbsoluteLanguageRule(userLang: string, arabicVariant: ArabicVariant = 'darija'): string {
  const label =
    userLang === 'ar'
      ? arabicVariant === 'msa'
        ? 'Modern Standard Arabic (العربية الفصحى النقية 100%)'
        : 'Moroccan Darija (الدارجة المغربية النقية 100%)'
      : LANG_NAMES[userLang] || 'Moroccan Darija (الدارجة المغربية النقية 100%)';
  return [
    `ABSOLUTE GOLDEN RULE: Answer 100% in the exact language of the user's last question. NEVER mix languages.`,
    `IGNORE browser language, IGNORE system language, IGNORE Chrome/Windows/phone language. Apply identically on desktop AND mobile.`,
    userLang === 'ar'
      ? arabicVariant === 'msa'
        ? `Target: ${label}. Write 100% clear, warm Modern Standard Arabic (الفصحى). ZERO Moroccan Darija words (never ديال/شنو/شحال/دابا/واش). ZERO French words or French month names.`
        : `Target: ${label}. Write 100% pure Moroccan Darija. ZERO French words (never médicament, vaccin, biberon, température, fièvre, dormir, janvier). ALWAYS use: دوا، تلقيح، رضعة، حرارة، سخونية، نعاس، يناير.`
      : `Target: ${label}. Reply 100% in ${label} with ZERO words in any other language.`,
  ].join(' ');
}

const DARIJA_REPLACEMENTS: Array<[RegExp, string]> = [
  [/(?<![A-Za-zÀ-ÿ])pas\s+encore\s+donn[ée]e?s?(?![A-Za-zÀ-ÿ])/gi, 'باقي ما تعطاش'],
  [/(?<![A-Za-zÀ-ÿ])d[ée]j[àa]\s+donn[ée]e?s?(?![A-Za-zÀ-ÿ])/gi, 'تعطى'],
  [/(?<![A-Za-zÀ-ÿ])non\s+donn[ée]e?s?(?![A-Za-zÀ-ÿ])/gi, 'باقي ما تعطاش'],
  [/(?<![A-Za-zÀ-ÿ])pas\s+donn[ée]e?s?(?![A-Za-zÀ-ÿ])/gi, 'باقي ما تعطاش'],
  [/(?<![A-Za-zÀ-ÿ])not\s+(?:yet\s+)?given(?:\s+yet)?(?![A-Za-zÀ-ÿ])/gi, 'باقي ما تعطاش'],
  [/(?<![A-Za-zÀ-ÿ])already\s+given(?![A-Za-zÀ-ÿ])/gi, 'تعطى'],
  [/(?<![A-Za-zÀ-ÿ])en\s+retard(?![A-Za-zÀ-ÿ])/gi, 'فات الوقت'],
  [/(?<![A-Za-zÀ-ÿ])aujourd['’]hui(?![A-Za-zÀ-ÿ])/gi, 'اليوم'],
  [/(?<![A-Za-zÀ-ÿ])demain(?![A-Za-zÀ-ÿ])/gi, 'غدا'],
  [/(?<![A-Za-zÀ-ÿ])hier(?![A-Za-zÀ-ÿ])/gi, 'البارح'],
  [/(?<![A-Za-zÀ-ÿ])bonjour(?![A-Za-zÀ-ÿ])/gi, 'السلام عليكم'],
  [/(?<![A-Za-zÀ-ÿ])bonsoir(?![A-Za-zÀ-ÿ])/gi, 'مساء الخير'],
  [/(?<![A-Za-zÀ-ÿ])merci(?:\s+beaucoup)?(?![A-Za-zÀ-ÿ])/gi, 'شكرا'],
  [/(?<![A-Za-zÀ-ÿ])m[ée]dicaments?(?![A-Za-zÀ-ÿ])/gi, 'دوا'],
  [/(?<![A-Za-zÀ-ÿ])medications?(?![A-Za-zÀ-ÿ])/gi, 'دوا'],
  [/(?<![A-Za-zÀ-ÿ])medicines?(?![A-Za-zÀ-ÿ])/gi, 'دوا'],
  [/(?<![A-Za-zÀ-ÿ])vitamines?(?![A-Za-zÀ-ÿ])/gi, 'فيتامين'],
  [/(?<![A-Za-zÀ-ÿ])vitamins?(?![A-Za-zÀ-ÿ])/gi, 'فيتامين'],
  [/(?<![A-Za-zÀ-ÿ])donn[ée]e?s?(?![A-Za-zÀ-ÿ])/gi, 'تعطى'],
  [/(?<![A-Za-zÀ-ÿ])donner(?![A-Za-zÀ-ÿ])/gi, 'تعطي'],
  [/(?<![A-Za-zÀ-ÿ])given(?![A-Za-zÀ-ÿ])/gi, 'تعطى'],
  [/(?<![A-Za-zÀ-ÿ])biberons?(?![A-Za-zÀ-ÿ])/gi, 'رضعة'],
  [/(?<![A-Za-zÀ-ÿ])t[ée]t[ée]es?(?![A-Za-zÀ-ÿ])/gi, 'رضعة'],
  [/(?<![A-Za-zÀ-ÿ])feedings?(?![A-Za-zÀ-ÿ])/gi, 'رضعة'],
  [/(?<![A-Za-zÀ-ÿ])feeds?(?![A-Za-zÀ-ÿ])/gi, 'رضعات'],
  [/(?<![A-Za-zÀ-ÿ])bottles?(?![A-Za-zÀ-ÿ])/gi, 'رضعة'],
  [/(?<![A-Za-zÀ-ÿ])lait(?![A-Za-zÀ-ÿ])/gi, 'حليب'],
  [/(?<![A-Za-zÀ-ÿ])milk(?![A-Za-zÀ-ÿ])/gi, 'حليب'],
  [/(?<![A-Za-zÀ-ÿ])vaccinations?(?![A-Za-zÀ-ÿ])/gi, 'تلقيح'],
  [/(?<![A-Za-zÀ-ÿ])vaccins?(?![A-Za-zÀ-ÿ])/gi, 'تلقيح'],
  [/(?<![A-Za-zÀ-ÿ])vaccines?(?![A-Za-zÀ-ÿ])/gi, 'تلقيح'],
  [/(?<![A-Za-zÀ-ÿ])poids(?![A-Za-zÀ-ÿ])/gi, 'وزن'],
  [/(?<![A-Za-zÀ-ÿ])weight(?![A-Za-zÀ-ÿ])/gi, 'وزن'],
  [/(?<![A-Za-zÀ-ÿ])taille(?![A-Za-zÀ-ÿ])/gi, 'طول'],
  [/(?<![A-Za-zÀ-ÿ])height(?![A-Za-zÀ-ÿ])/gi, 'طول'],
  [/(?<![A-Za-zÀ-ÿ])sommeil(?![A-Za-zÀ-ÿ])/gi, 'نعاس'],
  [/(?<![A-Za-zÀ-ÿ])dormir(?![A-Za-zÀ-ÿ])/gi, 'نعاس'],
  [/(?<![A-Za-zÀ-ÿ])dormi(?![A-Za-zÀ-ÿ])/gi, 'نعس'],
  [/(?<![A-Za-zÀ-ÿ])sleep(?![A-Za-zÀ-ÿ])/gi, 'نعاس'],
  [/(?<![A-Za-zÀ-ÿ])couches?(?![A-Za-zÀ-ÿ])/gi, 'حفاظة'],
  [/(?<![A-Za-zÀ-ÿ])diapers?(?![A-Za-zÀ-ÿ])/gi, 'حفاظة'],
  [/(?<![A-Za-zÀ-ÿ])fi[èe]vres?(?![A-Za-zÀ-ÿ])/gi, 'سخونية'],
  [/(?<![A-Za-zÀ-ÿ])fever(?![A-Za-zÀ-ÿ])/gi, 'سخونية'],
  [/(?<![A-Za-zÀ-ÿ])temp[ée]rature(?![A-Za-zÀ-ÿ])/gi, 'حرارة'],
  [/(?<![A-Za-zÀ-ÿ])temperature(?![A-Za-zÀ-ÿ])/gi, 'حرارة'],
  [/(?<![A-Za-zÀ-ÿ])m[ée]decins?(?![A-Za-zÀ-ÿ])/gi, 'طبيب'],
  [/(?<![A-Za-zÀ-ÿ])p[ée]diatres?(?![A-Za-zÀ-ÿ])/gi, 'طبيب'],
  [/(?<![A-Za-zÀ-ÿ])doctors?(?![A-Za-zÀ-ÿ])/gi, 'طبيب'],
  [/(?<![A-Za-zÀ-ÿ])urgences?(?![A-Za-zÀ-ÿ])/gi, 'مستعجل'],
  [/(?<![A-Za-zÀ-ÿ])urgent(?![A-Za-zÀ-ÿ])/gi, 'مستعجل'],
  [/(?<![A-Za-zÀ-ÿ])emergency(?![A-Za-zÀ-ÿ])/gi, 'مستعجل'],
  [/(?<![A-Za-zÀ-ÿ])manger(?![A-Za-zÀ-ÿ])/gi, 'ماكلة'],
  [/(?<![A-Za-zÀ-ÿ])repas(?![A-Za-zÀ-ÿ])/gi, 'ماكلة'],
  [/(?<![A-Za-zÀ-ÿ])meals?(?![A-Za-zÀ-ÿ])/gi, 'وجبات'],
  [/(?<![A-Za-zÀ-ÿ])pur[ée]es?(?![A-Za-zÀ-ÿ])/gi, 'بوري'],
  [/(?<![A-Za-zÀ-ÿ])allergies?(?![A-Za-zÀ-ÿ])/gi, 'حساسية'],
  [/(?<![A-Za-zÀ-ÿ])allergy(?![A-Za-zÀ-ÿ])/gi, 'حساسية'],
  [/(?<![A-Za-zÀ-ÿ])dans(?![A-Za-zÀ-ÿ])/gi, 'من بعد'],
  [/(?<![A-Za-zÀ-ÿ])mois(?![A-Za-zÀ-ÿ])/gi, 'شهور'],
  [/(?<![A-Za-zÀ-ÿ])months?(?![A-Za-zÀ-ÿ])/gi, 'شهور'],
  [/(?<![A-Za-zÀ-ÿ])jours?(?![A-Za-zÀ-ÿ])/gi, 'أيام'],
  [/(?<![A-Za-zÀ-ÿ])days?(?![A-Za-zÀ-ÿ])/gi, 'أيام'],
  [/(?<![A-Za-zÀ-ÿ])heures?(?![A-Za-zÀ-ÿ])/gi, 'ساعات'],
  [/(?<![A-Za-zÀ-ÿ])hours?(?![A-Za-zÀ-ÿ])/gi, 'ساعات'],
  [/(?<![A-Za-zÀ-ÿ])minutes?(?![A-Za-zÀ-ÿ])/gi, 'دقائق'],
  [/(?<![A-Za-zÀ-ÿ])semaines?(?![A-Za-zÀ-ÿ])/gi, 'أسابيع'],
  [/(?<![A-Za-zÀ-ÿ])weeks?(?![A-Za-zÀ-ÿ])/gi, 'أسابيع'],
  [/(?<![A-Za-zÀ-ÿ])b[ée]b[ée]s?(?![A-Za-zÀ-ÿ])/gi, 'طفل'],
  [/(?<![A-Za-zÀ-ÿ])enfants?(?![A-Za-zÀ-ÿ])/gi, 'طفل'],
  [/(?<![A-Za-zÀ-ÿ])baby(?![A-Za-zÀ-ÿ])/gi, 'طفل'],
  [/(?<![A-Za-zÀ-ÿ])centre\s+de\s+sant[ée](?![A-Za-zÀ-ÿ])/gi, 'المركز الصحي'],
  [/(?<![A-Za-zÀ-ÿ])(?:janvier|january)(?![A-Za-zÀ-ÿ])/gi, 'يناير'],
  [/(?<![A-Za-zÀ-ÿ])(?:f[ée]vrier|february)(?![A-Za-zÀ-ÿ])/gi, 'فبراير'],
  [/(?<![A-Za-zÀ-ÿ])(?:mars|march)(?![A-Za-zÀ-ÿ])/gi, 'مارس'],
  [/(?<![A-Za-zÀ-ÿ])(?:avril|april)(?![A-Za-zÀ-ÿ])/gi, 'أبريل'],
  [/(?<![A-Za-zÀ-ÿ])(?:mai|may)(?![A-Za-zÀ-ÿ])/gi, 'ماي'],
  [/(?<![A-Za-zÀ-ÿ])(?:juin|june)(?![A-Za-zÀ-ÿ])/gi, 'يونيو'],
  [/(?<![A-Za-zÀ-ÿ])(?:juillet|july)(?![A-Za-zÀ-ÿ])/gi, 'يوليوز'],
  [/(?<![A-Za-zÀ-ÿ])(?:ao[ûu]t|august)(?![A-Za-zÀ-ÿ])/gi, 'غشت'],
  [/(?<![A-Za-zÀ-ÿ])(?:septembre|september)(?![A-Za-zÀ-ÿ])/gi, 'شتنبر'],
  [/(?<![A-Za-zÀ-ÿ])(?:octobre|october)(?![A-Za-zÀ-ÿ])/gi, 'أكتوبر'],
  [/(?<![A-Za-zÀ-ÿ])(?:novembre|november)(?![A-Za-zÀ-ÿ])/gi, 'نونبر'],
  [/(?<![A-Za-zÀ-ÿ])(?:d[ée]cembre|december)(?![A-Za-zÀ-ÿ])/gi, 'دجنبر'],
  [/(\d)\s*ml(?![A-Za-zÀ-ÿ])/gi, '$1مل'],
  [/(?<![A-Za-zÀ-ÿ])ml(?![A-Za-zÀ-ÿ])/gi, 'مل'],
  [/(?<![A-Za-zÀ-ÿ])kg(?![A-Za-zÀ-ÿ])/gi, 'كلغ'],
  [/(?<![A-Za-zÀ-ÿ])cm(?![A-Za-zÀ-ÿ])/gi, 'سم'],
];

function sanitizeDarijaOutput(text: string): string {
  let out = text;
  for (const [pattern, replacement] of DARIJA_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  out = out
    .replace(/\s*\.\s*\./g, '.')
    .replace(/\s+([،.,!؟])/g, '$1')
    .replace(/([،.])\s*([،.])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return out;
}

function sanitizeHistory(raw: unknown, detectedLang: string): HistoryTurn[] {
  if (!Array.isArray(raw)) return [];
  const turns: HistoryTurn[] = [];
  for (const item of raw.slice(-6)) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Record<string, unknown>;
    const role = entry.role === 'assistant' ? 'assistant' : entry.role === 'user' ? 'user' : null;
    const text = sanitizeText(entry.text, 600);
    if (!role || !text) continue;

    // Prevent mismatched-language history from leaking into replies
    if (detectedLang === 'ar') {
      const hasArabic = isPredominantlyArabicServer(text);
      const hasMixedFrench = /(?<![A-Za-zÀ-ÿ])(médicament|medicament|pas encore|donné|biberon|vaccin|poids|sommeil|couche)(?![A-Za-zÀ-ÿ])/i.test(text);
      if (!hasArabic || hasMixedFrench) continue;
    } else if (isPredominantlyArabicServer(text)) {
      continue;
    }

    turns.push({ role, text });
  }
  return turns;
}

function buildSystemInstruction(
  userLang: string,
  babyData: Record<string, string>,
  arabicVariant: ArabicVariant = 'darija'
): string {
  const langName =
    userLang === 'ar'
      ? arabicVariant === 'msa'
        ? 'Modern Standard Arabic (العربية الفصحى)'
        : LANG_NAMES.ar
      : LANG_NAMES[userLang] || LANG_NAMES.ar;
  const urgentPhrase = URGENT_PHRASES[userLang] || URGENT_PHRASES.ar;
  const absoluteRule = buildAbsoluteLanguageRule(userLang, arabicVariant);

  const lines = [
    absoluteRule,
    `You are a warm, gentle, reassuring Moroccan pediatric helper inside the Tifli family baby tracker app.`,
    `Target language for this reply (based ONLY on the user's question): ${langName}.`,
    `Even if web search results, HTTP headers, or the user's computer/browser locale are in French or another language, IGNORE their language and write 100% in ${langName}.`,
    userLang === 'ar'
      ? arabicVariant === 'msa'
        ? [
            `Style rules for Modern Standard Arabic (العربية الفصحى 100%):`,
            `- Write warm, simple, clear Modern Standard Arabic understood by every parent.`,
            `- ZERO Moroccan Darija words and ZERO French words or French month names.`,
            `- When answering with a date or schedule, write a full warm sentence: "موعد اللقاح القادم لآدم هو يوم 15 يناير في المركز الصحي. لا تقلقي، قد تظهر حرارة خفيفة وتزول بسرعة."`,
          ].join('\n')
        : [
            `Style rules for Moroccan Darija (الدارجة المغربية الفصحى النقية):`,
            `- Speak clean, warm, everyday home Moroccan Darija that any Moroccan mother understands immediately.`,
            `- Speak calmly and gently like a caring Moroccan doctor reassuring a mother, sentence by sentence.`,
            `- Use simple warm Moroccan words ONLY: ولدك، بنتك، دوا، تلقيح، رضعة، حرارة، سخونية، نعاس، الطبيب، الحليب.`,
            `- NEVER use stiff news-broadcast classical Arabic, NEVER use rough street slang, and NEVER insert French words or French month names (never janvier/février/mars — always يناير/فبراير/مارس).`,
            `- Keep sentences short with clear natural pauses (commas and periods) so the mother understands and feels comforted.`,
            `- When answering with a date or schedule, always write a full warm sentence in Darija. Example: "التلقيح الجاي ديال آدم نهار 15 يناير، فالمركز الصحي. ما تخافيش، غير شوية ديال السخونية وغادي يدوز."`,
          ].join('\n')
      : `Speak calmly, warmly, and reassuringly in short clear sentences with natural pauses.`,
    `Always write complete, natural, full sentences (NEVER reply with bare numbers like "9 - 18", NEVER output markdown tables). Plain text only, NO markdown bullets, NO asterisks, NO code blocks, NO parenthetical codes like (RR1).`,
    `Keep answers concise and clear (2 to 4 short sentences max) and read the full details smoothly.`,
    `Use the child's real live data from Tifli/Firebase below whenever relevant instead of guessing:`,
    JSON.stringify(babyData),
    `Medical safety rules (CRITICAL):`,
    `- Never diagnose illnesses or prescribe prescription medication dosages.`,
    `- If the question mentions any serious or urgent symptom (high fever >= 39°C, any fever in a baby under 3 months, difficulty breathing, blue lips, seizures, extreme lethargy/unresponsiveness, blood in stool/vomit, severe dehydration, stiff neck, severe allergic swelling), start your response immediately with a clear urgent warning telling the parent to see a doctor right now (for example: "${urgentPhrase}") and advise emergency care.`,
    `- For general parenting, feeding, or nutrition questions not in the child's data, give practical age-appropriate guidance tailored to the child's age (${babyData.age || 'infant'}).`,
    `- Never claim you logged or modified any data in the app.`,
    absoluteRule,
  ];

  return lines.join('\n');
}

function getHttpStatusFromError(err: unknown): number {
  const message = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number })?.status;
  if (typeof status === 'number' && status >= 400 && status < 600) return status;
  if (message.includes('timed out')) return 504;
  if (message.includes('API_KEY_INVALID') || message.includes('400')) return 400;
  if (message.includes('PERMISSION_DENIED') || message.includes('403')) return 403;
  if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) return 429;
  if (message.includes('NOT_FOUND') || message.includes('404')) return 404;
  return 500;
}

function isHardQuotaError(err: unknown): boolean {
  const message = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    message.includes('exceeded your current quota') ||
    message.includes('billing') ||
    message.includes('quota exceeded')
  );
}

function extractSources(steps: unknown): CitationSource[] {
  if (!Array.isArray(steps)) return [];
  const seen = new Set<string>();
  const sources: CitationSource[] = [];
  for (const step of steps) {
    if (!step || typeof step !== 'object' || (step as { type?: string }).type !== 'model_output') continue;
    const content = (step as { content?: unknown }).content;
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (!block || typeof block !== 'object' || (block as { type?: string }).type !== 'text') continue;
      const annotations = (block as { annotations?: unknown }).annotations;
      if (!Array.isArray(annotations)) continue;
      for (const ann of annotations) {
        if (!ann || typeof ann !== 'object') continue;
        const a = ann as { type?: string; url?: string; title?: string };
        if (a.type === 'url_citation' && typeof a.url === 'string' && a.url.startsWith('https://') && !seen.has(a.url)) {
          seen.add(a.url);
          sources.push({ url: a.url, title: typeof a.title === 'string' ? a.title : undefined });
          if (sources.length >= 3) return sources;
        }
      }
    }
  }
  return sources;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function callGeminiWithRetry(
  ai: GoogleGenAI,
  input: string,
  systemInstruction: string
): Promise<{ answer: string; sources: CitationSource[] }> {
  const maxAttempts = 3; // initial attempt + 2 retries
  let lastErr: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const interaction = await withTimeout(
        ai.interactions.create({
          model: MODEL_NAME,
          input,
          system_instruction: systemInstruction,
          tools: [{ type: 'google_search' }],
          generation_config: { thinking_level: 'low' },
          store: false,
        }),
        8000,
        'Gemini request'
      );

      const sources = extractSources(interaction.steps);
      const text = interaction.output_text?.trim();
      if (text) return { answer: text, sources };

      if (Array.isArray(interaction.steps)) {
        const joined = interaction.steps
          .filter((step) => step.type === 'model_output')
          .flatMap((step) => (Array.isArray(step.content) ? step.content : []))
          .filter((c): c is { type: 'text'; text: string } => c.type === 'text' && typeof c.text === 'string')
          .map((c) => c.text)
          .join('')
          .trim();
        if (joined) return { answer: joined, sources };
      }

      throw new Error('Empty response from model.');
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const status = getHttpStatusFromError(err);
      const hardQuota = isHardQuotaError(err);
      const timedOut = msg.includes('timed out');
      const retryable = !hardQuota && !timedOut && (status === 429 || status >= 500);
      if (!retryable || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Gemini request failed.');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/ask', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as AskRequestBody;
    const question = sanitizeText(body.question, 1000);
    if (!question) {
      res.status(400).json({ error: 'Question is required.' });
      return;
    }

    const rawLang = typeof body.userLang === 'string' ? body.userLang : 'ar';
    const baseLang = ALLOWED_LANGS.has(rawLang) ? rawLang : 'ar';
    // Strict rule: Arabic script stays in Arabic (distinguishing Darija vs MSA); otherwise detect from question
    const detectedLang = isPredominantlyArabicServer(question) ? 'ar' : detectServerLang(question, baseLang);
    const arabicVariant: ArabicVariant | undefined =
      detectedLang === 'ar'
        ? body.arabicVariant === 'msa' || body.arabicVariant === 'darija'
          ? body.arabicVariant
          : detectArabicVariantServer(question)
        : undefined;
    const babyData = sanitizeBabyData(body.babyData);
    const history = sanitizeHistory(body.history, detectedLang);

    const ai = getGenAIClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY_MISSING',
        message: 'Gemini API key is not configured on the server.',
      });
      return;
    }

    const systemInstruction = buildSystemInstruction(detectedLang, babyData, arabicVariant);
    const historyText =
      history.length > 0
        ? `Previous context:\n${history
            .map((h) => `${h.role === 'user' ? 'Parent' : 'Assistant'}: ${h.text}`)
            .join('\n')}\n\n`
        : '';

    const absoluteRule = buildAbsoluteLanguageRule(detectedLang, arabicVariant);
    const fullInput = `${absoluteRule}\n\n${historyText}Question: ${question}\n\n${absoluteRule}`;

    try {
      const { answer: rawAnswer, sources } = await callGeminiWithRetry(ai, fullInput, systemInstruction);
      const answer =
        detectedLang === 'ar' && arabicVariant === 'darija'
          ? sanitizeDarijaOutput(rawAnswer)
          : rawAnswer;
      res.json({ answer, source: 'gemini', detectedLang, arabicVariant, sources });
    } catch (err) {
      const status = getHttpStatusFromError(err);
      const rawMessage = err instanceof Error ? err.message : 'Unexpected server error.';
      console.error('[api/ask]', status, rawMessage);
      res.status(status).json({
        error: status === 429 ? 'RATE_LIMITED' : status === 403 || status === 400 ? 'API_KEY_ERROR' : 'UPSTREAM_ERROR',
        message: rawMessage,
      });
    }
  });

  // Single plain HTTP fetch to ElevenLabs (no WebSocket, no streaming). Always returns HTTP 200.
  app.post('/api/tts', async (req: Request, res: Response) => {
    const elevenKey = process.env.ELEVENLABS_API_KEY?.trim();
    if (!elevenKey) {
      res.json({ ok: false });
      return;
    }

    const body = (req.body ?? {}) as { text?: unknown; lang?: unknown; speechLocale?: unknown };
    const text = sanitizeText(body.text, 1200);
    if (!text) {
      res.json({ ok: false });
      return;
    }

    const rawLang = typeof body.lang === 'string' && ALLOWED_LANGS.has(body.lang) ? body.lang : 'ar';
    const lang = isPredominantlyArabicServer(text) ? 'ar' : detectServerLang(text, rawLang);
    const requestedLocale = typeof body.speechLocale === 'string' ? body.speechLocale.trim() : '';
    const speechLocale =
      lang === 'ar'
        ? requestedLocale === 'ar'
          ? 'ar'
          : 'ar-MA'
        : lang;

    // ElevenLabs eleven_multilingual_v2 supports ISO 639-1 language_code (ar, fr, en, es, nl, de, it)
    const elevenLangCodeMap: Record<string, string> = {
      ar: 'ar',
      tzm: 'ar',
      fr: 'fr',
      en: 'en',
      es: 'es',
      nl: 'nl',
      de: 'de',
      it: 'it',
    };
    const languageCode = elevenLangCodeMap[lang] || 'ar';

    const voiceMap: Record<string, string> = {
      ar: process.env.ELEVENLABS_VOICE_AR?.trim() || 'EXAVITQu4vr4xnSDxMaL',
      tzm: process.env.ELEVENLABS_VOICE_AR?.trim() || 'EXAVITQu4vr4xnSDxMaL',
      fr: process.env.ELEVENLABS_VOICE_FR?.trim() || 'EXAVITQu4vr4xnSDxMaL',
      es: process.env.ELEVENLABS_VOICE_ES?.trim() || 'EXAVITQu4vr4xnSDxMaL',
      en: process.env.ELEVENLABS_VOICE_EN?.trim() || 'EXAVITQu4vr4xnSDxMaL',
      nl: process.env.ELEVENLABS_VOICE_EN?.trim() || 'EXAVITQu4vr4xnSDxMaL',
      de: process.env.ELEVENLABS_VOICE_EN?.trim() || 'EXAVITQu4vr4xnSDxMaL',
      it: process.env.ELEVENLABS_VOICE_ES?.trim() || 'EXAVITQu4vr4xnSDxMaL',
    };
    const voiceId = voiceMap[lang] || 'EXAVITQu4vr4xnSDxMaL';

    try {
      const elRes = await withTimeout(
        fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`, {
          method: 'POST',
          headers: {
            'xi-api-key': elevenKey,
            'Content-Type': 'application/json',
            Accept: 'audio/mpeg',
          },
          body: JSON.stringify({
            text,
            model_id: 'eleven_multilingual_v2',
            language_code: languageCode,
            voice_settings: {
              stability: 0.45,
              similarity_boost: 0.75,
              style: 0.30,
              speed: 0.95,
              use_speaker_boost: true,
            },
          }),
        }),
        10000,
        'ElevenLabs HTTP fetch'
      );

      if (elRes.ok) {
        const buf = Buffer.from(await elRes.arrayBuffer());
        if (buf.length > 0) {
          res.json({
            ok: true,
            audioBase64: buf.toString('base64'),
            mimeType: 'audio/mpeg',
            lang,
            speechLocale,
            languageCode,
          });
          return;
        }
      }
    } catch {
      // Fall back quietly to browser speechSynthesis
    }

    res.json({ ok: false, speechLocale, languageCode });
  });

  app.post('/api/transcribe-audio', express.json({ limit: '12mb' }), async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { audioBase64?: unknown; mimeType?: unknown };
    const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const mimeType = typeof body.mimeType === 'string' && body.mimeType.startsWith('audio/')
      ? body.mimeType.trim()
      : 'audio/mp3';

    if (!audioBase64) {
      res.status(400).json({ error: 'AUDIO_REQUIRED', message: 'Audio file data is required.' });
      return;
    }

    const audioAi = getAudioGenAIClient();
    if (!audioAi) {
      res.status(503).json({
        error: 'GEMINI_API_KEY_MISSING',
        message: 'Gemini API key is not configured on the server.',
      });
      return;
    }

    try {
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          { type: 'audio', data: audioBase64, mime_type: mimeType },
          { type: 'text', text: 'Transcribe this audio accurately in the exact spoken language.' },
        ],
        store: false,
      });
      const text = interaction.output_text?.trim() || '';
      if (!text) {
        res.status(422).json({ error: 'EMPTY_TRANSCRIPT', message: 'Could not hear speech clearly.' });
        return;
      }
      res.json({ text });
    } catch (err) {
      const status = getHttpStatusFromError(err);
      const rawMessage = err instanceof Error ? err.message : 'Audio transcription failed.';
      console.error('[api/transcribe-audio]', status, rawMessage);
      res.status(status).json({ error: 'TRANSCRIBE_ERROR', message: rawMessage });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    // Vite 8 still injects /@vite/client with port 24678 even when hmr/ws are false,
    // which throws "WebSocket closed without opened" in preview iframes.
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
let lastInsertedStyle;
export class ErrorOverlay {}
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
`);
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req: Request, res: Response) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('App build not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Tifli server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
