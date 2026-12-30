import {
  calculateAgeLocalized,
  fmt,
  formatDateLocalized,
  formatDaysRemainingLocalized,
  formatDurationLocalized,
  getTranslations,
  isValidLanguage,
  translateVaccine,
  type Translations,
} from '../i18n';
import type { AppLanguage, TifliDB } from '../types/tifli';
import {
  daysUntilDate,
  formatTimeHM,
  getVaccineExpectedDate,
  isSameDay,
  todayISO,
} from './dateUtils';
import {
  detectArabicVariant,
  detectLanguageFromText,
  isPredominantlyArabic,
  numberToDarijaWord,
  type ArabicVariant,
} from './speechHelper';

export interface BabyAssistantSnapshot {
  name: string;
  age: string;
  gender: string;
  weight: string;
  height: string;
  headCm: string;
  feedsToday: string;
  sleepToday: string;
  diapersToday: string;
  nextVaccine: string;
  medicine: string;
  latestFever: string;
  allergies: string;
  mealsToday: string;
  upcomingAppointment: string;
}

export interface AssistantSource {
  url: string;
  title?: string;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  source?: 'data' | 'gemini';
  sources?: AssistantSource[];
  lang?: AppLanguage;
  arabicVariant?: ArabicVariant;
  isError?: boolean;
  timestamp: string;
}

export interface AskAssistantResult {
  answer: string;
  source: 'data' | 'gemini';
  detectedLang: AppLanguage;
  arabicVariant?: ArabicVariant;
  sources?: AssistantSource[];
}

export function buildBabyAssistantData(
  db: TifliDB,
  lang: AppLanguage,
  t: Translations
): BabyAssistantSnapshot {
  const today = todayISO();
  const age = calculateAgeLocalized(db.baby.birthDate, lang).label;

  // Latest growth record
  const sortedGrowth = [...db.growth].sort((a, b) => b.date.localeCompare(a.date));
  const latestGrowth = sortedGrowth[0];
  const weight = latestGrowth ? `${latestGrowth.weightKg} ${t.common.kg}` : t.common.unspecified;
  const height = latestGrowth?.heightCm ? `${latestGrowth.heightCm} ${t.common.cm}` : t.common.unspecified;
  const headCm = latestGrowth?.headCm ? `${latestGrowth.headCm} ${t.common.cm}` : t.common.unspecified;

  // Feeds today
  const todayFeeds = db.feeds
    .filter((f) => isSameDay(f.time, today))
    .sort((a, b) => b.time.localeCompare(a.time));
  const lastFeed = todayFeeds[0];
  let feedsToday = `${todayFeeds.length}/8`;
  if (lastFeed) {
    const amountPart = lastFeed.amountMl
      ? `${lastFeed.amountMl}${t.common.ml}`
      : lastFeed.durationMin
        ? `${lastFeed.durationMin}${t.common.minShort}`
        : '';
    if (lang === 'ar') {
      feedsToday = amountPart ? `${todayFeeds.length}/8، آخر وحدة ${amountPart}` : `${todayFeeds.length}/8`;
    } else {
      const timePart = formatTimeHM(lastFeed.time);
      const detail = [amountPart, timePart].filter(Boolean).join(' · ');
      if (detail) {
        feedsToday = `${todayFeeds.length}/8 — ${detail}`;
      }
    }
  }

  // Sleep today
  const todaySleeps = db.sleeps.filter((s) => isSameDay(s.startAt, today) || (s.endAt && isSameDay(s.endAt, today)));
  const totalSleepMin = todaySleeps.reduce((sum, s) => {
    const start = new Date(s.startAt).getTime();
    const end = s.endAt ? new Date(s.endAt).getTime() : Date.now();
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return sum;
    return sum + Math.round((end - start) / 60000);
  }, 0);
  const sleepToday = formatDurationLocalized(totalSleepMin, lang);

  // Diapers today
  const todayDiapers = db.diapers.filter((d) => isSameDay(d.time, today));
  const wetCount = todayDiapers.filter((d) => d.type === 'wet' || d.type === 'both').length;
  const poopCount = todayDiapers.filter((d) => d.type === 'poop' || d.type === 'both').length;
  const diapersToday = `${todayDiapers.length}/${db.diaperStock.dailyTarget} (${t.diapers.wetBtn}: ${wetCount}, ${t.diapers.poopBtn}: ${poopCount})`;

  // Next pending vaccine
  const nextVac = db.vaccines
    .filter((v) => !v.done)
    .map((v) => {
      const expectedDate = getVaccineExpectedDate(db.baby.birthDate, v);
      const diff = daysUntilDate(expectedDate);
      return { v, diff, expectedDate };
    })
    .sort((a, b) => a.diff - b.diff)[0];
  let nextVaccine = t.common.none;
  if (nextVac) {
    const tv = translateVaccine(nextVac.v, t);
    if (lang === 'ar') {
      const dObj = new Date(`${nextVac.expectedDate}T12:00:00`);
      const dateShortAr = !Number.isNaN(dObj.getTime())
        ? `${dObj.getDate()} ${t.common.months[dObj.getMonth()]}`
        : nextVac.expectedDate;
      nextVaccine = `${tv.stageLabel} نهار ${dateShortAr}، فالمركز الصحي (${formatDaysRemainingLocalized(nextVac.diff, lang)})`;
    } else {
      nextVaccine = `${tv.stageLabel} - ${tv.name} - ${formatDaysRemainingLocalized(nextVac.diff, lang)}`;
    }
  }

  // Active medicines
  const activeMeds = db.medicines.filter((m) => m.active);
  const medicine =
    activeMeds.length > 0
      ? activeMeds
          .map((m) => {
            const givenToday = m.lastGivenAt ? isSameDay(m.lastGivenAt, today) : false;
            return `${m.name} - ${givenToday ? t.assistant.medGiven : t.assistant.medPending}`;
          })
          .join(' | ')
      : t.common.none;

  // Latest fever
  const latestFeverRec = [...db.fevers].sort((a, b) => b.dateTime.localeCompare(a.dateTime))[0];
  const latestFever = latestFeverRec
    ? `${latestFeverRec.tempC}°C (${formatDateLocalized(latestFeverRec.dateTime, lang)} ${formatTimeHM(latestFeverRec.dateTime)})`
    : t.common.none;

  // Allergies
  const allergies = db.baby.allergies?.trim() || t.print.noAllergies;

  // Meals today
  const todayMeals = db.meals.filter((m) => m.date === today);
  const mealsToday =
    todayMeals.length > 0
      ? todayMeals.map((m) => m.food).join(', ')
      : t.common.none;

  // Upcoming appointment
  const nextAppt = [...db.appointments]
    .filter((a) => daysUntilDate(a.date) >= 0)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  const upcomingAppointment = nextAppt
    ? `${formatDateLocalized(nextAppt.date, lang)} ${nextAppt.time} (${nextAppt.reason})`
    : t.common.none;

  return {
    name: db.baby.name,
    age,
    gender: db.baby.gender === 'girl' ? t.common.girl : t.common.boy,
    weight,
    height,
    headCm,
    feedsToday,
    sleepToday,
    diapersToday,
    nextVaccine,
    medicine,
    latestFever,
    allergies,
    mealsToday,
    upcomingAppointment,
  };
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

export function sanitizeDarijaOutput(text: string): string {
  let out = text;
  for (const [pattern, replacement] of DARIJA_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out
    .replace(/\s*\.\s*\./g, '.')
    .replace(/\s+([،.,!؟])/g, '$1')
    .replace(/([،.])\s*([،.])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function maybeSanitize(text: string, lang: AppLanguage): string {
  return lang === 'ar' ? sanitizeDarijaOutput(text) : text;
}

// If the question mentions any symptom, advice, or "why" question, send directly to Gemini
// so medical safety warnings and nuanced guidance are always given properly.
const MEDICAL_OR_OPEN_KEYWORDS = [
  'سخون', 'حرار', 'مريض', 'طبيب', 'علاش', 'كيفاش', 'واش عادي', 'واش مزيان', 'تنفس', 'كيتنفس',
  'كيتقيأ', 'تقيا', 'رد', 'إسهال', 'كيبكي', 'بكاء', 'دم', 'حساس', 'طفح', 'حمراء', 'وجع', 'كيعض',
  'اسعاف', 'مستعجل', 'خطير', 'نصيحة', 'شنو ندير', 'دوا ديال ', 'جرعة', 'ممنوع',
  'fièvre', 'fievre', 'température', 'malade', 'médecin', 'medecin', 'urgence', 'urgent',
  'respire', 'respiration', 'vomit', 'diarrhée', 'diarrhee', 'sang', 'allerg', 'normal',
  'pourquoi', 'comment', 'conseil', 'dose', 'pleure', 'toux', 'rhume', 'éruption',
  'fever', 'temperature', 'sick', 'ill', 'doctor', 'hospital', 'emergency', 'urgent',
  'breath', 'vomit', 'diarrhea', 'blood', 'rash', 'allerg', 'normal', 'why', 'how',
  'advice', 'should i', 'dose', 'cry', 'cough', 'cold', 'pain',
  'fiebre', 'enfermo', 'médico', 'medico', 'urgencia', 'respir', 'vómit', 'diarrea',
  'sangre', 'alerg', 'por qué', 'porque', 'consejo', 'llora', 'tos',
  'koorts', 'ziek', 'dokter', 'arts', 'spoed', 'adem', 'overgev', 'diarree', 'bloed', 'waarom',
  'fieber', 'krank', 'arzt', 'notfall', 'atm', 'erbrech', 'durchfall', 'blut', 'warum',
  'febbre', 'malato', 'medico', 'emergenza', 'respir', 'vomit', 'diarrea', 'sangue', 'perché',
  'ⴰⵟⴱⵉⴱ', 'ⵜⴰⵡⵍⴰ',
];

const URGENT_SYMPTOM_KEYWORDS = [
  'سخون', 'حرار', 'تنفس', 'كيتنفس', 'دم', 'اسعاف', 'مستعجل', 'خطير', 'تشنج', 'كيتقيأ', 'تقيا', 'إسهال',
  'fièvre', 'fievre', 'urgence', 'urgent', 'respire', 'respiration', 'sang', 'convulsion', 'vomit', 'diarrhée',
  'fever', 'emergency', 'urgent', 'breath', 'blood', 'seizure', 'vomit', 'diarrhea',
  'fiebre', 'urgencia', 'respir', 'sangre',
  'koorts', 'spoed', 'adem', 'bloed',
  'fieber', 'notfall', 'atm', 'blut',
  'febbre', 'emergenza', 'respir', 'sangue',
  'ⵜⴰⵡⵍⴰ', 'ⴰⵟⴱⵉⴱ',
];

const GREETING_PATTERNS = [
  'السلام عليكم', 'سلام عليكم', 'سلام', 'صباح الخير', 'مساء الخير', 'أهلا', 'مرحبا', 'لاباس', 'كيداير',
  'salam', 'bonjour', 'bonsoir', 'salut', 'coucou',
  'hello', 'hey', 'good morning', 'good evening',
  'hola', 'buenos días', 'buenas tardes',
  'hallo', 'goedemorgen', 'goedenavond',
  'guten morgen', 'guten abend',
  'ciao', 'buongiorno', 'buonasera',
  'azul', 'ⴰⵣⵓⵍ',
];

const URGENT_FALLBACK_LINES: Record<AppLanguage, string> = {
  ar: 'سير للطبيب دابا 🚨 إلا كانت الحرارة فوق 38.5 أو صعوبة في التنفس أو بكاء غير عادي، خاص يشوفو الطبيب فالحال.',
  fr: 'Allez voir un médecin maintenant 🚨 Si la fièvre dépasse 38,5°C, s’il respire mal ou semble abattu, consultez en urgence.',
  en: 'See a doctor right now 🚨 If fever is above 38.5°C, breathing is difficult, or your baby seems unwell, seek urgent medical care.',
  es: 'Ve al médico ahora mismo 🚨 Si la fiebre supera 38,5°C, respira mal o parece muy decaído, busca atención urgente.',
  tzm: 'Ddu ɣer uṭbib imira 🚨 Ma tella tawla iɛeddan 38.5° neɣ ugur n uneffes, ẓer aṭbib s tɣawla.',
  nl: 'Ga nu meteen naar een dokter 🚨 Bij koorts boven 38,5°C, moeizame ademhaling of sufheid moet je direct medische hulp zoeken.',
  de: 'Geh sofort zum Arzt 🚨 Bei Fieber über 38,5°C, Atemproblemen oder starker Schlappheit sofort ärztliche Hilfe holen.',
  it: 'Vai subito dal medico 🚨 Se la febbre supera 38,5°C, respira male o appare molto abbattuto, cerca assistenza urgente.',
};

const GREETING_REPLIES: Record<AppLanguage, (name: string, feeds: string) => string> = {
  ar: (name, feeds) => `وعليكم السلام، ${name} رضع اليوم ${feeds} ✅`,
  fr: (name, feeds) => `Bonjour ! Aujourd’hui ${name} a bu ${feeds} ✅`,
  en: (name, feeds) => `Hello! Today ${name} had ${feeds} feeds ✅`,
  es: (name, feeds) => `¡Hola! Hoy ${name} ha tomado ${feeds} ✅`,
  tzm: (name, feeds) => `Azul! Ass-a ${name} iswa ${feeds} ✅`,
  nl: (name, feeds) => `Hallo! Vandaag heeft ${name} ${feeds} gehad ✅`,
  de: (name, feeds) => `Hallo! Heute hat ${name} ${feeds} getrunken ✅`,
  it: (name, feeds) => `Ciao! Oggi ${name} ha fatto ${feeds} ✅`,
};

const MEAL_FALLBACK_REPLIES: Record<AppLanguage, (name: string, age: string, mealsToday: string) => string> = {
  ar: (name, age, mealsToday) =>
    `لعمر ${age}، تقدر تعطي لـ ${name} بوري ديال خيزو، قرع، كوسا، بطاطا حلوة، تفاح أو بنان مهروس، ومع شوية لحم دجاج أو عدس مطحون مزيان بلا ملح ولا سكر. وجبات اليوم المسجلة: ${mealsToday}.`,
  fr: (name, age, mealsToday) =>
    `Pour l’âge de ${age}, ${name} peut manger des purées de carotte, courgette, potiron, patate douce, pomme ou banane écrasée, avec un peu de poulet ou lentilles bien mixés sans sel ni sucre. Repas du jour : ${mealsToday}.`,
  en: (name, age, mealsToday) =>
    `At ${age}, ${name} can enjoy smooth purees of carrot, zucchini, pumpkin, sweet potato, apple or mashed banana, plus finely pureed chicken or lentils with no salt or sugar. Meals logged today: ${mealsToday}.`,
  es: (name, age, mealsToday) =>
    `Con ${age}, ${name} puede comer purés de zanahoria, calabacín, calabaza, boniato, manzana o plátano chafado, y un poco de pollo o lentejas bien triturados sin sal ni azúcar. Comidas de hoy: ${mealsToday}.`,
  tzm: (name, age, mealsToday) =>
    `I lɛemr n ${age}, ${name} izmer ad yečč aburi n xizu, taɣsayt, tabaṭaṭa, tadeffaḥt neɣ abanan, war tisent war sukkar. Imekli n ass-a: ${mealsToday}.`,
  nl: (name, age, mealsToday) =>
    `Op ${age} kan ${name} gladde hapjes krijgen van wortel, courgette, pompoen, zoete aardappel, appel of geprakte banaan, en fijngepureerde kip of linzen zonder zout of suiker. Maaltijden vandaag: ${mealsToday}.`,
  de: (name, age, mealsToday) =>
    `Mit ${age} kann ${name} Pürees aus Karotte, Zucchini, Kürbis, Süßkartoffel, Apfel oder Banane sowie fein püriertes Huhn oder Linsen ohne Salz und Zucker essen. Heutige Mahlzeiten: ${mealsToday}.`,
  it: (name, age, mealsToday) =>
    `A ${age}, ${name} può mangiare puree di carota, zucchina, zucca, patata dolce, mela o banana schiacciata, con pollo o lenticchie ben frullati senza sale né zucchero. Pasti di oggi: ${mealsToday}.`,
};

const GENERAL_FALLBACK_REPLIES: Record<
  AppLanguage,
  (d: BabyAssistantSnapshot, medSummary: string) => string
> = {
  ar: (d, medSummary) =>
    `حسب الداتا ديال ${d.name} (${d.age}): الوزن ${d.weight}، رضع اليوم ${d.feedsToday}، النعاس ${d.sleepToday}. ${medSummary}، والتلقيح الجاي: ${d.nextVaccine}.`,
  fr: (d, medSummary) =>
    `Selon les données de ${d.name} (${d.age}) : poids ${d.weight}, repas/biberons ${d.feedsToday}, sommeil ${d.sleepToday}. ${medSummary}. Prochain vaccin : ${d.nextVaccine}.`,
  en: (d, medSummary) =>
    `From ${d.name}'s data (${d.age}): weight ${d.weight}, feeds today ${d.feedsToday}, sleep ${d.sleepToday}. ${medSummary}. Next vaccine: ${d.nextVaccine}.`,
  es: (d, medSummary) =>
    `Según los datos de ${d.name} (${d.age}): peso ${d.weight}, tomas hoy ${d.feedsToday}, sueño ${d.sleepToday}. ${medSummary}. Próxima vacuna: ${d.nextVaccine}.`,
  tzm: (d, medSummary) =>
    `S tnefkin n ${d.name} (${d.age}): taẓayt ${d.weight}, tisit ass-a ${d.feedsToday}, iḍes ${d.sleepToday}. ${medSummary}. Tagzzayt d-iteddun: ${d.nextVaccine}.`,
  nl: (d, medSummary) =>
    `Volgens de gegevens van ${d.name} (${d.age}): gewicht ${d.weight}, voeding vandaag ${d.feedsToday}, slaap ${d.sleepToday}. ${medSummary}. Volgende vaccinatie: ${d.nextVaccine}.`,
  de: (d, medSummary) =>
    `Laut ${d.name}s Daten (${d.age}): Gewicht ${d.weight}, Fütterungen heute ${d.feedsToday}, Schlaf ${d.sleepToday}. ${medSummary}. Nächste Impfung: ${d.nextVaccine}.`,
  it: (d, medSummary) =>
    `Dai dati di ${d.name} (${d.age}): peso ${d.weight}, poppate oggi ${d.feedsToday}, sonno ${d.sleepToday}. ${medSummary}. Prossimo vaccino: ${d.nextVaccine}.`,
};

const WHOLE_WORD_AR_KEYWORDS = new Set(['دم', 'رد']);

function matchesKeyword(text: string, kw: string): boolean {
  if (WHOLE_WORD_AR_KEYWORDS.has(kw)) {
    const tokens = text.split(/[\s،,.;:!?؟()[\]{}"'«»\-/]+/).filter(Boolean);
    if (kw === 'دم') {
      return tokens.some((tok) => /^(?:و|ب|ف|ل)?(?:ال)?دم(?:و|ها|هم)?$/.test(tok));
    }
    if (kw === 'رد') {
      return tokens.some((tok) => /^(?:و|ف)?(?:كي|ك|ي|ت|ن)?رد(?:و|ات)?$/.test(tok));
    }
  }
  return text.includes(kw);
}

function includesAny(text: string, keywords: string[]): boolean {
  return keywords.some((kw) => matchesKeyword(text, kw));
}

function buildRealMedicineAnswer(
  db: TifliDB,
  babyName: string,
  lang: AppLanguage,
  t: Translations,
  arabicVariant: ArabicVariant = 'darija'
): string {
  const today = todayISO();
  const activeMeds = db.medicines.filter((m) => m.active);
  if (activeMeds.length === 0) {
    if (lang === 'ar') {
      return arabicVariant === 'msa'
        ? `لا يوجد أي دواء مسجل حالياً لـ ${babyName}.`
        : `ما كاين حتى دوا مسجل دابا لـ ${babyName}.`;
    }
    return fmt(t.assistant.localMedicineReply, { value: t.common.none });
  }

  const lines = activeMeds.map((m) => {
    const givenToday = m.lastGivenAt ? isSameDay(m.lastGivenAt, today) : false;
    if (lang === 'ar') {
      if (arabicVariant === 'msa') {
        return givenToday
          ? `نعم، لقد أخذ ${m.name} اليوم`
          : `لا، لم يأخذ ${m.name} اليوم بعد`;
      }
      return givenToday
        ? `آه، ${m.name} تعطى اليوم`
        : `لا، ${m.name} باقي ما تعطاش اليوم`;
    }
    return `${m.name} - ${givenToday ? t.assistant.medGiven : t.assistant.medPending}`;
  });

  if (lang === 'ar') {
    return lines.join('، ');
  }
  return fmt(t.assistant.localMedicineReply, { value: lines.join(' | ') });
}

function buildFullVaccineSentence(
  db: TifliDB,
  babyName: string,
  lang: AppLanguage,
  t: Translations,
  arabicVariant: ArabicVariant = 'darija'
): string {
  const nextVac = db.vaccines
    .filter((v) => !v.done)
    .map((v) => {
      const expectedDate = getVaccineExpectedDate(db.baby.birthDate, v);
      const diff = daysUntilDate(expectedDate);
      return { v, diff, expectedDate };
    })
    .sort((a, b) => a.diff - b.diff)[0];

  if (!nextVac) {
    if (lang === 'ar') {
      return arabicVariant === 'msa'
        ? `ما شاء الله، لقد أكمل ${babyName} جميع اللقاحات المسجلة.`
        : `ما شاء الله، ${babyName} كمل جميع التلقيحات المسجلة ديالو.`;
    }
    if (lang === 'fr') return `${babyName} a déjà terminé tous les vaccins enregistrés.`;
    if (lang === 'en') return `${babyName} has already completed all logged vaccines.`;
    if (lang === 'es') return `${babyName} ya completó todas las vacunas registradas.`;
    return fmt(t.assistant.localVaccineReply, { value: t.common.none });
  }

  const tv = translateVaccine(nextVac.v, t);
  const diff = nextVac.diff;

  if (lang === 'ar') {
    const dObj = new Date(`${nextVac.expectedDate}T12:00:00`);
    const dateShortAr = !Number.isNaN(dObj.getTime())
      ? `${dObj.getDate()} ${t.common.months[dObj.getMonth()]}`
      : nextVac.expectedDate;

    if (arabicVariant === 'msa') {
      const msaVacName =
        nextVac.v.id === 'vac-9m'
          ? 'لقاح تسعة أشهر ضد الحصبة'
          : tv.name.replace(/\([^)]*\)/g, '').replace(/شهور/g, 'أشهر').replace(/سنين/g, 'سنوات').trim();
      if (diff > 0) {
        return `موعد اللقاح القادم لـ ${babyName} هو يوم ${dateShortAr} في المركز الصحي، بعد ${numberToDarijaWord(diff, 'msa')} يوم، وهو ${msaVacName}. لا تقلقي، قد تظهر حرارة خفيفة وتزول بسرعة.`;
      }
      if (diff === 0) {
        return `موعد اللقاح القادم لـ ${babyName} هو اليوم ${dateShortAr} في المركز الصحي، وهو ${msaVacName}. لا تقلقي، قد تظهر حرارة خفيفة وتزول بسرعة.`;
      }
      return `كان موعد اللقاح القادم لـ ${babyName} يوم ${dateShortAr} في المركز الصحي، وقد تأخر بـ ${numberToDarijaWord(Math.abs(diff), 'msa')} يوم، وهو ${msaVacName}. يُنصح بالتواصل مع المركز الصحي لإعادة تحديد الموعد.`;
    }

    const cleanName =
      nextVac.v.id === 'vac-9m'
        ? 'تلقيح تسع شهور ضد الحصبة'
        : tv.name.replace(/\([^)]*\)/g, '').trim();

    if (diff > 0) {
      return `التلقيح الجاي ديال ${babyName} نهار ${dateShortAr}، فالمركز الصحي. باقي ليه ${numberToDarijaWord(diff)} يوم، وهو ${cleanName}. ما تخافيش، غير شوية ديال السخونية وغادي يدوز.`;
    }
    if (diff === 0) {
      return `التلقيح الجاي ديال ${babyName} هو اليوم نهار ${dateShortAr}، فالمركز الصحي، وهو ${cleanName}. ما تخافيش، غير شوية ديال السخونية وغادي يدوز.`;
    }
    return `التلقيح الجاي ديال ${babyName} كان نهار ${dateShortAr}، فالمركز الصحي، وفات الوقت ديالو بـ ${numberToDarijaWord(Math.abs(diff))} يوم، وهو ${cleanName}. تواصلي مع المركز الصحي باش تعاودي تقادّي الموعد.`;
  }

  const daysLabel = formatDaysRemainingLocalized(diff, lang);
  if (lang === 'fr') {
    return `Le prochain vaccin de ${babyName} est celui de ${tv.stageLabel}, ${daysLabel}. Il protège contre ${tv.details}.`;
  }
  if (lang === 'en') {
    return `${babyName}'s next vaccine is the ${tv.stageLabel} vaccine, ${daysLabel}. It helps protect against ${tv.details}.`;
  }
  if (lang === 'es') {
    return `La próxima vacuna de ${babyName} es la de ${tv.stageLabel}, ${daysLabel}. Ayuda a proteger contra ${tv.details}.`;
  }

  return fmt(t.assistant.localVaccineReply, { value: `${tv.stageLabel} - ${tv.name} - ${daysLabel}` });
}

export function tryLocalBabyAnswer(
  question: string,
  babyData: BabyAssistantSnapshot,
  t: Translations,
  db?: TifliDB,
  lang: AppLanguage = 'ar',
  arabicVariant: ArabicVariant = 'darija'
): string | null {
  const q = question.toLowerCase().trim();
  if (!q) return null;

  // Never short-circuit medical symptoms or open-ended advice questions
  if (includesAny(q, MEDICAL_OR_OPEN_KEYWORDS)) {
    return null;
  }

  // Pure greeting -> quick warm greeting + live feed summary (no Gemini round-trip needed)
  if (
    includesAny(q, GREETING_PATTERNS) &&
    q.split(/\s+/).length <= 5 &&
    !includesAny(q, ['دوا', 'وزن', 'تلقيح', 'لقاح', 'نعاس', 'حفاظة', 'ماكلة', 'ياكل', 'manger', 'eat', 'vaccin', 'poids'])
  ) {
    if (lang === 'ar' && arabicVariant === 'msa') {
      return `وعليكم السلام، لقد رضع ${babyData.name} اليوم ${babyData.feedsToday.replace(/آخر وحدة/g, 'آخر رضعة')}.`;
    }
    const greeter = GREETING_REPLIES[lang] || GREETING_REPLIES.ar;
    return greeter(babyData.name, babyData.feedsToday);
  }

  // Feeding
  if (
    includesAny(q, [
      'رضع', 'رضعة', 'الرضاعة', 'حليب', 'بيبرون',
      'biberon', 'tétée', 'tetee', 'allait', 'lait',
      'feeding', 'feed', 'bottle', 'milk',
      'toma', 'biberón', 'leche',
      'voeding', 'fles',
      'fütter', 'fläsch', 'milch',
      'poppata', 'latte',
      'ⴰⵖⵓ', 'ⵜⵉⵙⵉ',
    ])
  ) {
    if (lang === 'ar' && arabicVariant === 'msa') {
      return `عدد رضعات ${babyData.name} اليوم هو ${babyData.feedsToday.replace(/آخر وحدة/g, 'آخر رضعة')}.`;
    }
    return fmt(t.assistant.localFeedReply, { name: babyData.name, value: babyData.feedsToday });
  }

  // Weight / height
  if (
    includesAny(q, [
      'وزن', 'كيلو', 'كلغ', 'طول', 'شحال فيه',
      'poids', 'taille', 'kilo',
      'weight', 'height', 'weigh',
      'peso', 'altura',
      'gewicht', 'lengte',
      'größe', 'groesse',
      'altezza',
      'ⵜⴰⵥⴰⵢⵜ',
    ])
  ) {
    if (lang === 'ar' && arabicVariant === 'msa') {
      return `وزن ${babyData.name} الحالي هو ${babyData.weight}، وطوله ${babyData.height}، وعمره ${babyData.age}.`;
    }
    return fmt(t.assistant.localGrowthReply, {
      name: babyData.name,
      weight: babyData.weight,
      height: babyData.height,
      age: babyData.age,
    });
  }

  // Vaccine
  if (
    includesAny(q, [
      'تلقيح', 'تلاقيح', 'جلبة', 'لقاح', 'تطعيم', 'مطعوم',
      'vaccin', 'vaccine', 'vacuna', 'vaccinatie', 'impf', 'vaccino',
      'ⵜⴰⴳⵣⵣⴰⵢⵜ',
    ])
  ) {
    if (db) {
      return buildFullVaccineSentence(db, babyData.name, lang, t, arabicVariant);
    }
    return fmt(t.assistant.localVaccineReply, { value: babyData.nextVaccine });
  }

  // Sleep
  if (
    includesAny(q, [
      'نعاس', 'نعس', 'فاق', 'راقد', 'نوم', 'نام',
      'sommeil', 'dormi', 'dort',
      'sleep', 'slept', 'nap',
      'sueño', 'sueno', 'duerme',
      'slaap', 'slapen',
      'schlaf',
      'sonno', 'dormit',
      'ⵉⴹⵙ',
    ])
  ) {
    if (lang === 'ar' && arabicVariant === 'msa') {
      return `مجموع نوم ${babyData.name} اليوم هو ${babyData.sleepToday}.`;
    }
    return fmt(t.assistant.localSleepReply, { name: babyData.name, value: babyData.sleepToday });
  }

  // Diapers
  if (
    includesAny(q, [
      'حفاظة', 'حفاظات', 'حفاضة', 'حفاضات', 'ليكوش', 'لي كوش', 'كوش', 'براز', 'بلل',
      'couche', 'pipi', 'caca',
      'diaper', 'nappy', 'poop', 'wet',
      'pañal', 'panal',
      'luier',
      'windel',
      'pannolino',
    ])
  ) {
    if (lang === 'ar' && arabicVariant === 'msa') {
      return `حفاضات ${babyData.name} اليوم هي ${babyData.diapersToday}.`;
    }
    return fmt(t.assistant.localDiaperReply, { name: babyData.name, value: babyData.diapersToday });
  }

  // Medicine — always checks REAL db.medicines state directly!
  if (
    includesAny(q, [
      'دوا', 'دواء', 'فيتامين', 'ميديكامون',
      'médicament', 'medicament', 'vitamine',
      'medicine', 'medication', 'vitamin',
      'medicina', 'vitamina',
      'medicijn',
      'medikament',
      'medicinale',
      'ⴰⵙⴰⴼⴰⵔ',
    ])
  ) {
    if (db) {
      return buildRealMedicineAnswer(db, babyData.name, lang, t, arabicVariant);
    }
    return fmt(t.assistant.localMedicineReply, { value: babyData.medicine });
  }

  return null;
}

function buildLocalFallbackAnswer(
  question: string,
  babyData: BabyAssistantSnapshot,
  db: TifliDB,
  lang: AppLanguage,
  t: Translations,
  arabicVariant: ArabicVariant = 'darija'
): string {
  const q = question.toLowerCase().trim();

  // 1. Urgent medical symptoms -> always warn clearly first!
  if (includesAny(q, URGENT_SYMPTOM_KEYWORDS)) {
    const base =
      lang === 'ar' && arabicVariant === 'msa'
        ? 'يرجى مراجعة الطبيب فوراً. إذا كانت درجة الحرارة أعلى من 38.5 أو كانت هناك صعوبة في التنفس أو بكاء غير طبيعي، يجب فحص الطفل فوراً.'
        : URGENT_FALLBACK_LINES[lang] || URGENT_FALLBACK_LINES.ar;
    if (lang === 'ar' && babyData.latestFever && babyData.latestFever !== t.common.none) {
      return `${base} آخر قياس حرارة مسجل: ${babyData.latestFever}.`;
    }
    return base;
  }

  // 2. Solid foods / nutrition
  if (
    includesAny(q, [
      'ياكل', 'ماكلة', 'أكل', 'اكل', 'وجبة', 'وجبات', 'بوري', 'فطور', 'غدا', 'عشا',
      'manger', 'repas', 'purée', 'puree', 'solide',
      'eat', 'food', 'meal', 'solid',
      'comer', 'comida', 'puré',
      'eten', 'maaltijd', 'hapje',
      'essen', 'mahlzeit', 'brei',
      'mangiare', 'pappa', 'pasti',
    ])
  ) {
    if (lang === 'ar' && arabicVariant === 'msa') {
      return `لعمر ${babyData.age}، يمكن لـ ${babyData.name} تناول مهروس الجزر أو الكوسة أو القرع أو البطاطا الحلوة أو التفاح أو الموز المهروس، مع قليل من الدجاج أو العدس المطحون جيداً بدون ملح أو سكر. وجبات اليوم المسجلة: ${babyData.mealsToday}.`;
    }
    const mealReply = MEAL_FALLBACK_REPLIES[lang] || MEAL_FALLBACK_REPLIES.ar;
    return mealReply(babyData.name, babyData.age, babyData.mealsToday);
  }

  // 3. Direct medicine / vaccine / appointment / allergy fallback
  if (includesAny(q, ['دوا', 'دواء', 'فيتامين', 'médicament', 'medicine', 'vitamin'])) {
    return buildRealMedicineAnswer(db, babyData.name, lang, t, arabicVariant);
  }
  if (includesAny(q, ['تلقيح', 'لقاح', 'تطعيم', 'vaccin', 'vaccine', 'vacuna'])) {
    return buildFullVaccineSentence(db, babyData.name, lang, t, arabicVariant);
  }
  if (includesAny(q, ['موعد', 'طبيب', 'rendez-vous', 'appointment', 'cita'])) {
    if (lang === 'ar') {
      return arabicVariant === 'msa'
        ? `أقرب موعد طبي مسجل لـ ${babyData.name} هو ${babyData.upcomingAppointment}.`
        : `أقرب موعد مسجل لـ ${babyData.name}: ${babyData.upcomingAppointment}.`;
    }
    return `${babyData.name}: ${babyData.upcomingAppointment}`;
  }
  if (includesAny(q, ['حساسية', 'allerg'])) {
    if (lang === 'ar') return `الحساسية المسجلة لـ ${babyData.name}: ${babyData.allergies}.`;
    return `${babyData.name}: ${babyData.allergies}`;
  }

  // 4. Friendly live summary from baby's data (full natural sentence, never bare numbers)
  const medSummary = buildRealMedicineAnswer(db, babyData.name, lang, t, arabicVariant);
  const fullVac = buildFullVaccineSentence(db, babyData.name, lang, t, arabicVariant);
  const enrichedData = { ...babyData, nextVaccine: fullVac };
  if (lang === 'ar') {
    if (arabicVariant === 'msa') {
      return `حسب بيانات ${babyData.name}، عمره ${babyData.age}، ووزنه ${babyData.weight}، وعدد رضعاته اليوم ${babyData.feedsToday.replace(/آخر وحدة/g, 'آخر رضعة')}. ${medSummary}. ${fullVac}`;
    }
    return `حسب الداتا ديال ${babyData.name}، العمر ديالو ${babyData.age}، والوزن ${babyData.weight}، ورضع اليوم ${babyData.feedsToday}. ${medSummary}. ${fullVac}`;
  }
  const general = GENERAL_FALLBACK_REPLIES[lang] || GENERAL_FALLBACK_REPLIES.ar;
  return general(enrichedData, medSummary);
}

async function fetchAskWithRetry(bodyPayload: unknown): Promise<{
  ok: boolean;
  answer?: string;
  detectedLang?: string;
  arabicVariant?: ArabicVariant;
  sources?: AssistantSource[];
}> {
  const maxAttempts = 3; // initial + 2 retries
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 9500);
    try {
      const res = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
        signal: controller.signal,
      });
      const payload = (await res.json().catch(() => ({}))) as {
        answer?: string;
        error?: string;
        detectedLang?: string;
        arabicVariant?: ArabicVariant;
        sources?: AssistantSource[];
      };

      if (res.ok && payload.answer) {
        return {
          ok: true,
          answer: payload.answer,
          detectedLang: payload.detectedLang,
          arabicVariant: payload.arabicVariant,
          sources: payload.sources,
        };
      }

      if (
        payload.error === 'RATE_LIMITED' ||
        payload.error === 'GEMINI_API_KEY_MISSING' ||
        payload.error === 'API_KEY_ERROR' ||
        res.status === 400 ||
        res.status === 403 ||
        res.status === 429 ||
        res.status === 504
      ) {
        return { ok: false };
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { ok: false };
      }
    } finally {
      window.clearTimeout(timeoutId);
    }

    if (attempt < maxAttempts) {
      await new Promise((resolve) => window.setTimeout(resolve, 450 * attempt));
    }
  }
  return { ok: false };
}

export async function askBabyAssistant(
  question: string,
  userLang: AppLanguage,
  db: TifliDB,
  history: AssistantMessage[]
): Promise<AskAssistantResult> {
  // 0. Strict rule: ONLY the question's language controls the reply and voice (ignore browser/Chrome locale)
  const detectedLang: AppLanguage = isPredominantlyArabic(question)
    ? 'ar'
    : detectLanguageFromText(question, userLang);
  const arabicVariant: ArabicVariant | undefined =
    detectedLang === 'ar' ? detectArabicVariant(question) : undefined;
  const replyT = getTranslations(detectedLang);
  const rawBabyData = buildBabyAssistantData(db, detectedLang, replyT);
  const liveBabyData: BabyAssistantSnapshot =
    detectedLang === 'ar' && arabicVariant === 'darija'
      ? ({
          ...Object.fromEntries(
            Object.entries(rawBabyData).map(([k, v]) => [
              k,
              typeof v === 'string' ? sanitizeDarijaOutput(v) : v,
            ])
          ),
          nextVaccine: sanitizeDarijaOutput(
            buildFullVaccineSentence(db, rawBabyData.name, 'ar', replyT, 'darija')
          ),
        } as BabyAssistantSnapshot)
      : detectedLang === 'ar' && arabicVariant === 'msa'
        ? {
            ...rawBabyData,
            nextVaccine: buildFullVaccineSentence(db, rawBabyData.name, 'ar', replyT, 'msa'),
          }
        : rawBabyData;

  // 1. Fast instant answer from live Tifli/Firebase baby data
  const local = tryLocalBabyAnswer(question, liveBabyData, replyT, db, detectedLang, arabicVariant);
  if (local) {
    const cleanLocal =
      detectedLang === 'ar' && arabicVariant === 'darija'
        ? maybeSanitize(local, 'ar')
        : local;
    return {
      answer: cleanLocal,
      source: 'data',
      detectedLang,
      arabicVariant,
    };
  }

  // 2. Keep history strictly matched to target language + Arabic variant
  const compactHistory = history
    .filter((m) => {
      if (m.isError) return false;
      if (detectedLang === 'ar') {
        const hasArabic = isPredominantlyArabic(m.text);
        const hasFrenchLeak = /(?<![A-Za-zÀ-ÿ])(médicament|medicament|pas encore|donné|biberon|vaccin|poids|sommeil|couche)(?![A-Za-zÀ-ÿ])/i.test(m.text);
        if (!hasArabic || hasFrenchLeak) return false;
        if (m.arabicVariant && m.arabicVariant !== arabicVariant) return false;
        return true;
      }
      if (isPredominantlyArabic(m.text)) return false;
      return !m.lang || m.lang === detectedLang;
    })
    .slice(-6)
    .map((m) => ({ role: m.role, text: m.text }));

  // 3. Call server-side Gemini endpoint with retries + timeout
  const remote = await fetchAskWithRetry({
    question,
    userLang: detectedLang,
    arabicVariant,
    babyData: liveBabyData,
    history: compactHistory,
  });

  if (remote.ok && remote.answer) {
    const finalLang =
      detectedLang === 'ar'
        ? 'ar'
        : isValidLanguage(remote.detectedLang)
          ? remote.detectedLang
          : detectedLang;
    const finalVariant: ArabicVariant | undefined =
      finalLang === 'ar' ? (remote.arabicVariant ?? arabicVariant ?? 'darija') : undefined;
    const finalAnswer =
      finalLang === 'ar' && finalVariant === 'darija'
        ? maybeSanitize(remote.answer, 'ar')
        : remote.answer;
    return {
      answer: finalAnswer,
      source: 'gemini',
      detectedLang: finalLang,
      arabicVariant: finalVariant,
      sources: Array.isArray(remote.sources) ? remote.sources : undefined,
    };
  }

  // 4. Seamless fallback to live local baby data
  const fallbackAnswer = buildLocalFallbackAnswer(question, liveBabyData, db, detectedLang, replyT, arabicVariant);
  return {
    answer:
      detectedLang === 'ar' && arabicVariant === 'darija'
        ? maybeSanitize(fallbackAnswer, 'ar')
        : fallbackAnswer,
    source: 'data',
    detectedLang,
    arabicVariant,
  };
}
