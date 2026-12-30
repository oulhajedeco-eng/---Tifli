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

export function detectLanguageFromText(text: string, fallback: AppLanguage = 'ar'): AppLanguage {
  const raw = text.trim();
  if (!raw) return fallback;

  // STRICT RULE 1: Any Arabic letter -> Moroccan Darija ONLY
  if (/[\u0600-\u06FF]/.test(raw)) {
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

const DARIJA_NUM_0_20: Record<number, string> = {
  0: 'صفر',
  1: 'واحد',
  2: 'جوج',
  3: 'تلاتة',
  4: 'ربعة',
  5: 'خمسة',
  6: 'ستة',
  7: 'سبعة',
  8: 'تمنية',
  9: 'تسع',
  10: 'عشرة',
  11: 'حداشر',
  12: 'طناشر',
  13: 'تلطاشر',
  14: 'ربعطاشر',
  15: 'خمسطاشر',
  16: 'سطاشر',
  17: 'سبعطاشر',
  18: 'تمنطاشر',
  19: 'تسعطاشر',
  20: 'عشرين',
};

export function numberToDarijaWord(n: number): string {
  if (Object.prototype.hasOwnProperty.call(DARIJA_NUM_0_20, n)) {
    return DARIJA_NUM_0_20[n];
  }
  return String(n);
}

function normalizeArabicForHumanSpeech(text: string): string {
  let out = text;

  // Strip parenthetical codes like (RR1), (RR2), (BCG), (DTC), (HBV)
  out = out.replace(/\([A-Za-z0-9\s/+_-]{1,20}\)/g, ' ');
  // Remove standalone parentheses characters while keeping their inner text
  out = out.replace(/[()（）]/g, ' ');

  // Remove standalone medical abbreviations that break natural reading
  out = out.replace(/(?<![A-Za-zÀ-ÿ])(?:RR1|RR2|BCG|DTC|HBV|VPI|Hib|Rota|Pneumo)(?![A-Za-zÀ-ÿ])/gi, ' ');

  // Convert fraction "2/8" -> "2 من 8"
  out = out.replace(/(\d+)\s*\/\s*(\d+)/g, '$1 من $2');

  // Smooth units
  out = out.replace(/(\d+)\s*مل/g, '$1 مليلتر');
  out = out.replace(/(\d+)\s*كلغ/g, '$1 كيلو');
  out = out.replace(/(\d+)\s*سم/g, '$1 سنتيم');

  // Replace decimal point with "فاصلة"
  out = out.replace(/(\d+)\.(\d+)/g, '$1 فاصلة $2');

  // Convert standalone integers 0..20 to natural Darija words
  out = out.replace(/(?<![.\d])(\d{1,2})(?![.\d])/g, (match, numStr: string) => {
    const n = Number(numStr);
    return Object.prototype.hasOwnProperty.call(DARIJA_NUM_0_20, n) ? DARIJA_NUM_0_20[n] : match;
  });

  // Replace structural separators with gentle pauses
  out = out
    .replace(/\s*[-–—|·•]+\s*/g, '، ')
    .replace(/\s*[:：]\s*/g, '، ');

  return out;
}

export function cleanTextForSpeech(text: string, lang: AppLanguage = 'ar'): string {
  let clean = text
    // Strip all emojis, pictographs, variation selectors
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, ' ')
    // Strip markdown symbols (*, #, _, `, ~, <, >, [, ])
    .replace(/[*#_`~<>[\]]+/g, ' ');

  if (lang === 'ar' || /[\u0600-\u06FF]/.test(clean)) {
    clean = normalizeArabicForHumanSpeech(clean);
  } else {
    // Keep full text for non-Arabic languages; remove (RR1)-style codes & bare parens
    clean = clean.replace(/\([A-Z]{2,}[0-9]*\)/g, ' ').replace(/[()]/g, ' ');
  }

  return clean
    .replace(/[،,]{2,}/g, '، ')
    .replace(/\s+([،.,!؟?])/g, '$1')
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

function selectBrowserVoice(
  voices: SpeechSynthesisVoice[],
  lang: AppLanguage
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;

  if (lang === 'ar' || lang === 'tzm') {
    const arVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('ar'));
    return (
      arVoices.find((v) => v.lang.toLowerCase() === 'ar-ma') ||
      arVoices[0] ||
      null
    );
  }

  const target = (BROWSER_TTS_LANGS[lang] || 'ar-MA').toLowerCase();
  const prefix = target.split('-')[0];
  return (
    voices.find((v) => v.lang.toLowerCase() === target) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(prefix)) ||
    null
  );
}

interface SpeakCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
}

function speakWithBrowser(
  cleanedText: string,
  effectiveLang: AppLanguage,
  token: number,
  callbacks?: SpeakCallbacks
): boolean {
  if (!isBrowserTtsSupported()) {
    callbacks?.onEnd?.();
    return false;
  }

  try {
    const utterance = new SpeechSynthesisUtterance(cleanedText);
    activeUtterance = utterance;
    utterance.lang = BROWSER_TTS_LANGS[effectiveLang] || 'ar-MA';
    utterance.rate = 0.95;
    utterance.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices();
    const matchedVoice = selectBrowserVoice(voices, effectiveLang);
    if (matchedVoice) {
      utterance.voice = matchedVoice;
    }

    utterance.onstart = () => {
      if (token !== activeAudioToken) return;
      callbacks?.onStart?.();
    };
    utterance.onend = () => {
      if (activeUtterance === utterance) activeUtterance = null;
      if (token !== activeAudioToken) return;
      callbacks?.onEnd?.();
    };
    utterance.onerror = () => {
      if (activeUtterance === utterance) activeUtterance = null;
      if (token !== activeAudioToken) return;
      callbacks?.onEnd?.();
    };

    callbacks?.onStart?.();
    window.speechSynthesis.speak(utterance);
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
  callbacks?: SpeakCallbacks
): Promise<boolean> {
  const effectiveLang: AppLanguage = /[\u0600-\u06FF]/.test(text)
    ? 'ar'
    : detectLanguageFromText(text, lang);
  const cleanedText = cleanTextForSpeech(text, effectiveLang);
  if (!cleanedText) {
    callbacks?.onEnd?.();
    return false;
  }

  stopSpeaking();
  const token = activeAudioToken;

  // Try ONE plain HTTP fetch via backend (no WebSocket, no persistent connection)
  try {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: cleanedText, lang: effectiveLang }),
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
          speakWithBrowser(cleanedText, effectiveLang, activeAudioToken, callbacks);
        };
        callbacks?.onStart?.();
        await audio.play();
        return true;
      }
    }
  } catch {
    if (token !== activeAudioToken) return false;
  }

  return speakWithBrowser(cleanedText, effectiveLang, token, callbacks);
}
