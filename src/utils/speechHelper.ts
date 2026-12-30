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
  return (
    (typeof window !== 'undefined' && typeof Audio !== 'undefined') ||
    isBrowserTtsSupported()
  );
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

// Active audio playback state (Backend ElevenLabs -> Browser speechSynthesis)
let activeAudioToken = 0;
let sharedAudioEl: HTMLAudioElement | null = null;
let activeAudio: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;
let activeAbortController: AbortController | null = null;
let browserSpeechTimer: number | null = null;
let cachedHasElevenLabs: boolean | null = null;

function getSharedAudioElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedAudioEl) {
    sharedAudioEl = new Audio();
    sharedAudioEl.preload = 'auto';
  }
  return sharedAudioEl;
}

// Call synchronously inside click/tap handlers so mobile browsers allow playback
export function unlockAudioOnGesture(): void {
  if (isBrowserTtsSupported()) {
    try {
      window.speechSynthesis.resume?.();
    } catch {
      // ignore
    }
  }
  if (!cachedHasElevenLabs) return;
  const el = getSharedAudioElement();
  if (el && el.paused && !el.src) {
    try {
      el.muted = true;
      el.src = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
      const p = el.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          el.pause();
          el.currentTime = 0;
          el.muted = false;
        }).catch(() => {
          el.muted = false;
        });
      } else {
        el.muted = false;
      }
    } catch {
      el.muted = false;
    }
  }
}

function cancelBrowserSpeech(): void {
  if (browserSpeechTimer !== null) {
    window.clearTimeout(browserSpeechTimer);
    browserSpeechTimer = null;
  }
  if (isBrowserTtsSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

function releaseActiveAudio(): void {
  if (activeAbortController) {
    try {
      activeAbortController.abort();
    } catch {
      // ignore
    }
    activeAbortController = null;
  }
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.currentTime = 0;
      activeAudio.onended = null;
      activeAudio.onerror = null;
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
  cancelBrowserSpeech();
}

export function stopSpeaking(): void {
  activeAudioToken += 1;
  releaseActiveAudio();
}

export type TtsProviderName = 'elevenlabs' | 'browser_tts' | null;

export interface TtsStatus {
  hasElevenLabs: boolean;
  activeProvider: TtsProviderName;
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

function loadBrowserVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!isBrowserTtsSupported()) return Promise.resolve([]);
  const existing = window.speechSynthesis.getVoices();
  if (existing.length > 0) return Promise.resolve(existing);

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      window.speechSynthesis.removeEventListener?.('voiceschanged', finish);
      resolve(window.speechSynthesis.getVoices());
    };
    const timer = window.setTimeout(finish, 250);
    window.speechSynthesis.addEventListener?.('voiceschanged', finish);
  });
}

function selectBrowserVoice(
  voices: SpeechSynthesisVoice[],
  lang: AppLanguage
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;

  if (lang === 'ar' || lang === 'tzm') {
    const arVoices = voices.filter(
      (v) =>
        v.lang.toLowerCase().startsWith('ar') ||
        /arabic|hoda|layla|laila|salma|amira|zariyah|fatima|mouna|nadia/i.test(v.name)
    );
    return (
      arVoices.find((v) => v.lang.toLowerCase() === 'ar-ma') ||
      arVoices.find((v) => /hoda|layla|laila|salma|amira|zariyah|fatima|mouna|nadia|female/i.test(v.name)) ||
      arVoices.find((v) => v.lang.toLowerCase().startsWith('ar')) ||
      null
    );
  }

  const target = (BROWSER_TTS_LANGS[lang] || 'en-US').toLowerCase();
  const prefix = target.split('-')[0];
  return (
    voices.find((v) => v.lang.toLowerCase() === target) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(`${prefix}-`)) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(prefix)) ||
    null
  );
}

interface SpeakCallbacks {
  onStart?: (provider: TtsProviderName) => void;
  onFallback?: () => void;
  onEnd?: () => void;
  onError?: () => void;
}

async function speakWithBrowserTts(
  cleanedText: string,
  lang: AppLanguage,
  token: number,
  callbacks?: SpeakCallbacks
): Promise<boolean> {
  if (!isBrowserTtsSupported()) {
    callbacks?.onEnd?.();
    return false;
  }

  const voices = await loadBrowserVoices();
  if (token !== activeAudioToken) return false;

  try {
    const wasBusy = window.speechSynthesis.speaking || window.speechSynthesis.pending;
    if (wasBusy) {
      cancelBrowserSpeech();
    }

    const utterance = new SpeechSynthesisUtterance(cleanedText);
    const targetLang = BROWSER_TTS_LANGS[lang] || 'ar-MA';
    utterance.lang = targetLang;
    utterance.rate = 0.95;
    utterance.pitch = 1.0;

    const matchedVoice = selectBrowserVoice(voices, lang);
    if (matchedVoice) {
      utterance.voice = matchedVoice;
    }

    utterance.onstart = () => {
      if (token !== activeAudioToken) return;
      callbacks?.onStart?.('browser_tts');
    };
    utterance.onend = () => {
      if (token !== activeAudioToken) return;
      callbacks?.onEnd?.();
    };
    utterance.onerror = () => {
      if (token !== activeAudioToken) return;
      callbacks?.onEnd?.();
    };

    callbacks?.onStart?.('browser_tts');

    const startSpeak = () => {
      if (token !== activeAudioToken) return;
      try {
        window.speechSynthesis.resume?.();
        window.speechSynthesis.speak(utterance);
      } catch {
        callbacks?.onEnd?.();
      }
    };

    if (wasBusy) {
      browserSpeechTimer = window.setTimeout(startSpeak, 50);
    } else {
      startSpeak();
    }
    return true;
  } catch {
    if (token !== activeAudioToken) return false;
    callbacks?.onEnd?.();
    return false;
  }
}

export async function fetchTtsStatus(): Promise<TtsStatus> {
  try {
    const res = await fetch('/api/tts/status');
    if (!res.ok) {
      cachedHasElevenLabs = false;
      return { hasElevenLabs: false, activeProvider: 'browser_tts' };
    }
    const data = (await res.json()) as {
      hasElevenLabs?: boolean;
      activeProvider?: string;
    };
    const hasElevenLabs = Boolean(data.hasElevenLabs);
    cachedHasElevenLabs = hasElevenLabs;
    return {
      hasElevenLabs,
      activeProvider: hasElevenLabs ? 'elevenlabs' : 'browser_tts',
    };
  } catch {
    cachedHasElevenLabs = false;
    return { hasElevenLabs: false, activeProvider: 'browser_tts' };
  }
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export async function speakHuman(
  text: string,
  lang: AppLanguage,
  callbacks?: SpeakCallbacks
): Promise<boolean> {
  if (!isHumanAudioSupported()) {
    callbacks?.onEnd?.();
    return false;
  }

  // Strictly lock voice language to the reply text itself (ignore browser/Chrome language)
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

  // If backend ElevenLabs isn't configured, go straight to browser speechSynthesis without network noise
  if (cachedHasElevenLabs === false) {
    return await speakWithBrowserTts(cleanedText, effectiveLang, token, callbacks);
  }

  const controller = new AbortController();
  activeAbortController = controller;

  try {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: cleanedText, lang: effectiveLang }),
      signal: controller.signal,
    });

    if (token !== activeAudioToken) return false;

    if (!res.ok) {
      activeAbortController = null;
      cachedHasElevenLabs = false;
      callbacks?.onFallback?.();
      return await speakWithBrowserTts(cleanedText, effectiveLang, token, callbacks);
    }

    const payload = (await res.json()) as {
      ok?: boolean;
      audioBase64?: string;
      mimeType?: string;
      provider?: TtsProviderName;
    };

    if (token !== activeAudioToken) return false;

    if (!payload.ok || !payload.audioBase64) {
      activeAbortController = null;
      callbacks?.onFallback?.();
      return await speakWithBrowserTts(cleanedText, effectiveLang, token, callbacks);
    }

    const blob = base64ToBlob(payload.audioBase64, payload.mimeType || 'audio/mpeg');
    const objectUrl = URL.createObjectURL(blob);
    const audio = getSharedAudioElement() || new Audio();
    audio.muted = false;
    audio.src = objectUrl;
    audio.currentTime = 0;
    activeObjectUrl = objectUrl;
    activeAudio = audio;
    activeAbortController = null;

    audio.onended = () => {
      if (token !== activeAudioToken) return;
      releaseActiveAudio();
      callbacks?.onEnd?.();
    };
    audio.onerror = () => {
      if (token !== activeAudioToken) return;
      releaseActiveAudio();
      callbacks?.onFallback?.();
      void speakWithBrowserTts(cleanedText, effectiveLang, token, callbacks);
    };

    callbacks?.onStart?.('elevenlabs');
    await audio.play();
    return true;
  } catch (err) {
    if (token !== activeAudioToken) return false;
    if (err instanceof DOMException && err.name === 'AbortError') {
      releaseActiveAudio();
      callbacks?.onEnd?.();
      return false;
    }
    releaseActiveAudio();
    callbacks?.onFallback?.();
    return await speakWithBrowserTts(cleanedText, effectiveLang, token, callbacks);
  }
}
