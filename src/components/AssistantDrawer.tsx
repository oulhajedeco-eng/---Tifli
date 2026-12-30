import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Settings,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { fmt, getTranslations, isValidLanguage, LANGUAGE_OPTIONS } from '../i18n';
import { useTifli } from '../store/tifliStore';
import type { AppLanguage } from '../types/tifli';
import {
  askBabyAssistant,
  buildBabyAssistantData,
  type AssistantMessage,
} from '../utils/babyAssistantData';
import { formatTimeHM, generateId } from '../utils/dateUtils';
import {
  detectLanguageFromText,
  fetchTtsStatus,
  getSpeechRecognitionCtor,
  isHumanAudioSupported,
  SPEECH_RECOGNITION_LANGS,
  speakHuman,
  stopSpeaking,
  unlockAudioOnGesture,
  type SpeechRecognitionInstance,
  type TtsProviderName,
  type TtsStatus,
} from '../utils/speechHelper';

interface AssistantDrawerProps {
  open: boolean;
  onClose: () => void;
}

const SILENCE_AUTO_SEND_MS = 2000;
const AI_CURRENT_LANG_KEY = 'tifli_ai_current_lang';
const AI_LANG_MODE_KEY = 'tifli_ai_lang_mode';

type AiLangMode = 'auto' | AppLanguage;

const VOICE_TEST_SAMPLES: Record<AppLanguage, string> = {
  ar: 'السلام عليكم، أنا هنا باش نعاونك مع ولدك آدم. قولي ليا شنو بغيتي نعاونك فيه اليوم؟',
  fr: 'Bonjour, je suis votre assistant vocal dans Tifli. La voix française est maintenant claire et naturelle.',
  en: 'Hello, I am your voice assistant in Tifli. Your English voice is now clear and natural.',
  es: 'Hola, soy tu asistente de voz en Tifli. La voz en español ahora es clara y natural.',
  tzm: 'Azul, nek d amallal n Tifli.',
  nl: 'Hallo, ik ben je stemassistent in Tifli.',
  de: 'Hallo, ich bin dein Sprachassistent in Tifli.',
  it: 'Ciao, sono il tuo assistente vocale in Tifli.',
};

const PROVIDER_LABELS: Record<Exclude<TtsProviderName, null>, string> = {
  elevenlabs: 'ElevenLabs (صوت بشري)',
  browser_tts: 'الصوت ديال المتصفح',
};

function loadSavedCurrentLang(): AppLanguage {
  try {
    const saved = localStorage.getItem(AI_CURRENT_LANG_KEY);
    if (saved && isValidLanguage(saved)) return saved;
  } catch {
    // ignore storage errors
  }
  // Never inherit browser/PC/UI language — default strictly to Arabic Darija
  return 'ar';
}

function loadSavedLangMode(): AiLangMode {
  try {
    const saved = localStorage.getItem(AI_LANG_MODE_KEY);
    if (saved === 'auto') return 'auto';
    if (saved && isValidLanguage(saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read audio file'));
    reader.readAsDataURL(file);
  });
}

export const AssistantDrawer: React.FC<AssistantDrawerProps> = ({ open, onClose }) => {
  const { db } = useTifli();

  // Locked conversation language (currentLang) + auto/manual mode (never inherits browser/PC language)
  const [langMode, setLangMode] = useState<AiLangMode>(() => loadSavedLangMode());
  const [currentLang, setCurrentLang] = useState<AppLanguage>(() => loadSavedCurrentLang());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [memoryClearedNotice, setMemoryClearedNotice] = useState(false);

  const aiT = useMemo(() => getTranslations(currentLang), [currentLang]);

  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState(false);

  // Voice output (Server Human TTS: ElevenLabs -> Google Wavenet -> Gemini -> Automatic Browser TTS fallback)
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [voiceLoadingId, setVoiceLoadingId] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [activeProvider, setActiveProvider] = useState<TtsProviderName>(null);
  const [ttsStatus, setTtsStatus] = useState<TtsStatus | null>(null);
  const [testingVoice, setTestingVoice] = useState(false);

  // Voice input (STT)
  const [listening, setListening] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const transcriptRef = useRef('');
  const autoSubmittedRef = useRef(false);

  const messagesRef = useRef<AssistantMessage[]>([]);
  const memoryToastTimerRef = useRef<number | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);

  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);
  const audioSupported = useMemo(() => isHumanAudioSupported(), []);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const saveCurrentLang = useCallback((next: AppLanguage) => {
    setCurrentLang(next);
    try {
      localStorage.setItem(AI_CURRENT_LANG_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleSelectLangMode = (mode: AiLangMode) => {
    setLangMode(mode);
    try {
      localStorage.setItem(AI_LANG_MODE_KEY, mode);
    } catch {
      // ignore storage errors
    }
    if (mode !== 'auto') {
      saveCurrentLang(mode);
    }
  };

  // Load TTS provider status when drawer or settings panel opens
  useEffect(() => {
    if (!open) return;
    let active = true;
    void fetchTtsStatus().then((status) => {
      if (active) {
        setTtsStatus(status);
        setActiveProvider(status.activeProvider);
      }
    });
    return () => {
      active = false;
    };
  }, [open, settingsOpen]);

  const babyData = useMemo(
    () => buildBabyAssistantData(db, currentLang, aiT),
    [db, currentLang, aiT]
  );

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const stopMic = useCallback(() => {
    clearSilenceTimer();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore browser quirks
      }
      recognitionRef.current = null;
    }
    setListening(false);
  }, [clearSilenceTimer]);

  const silenceAll = useCallback(() => {
    stopSpeaking();
    setSpeakingId(null);
    setVoiceLoadingId(null);
    setTestingVoice(false);
  }, []);

  const playReplyVoice = useCallback((id: string, text: string, lang: AppLanguage) => {
    if (!audioSupported) return;
    unlockAudioOnGesture();
    setVoiceError(null);
    setVoiceLoadingId(id);
    const targetLang: AppLanguage = /[\u0600-\u06FF]/.test(text)
      ? 'ar'
      : detectLanguageFromText(text, lang);
    void speakHuman(text, targetLang, {
      onStart: (provider) => {
        setVoiceLoadingId((curr) => (curr === id ? null : curr));
        setSpeakingId(id);
        if (provider) setActiveProvider(provider);
      },
      onFallback: () => {
        setVoiceLoadingId((curr) => (curr === id ? null : curr));
        setActiveProvider('browser_tts');
      },
      onEnd: () => {
        setVoiceLoadingId((curr) => (curr === id ? null : curr));
        setSpeakingId((curr) => (curr === id ? null : curr));
        if (id === 'voice-test') setTestingVoice(false);
      },
      onError: () => {
        setVoiceLoadingId((curr) => (curr === id ? null : curr));
        if (id === 'voice-test') setTestingVoice(false);
      },
    });
  }, [audioSupported]);

  const handleTestVoice = () => {
    if (testingVoice || speakingId === 'voice-test') {
      silenceAll();
      return;
    }
    setTestingVoice(true);
    setVoiceError(null);
    const sample = VOICE_TEST_SAMPLES[currentLang] || VOICE_TEST_SAMPLES.ar;
    playReplyVoice('voice-test', sample, currentLang);
  };

  const handleClose = useCallback(() => {
    stopMic();
    silenceAll();
    setSettingsOpen(false);
    onClose();
  }, [onClose, silenceAll, stopMic]);

  const clearAssistantMemory = useCallback(() => {
    stopMic();
    silenceAll();
    setMicError(null);
    setVoiceError(null);
    setInput('');
    transcriptRef.current = '';
    messagesRef.current = [];
    setMessages([]);
    setLangMode('auto');
    setCurrentLang('ar');
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key && (key === AI_CURRENT_LANG_KEY || key === AI_LANG_MODE_KEY || key.startsWith('tifli_ai_'))) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch {
      // ignore storage errors
    }
    setMemoryClearedNotice(true);
    if (memoryToastTimerRef.current !== null) {
      window.clearTimeout(memoryToastTimerRef.current);
    }
    memoryToastTimerRef.current = window.setTimeout(() => {
      setMemoryClearedNotice(false);
      memoryToastTimerRef.current = null;
    }, 2600);
  }, [silenceAll, stopMic]);

  // Body scroll lock and cleanup on close/unmount
  useEffect(() => {
    if (!open) {
      stopMic();
      silenceAll();
      setSettingsOpen(false);
      return;
    }
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const timer = window.setTimeout(() => inputRef.current?.focus(), 180);
    return () => {
      document.body.style.overflow = prev;
      window.clearTimeout(timer);
      if (memoryToastTimerRef.current !== null) {
        window.clearTimeout(memoryToastTimerRef.current);
        memoryToastTimerRef.current = null;
      }
      stopMic();
      silenceAll();
    };
  }, [open, silenceAll, stopMic]);

  useEffect(() => {
    if (open && !settingsOpen) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, loading, listening, uploadingAudio, open, settingsOpen]);

  const sendQuestion = useCallback(
    async (rawText: string) => {
      const question = rawText.trim();
      if (!question || loading) return;

      stopMic();
      silenceAll();
      unlockAudioOnGesture();
      setMicError(null);
      setVoiceError(null);
      setSettingsOpen(false);

      // Strict rule: ONLY the question's language controls the reply and voice (ignore browser/Chrome language)
      const fallbackLang: AppLanguage = langMode === 'auto' ? 'ar' : langMode;
      const nextLang: AppLanguage = /[\u0600-\u06FF]/.test(question)
        ? 'ar'
        : detectLanguageFromText(question, fallbackLang);
      if (nextLang !== currentLang) {
        saveCurrentLang(nextLang);
      }

      const userMsg: AssistantMessage = {
        id: generateId('u'),
        role: 'user',
        text: question,
        lang: nextLang,
        timestamp: new Date().toISOString(),
      };

      const prevHistory = messagesRef.current;
      setMessages((prev) => [...prev, userMsg]);
      setInput('');
      transcriptRef.current = '';
      setLoading(true);

      try {
        const result = await askBabyAssistant(question, nextLang, db, prevHistory);
        if (langMode === 'auto' && result.detectedLang !== currentLang) {
          saveCurrentLang(result.detectedLang);
        }
        const replyMsg: AssistantMessage = {
          id: generateId('a'),
          role: 'assistant',
          text: result.answer,
          source: result.source,
          sources: result.sources,
          lang: result.detectedLang,
          timestamp: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, replyMsg]);

        if (voiceEnabled) {
          playReplyVoice(replyMsg.id, result.answer, result.detectedLang);
        }
      } catch (err) {
        const errorText = err instanceof Error ? err.message : aiT.assistant.errGeneric;
        const errMsg: AssistantMessage = {
          id: generateId('e'),
          role: 'assistant',
          text: errorText,
          isError: true,
          timestamp: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, errMsg]);
      } finally {
        setLoading(false);
      }
    },
    [
      aiT.assistant.errGeneric,
      currentLang,
      db,
      langMode,
      loading,
      playReplyVoice,
      saveCurrentLang,
      silenceAll,
      stopMic,
      voiceEnabled,
    ]
  );

  const toggleMic = async () => {
    setMicError(null);
    silenceAll();

    if (listening) {
      const captured = transcriptRef.current.trim();
      stopMic();
      if (captured) {
        void sendQuestion(captured);
      }
      return;
    }

    const SpeechCtor = getSpeechRecognitionCtor();
    if (!SpeechCtor) {
      setMicError(aiT.assistant.micNotSupported);
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
      } catch (err) {
        const name = (err as { name?: string })?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setMicError(aiT.assistant.micPermissionDenied);
        } else {
          setMicError(aiT.assistant.micError);
        }
        return;
      }
    }

    try {
      const recognition = new SpeechCtor();
      recognition.lang = SPEECH_RECOGNITION_LANGS[currentLang] || 'ar-MA';
      recognition.continuous = false;
      recognition.interimResults = true;
      transcriptRef.current = '';
      autoSubmittedRef.current = false;

      recognition.onresult = (event) => {
        let combined = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const piece = event.results[i]?.[0]?.transcript || '';
          combined += `${piece} `;
        }
        const cleaned = combined.trim();
        if (!cleaned) return;
        transcriptRef.current = cleaned;
        setInput(cleaned);

        // Detect spoken language right away when in auto mode
        if (langMode === 'auto') {
          const spokenLang = detectLanguageFromText(cleaned, currentLang);
          if (spokenLang !== currentLang) {
            saveCurrentLang(spokenLang);
          }
        }

        clearSilenceTimer();
        silenceTimerRef.current = window.setTimeout(() => {
          if (!autoSubmittedRef.current && transcriptRef.current.trim()) {
            autoSubmittedRef.current = true;
            const finalText = transcriptRef.current.trim();
            stopMic();
            void sendQuestion(finalText);
          }
        }, SILENCE_AUTO_SEND_MS);
      };

      recognition.onerror = (ev) => {
        stopMic();
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          setMicError(aiT.assistant.micPermissionDenied);
          return;
        }
        if (ev.error === 'no-speech' || ev.error === 'aborted') {
          return;
        }
        setMicError(aiT.assistant.micError);
      };

      recognition.onend = () => {
        clearSilenceTimer();
        recognitionRef.current = null;
        setListening(false);
        const finalText = transcriptRef.current.trim();
        if (!autoSubmittedRef.current && finalText) {
          autoSubmittedRef.current = true;
          void sendQuestion(finalText);
        }
      };

      recognitionRef.current = recognition;
      setListening(true);
      recognition.start();
    } catch {
      stopMic();
      setMicError(aiT.assistant.micError);
    }
  };

  const handleAudioFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setMicError(aiT.assistant.audioTooLarge);
      return;
    }

    setMicError(null);
    setUploadingAudio(true);
    try {
      const base64 = await fileToBase64(file);
      const res = await fetch('/api/transcribe-audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: base64,
          mimeType: file.type || 'audio/mp3',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
      if (!res.ok || !data.text) {
        setMicError(aiT.assistant.audioUploadError);
        return;
      }
      setInput(data.text);
      void sendQuestion(data.text);
    } catch {
      setMicError(aiT.assistant.audioUploadError);
    } finally {
      setUploadingAudio(false);
    }
  };

  if (!open) return null;

  const quickQuestions = [
    aiT.assistant.quickFeed,
    aiT.assistant.quickMedicine,
    aiT.assistant.quickMeals,
    aiT.assistant.quickVaccine,
  ];

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(input);
  };

  const currentLangOption = LANGUAGE_OPTIONS.find((l) => l.code === currentLang) || LANGUAGE_OPTIONS[0];
  const primaryLangChoices: AppLanguage[] = ['ar', 'fr', 'en', 'es'];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 backdrop-blur-xs no-print"
      role="dialog"
      aria-modal="true"
      aria-label={aiT.assistant.title}
    >
      <div className="fixed inset-0" onClick={handleClose} aria-hidden="true" />
      <div className="relative z-10 w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col h-[88vh] sm:h-[80vh] max-h-[780px] overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2 bg-white shrink-0 relative">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[#EBF8FB] text-[#0E7490] flex items-center justify-center shrink-0 text-xl">
              <span role="img" aria-hidden="true">🤖</span>
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 truncate">{aiT.assistant.title}</h2>
              <p className="text-xs text-slate-500 truncate">
                {loading
                  ? aiT.assistant.thinking
                  : fmt(aiT.assistant.subtitle, { name: babyData.name })}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Active language indicator */}
            <span
              className="min-h-[34px] px-2 rounded-full bg-[#F4F7F9] text-slate-700 text-xs font-bold inline-flex items-center gap-1"
              title={aiT.selectLanguage}
            >
              <span>{currentLangOption.flag}</span>
            </span>

            {/* Voice auto-reply toggle (🔊 / 🔇) */}
            {audioSupported && (
              <button
                type="button"
                onClick={() => {
                  if (voiceEnabled) {
                    silenceAll();
                    setVoiceEnabled(false);
                  } else {
                    setVoiceEnabled(true);
                  }
                }}
                className={`min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center transition cursor-pointer ${
                  voiceEnabled
                    ? 'bg-[#EFFBEE] text-[#15803D] hover:bg-[#A8E6A3]/40'
                    : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                }`}
                aria-label={voiceEnabled ? aiT.assistant.voiceOn : aiT.assistant.voiceOff}
                title={voiceEnabled ? aiT.assistant.voiceOn : aiT.assistant.voiceOff}
              >
                {voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
            )}

            {/* Assistant Settings toggle */}
            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              className={`min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center transition cursor-pointer ${
                settingsOpen
                  ? 'bg-[#0E7490] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-[#EBF8FB] hover:text-[#0E7490]'
              }`}
              aria-label="إعدادات المساعد"
              title="إعدادات المساعد"
            >
              <Settings className="w-4 h-4" />
            </button>

            {messages.length > 0 && !settingsOpen && (
              <button
                type="button"
                onClick={clearAssistantMemory}
                className="min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center text-slate-500 hover:bg-rose-50 hover:text-rose-700 transition cursor-pointer"
                aria-label="مسح ذاكرة المساعد"
                title="مسح ذاكرة المساعد 🗑️"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={handleClose}
              className="min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              aria-label={aiT.common.close}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Live Baby Snapshot Strip */}
        <div className="px-4 sm:px-5 py-2.5 bg-[#F4F7F9] border-b border-slate-100 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 shrink-0">
          <span className="font-bold text-slate-800">{babyData.name}</span>
          <span>{babyData.age}</span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span className="tabular-nums font-semibold text-[#0E7490]">{babyData.weight}</span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span className="tabular-nums font-semibold text-[#15803D]">{babyData.feedsToday}</span>
        </div>

        {/* Active Speaking Stop Bar */}
        {(speakingId || voiceLoadingId) && !settingsOpen && (
          <div className="px-4 sm:px-5 py-2 bg-[#EFFBEE] border-b border-[#A8E6A3]/60 flex items-center justify-between gap-2 shrink-0">
            <span className="text-xs font-bold text-[#15803D] flex items-center gap-2">
              {voiceLoadingId ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Volume2 className="w-4 h-4 animate-pulse" />
              )}
              <span>
                {voiceLoadingId
                  ? 'كنوجد الصوت البشري...'
                  : activeProvider
                    ? PROVIDER_LABELS[activeProvider]
                    : aiT.assistant.voiceOn}
              </span>
            </span>
            <button
              type="button"
              onClick={silenceAll}
              className="min-h-[32px] px-3 rounded-xl bg-white border border-[#A8E6A3] text-[#15803D] text-xs font-bold cursor-pointer hover:bg-[#EFFBEE]"
            >
              {aiT.assistant.stopSpeaking}
            </button>
          </div>
        )}

        {/* Subtle gray fallback notice (never red, never stops the assistant) */}
        {voiceError && !settingsOpen && (
          <div className="px-4 py-1.5 bg-slate-100 border-b border-slate-200 text-slate-600 text-[11px] font-medium flex items-center justify-between gap-2 shrink-0">
            <span>{voiceError}</span>
            <button
              type="button"
              onClick={() => setVoiceError(null)}
              className="text-slate-500 hover:text-slate-700 cursor-pointer shrink-0"
              aria-label={aiT.common.close}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Memory cleared confirmation banner */}
        {memoryClearedNotice && (
          <div className="px-4 py-2 bg-[#EFFBEE] border-b border-[#A8E6A3] text-[#15803D] text-xs font-bold flex items-center justify-center gap-1.5 shrink-0">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>تم مسح ذاكرة المساعد ✅ — تقدر تبدا من جديد بالعربية أو أي لغة.</span>
          </div>
        )}

        {/* Assistant Settings Panel (inline view inside drawer) */}
        {settingsOpen ? (
          <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4 bg-[#F4F7F9]/75">
            {/* Language Mode Card */}
            <div className="rounded-2xl bg-white border border-slate-200/80 p-4 space-y-3 shadow-xs">
              <div>
                <h3 className="text-sm font-bold text-slate-900">اللغة ديال المساعد</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  الافتراضي هو أوتوماتيك باش يجاوبك بنفس اللغة اللي سولت بيها بلا خلط.
                </p>
              </div>

              <button
                type="button"
                onClick={() => handleSelectLangMode('auto')}
                className={`w-full rounded-xl px-3.5 py-2.5 text-start text-xs font-bold flex items-center justify-between gap-2 transition cursor-pointer ${
                  langMode === 'auto'
                    ? 'bg-[#0E7490] text-white'
                    : 'bg-[#F4F7F9] text-slate-700 border border-slate-200 hover:bg-[#EBF8FB]'
                }`}
              >
                <span>أوتوماتيك (نفس لغة السؤال) ✅</span>
                {langMode === 'auto' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
              </button>

              <div className="grid grid-cols-2 gap-2">
                {primaryLangChoices.map((code) => {
                  const opt = LANGUAGE_OPTIONS.find((l) => l.code === code);
                  if (!opt) return null;
                  const active = langMode === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => handleSelectLangMode(code)}
                      className={`rounded-xl px-3 py-2 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                        active
                          ? 'bg-[#EBF8FB] border border-[#0E7490] text-[#0E7490]'
                          : 'bg-[#F4F7F9] border border-slate-200 text-slate-700 hover:bg-[#EBF8FB]'
                      }`}
                    >
                      <span>{opt.flag}</span>
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Human Voice Engine Status & Test Card (No API key input UI per platform rules) */}
            <div className="rounded-2xl bg-white border border-slate-200/80 p-4 space-y-3 shadow-xs">
              <div>
                <h3 className="text-sm font-bold text-slate-900">الصوت ديال المساعد</h3>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  كيخدم بـ ElevenLabs عن طريق السيرفر إلا كان مضاف، و إلا ما كانش كيخدم مباشرة بصوت المتصفح (عربية ar-MA) بلا خطأ.
                </p>
              </div>

              <div className="rounded-xl bg-[#F4F7F9] border border-slate-200/80 p-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">مفتاح ElevenLabs (اختياري)</span>
                  <span
                    className={`font-bold ${
                      ttsStatus?.hasElevenLabs ? 'text-[#15803D]' : 'text-slate-500'
                    }`}
                  >
                    {ttsStatus?.hasElevenLabs ? 'مفعل ✅' : 'ما مضافش'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">المحرك الشغال دابا</span>
                  <span className="font-bold text-[#0E7490]">
                    {activeProvider ? PROVIDER_LABELS[activeProvider] : 'الصوت ديال المتصفح'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed pt-1">
                  لأمانك، زيد <span className="font-mono font-bold">ELEVENLABS_API_KEY</span> غير فـ <span className="font-bold">Settings &gt; Secrets</span>.
                </p>
              </div>

              <button
                type="button"
                onClick={handleTestVoice}
                className={`w-full min-h-[44px] rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer ${
                  testingVoice || speakingId === 'voice-test'
                    ? 'bg-[#EFFBEE] border border-[#A8E6A3] text-[#15803D]'
                    : 'bg-[#0E7490] text-white hover:bg-[#0C637A]'
                }`}
              >
                {voiceLoadingId === 'voice-test' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>كنوجد الصوت البشري...</span>
                  </>
                ) : speakingId === 'voice-test' ? (
                  <>
                    <VolumeX className="w-4 h-4" />
                    <span>{aiT.assistant.stopSpeaking}</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-4 h-4" />
                    <span>جرب الصوت 🔊</span>
                  </>
                )}
              </button>

              {voiceError && (
                <p className="text-[11px] font-medium text-slate-600 bg-slate-100 border border-slate-200 rounded-xl px-3 py-2">
                  {voiceError}
                </p>
              )}
            </div>

            {/* Clear Assistant Memory Card */}
            <div className="rounded-2xl bg-white border border-slate-200/80 p-4 space-y-2.5 shadow-xs">
              <div>
                <h3 className="text-sm font-bold text-slate-900">ذاكرة المحادثة</h3>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  إلى تخربق المساعد ولا خلط اللغة على البيسي، مسح الذاكرة ديالو باش تبدا محادثة جديدة صافية.
                </p>
              </div>
              <button
                type="button"
                onClick={clearAssistantMemory}
                className="w-full min-h-[42px] rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-bold flex items-center justify-center gap-2 hover:bg-rose-100 transition cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>مسح ذاكرة المساعد 🗑️</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="w-full min-h-[42px] rounded-xl bg-white border border-slate-200 text-slate-700 text-sm font-bold hover:bg-slate-50 cursor-pointer"
            >
              رجع للمحادثة
            </button>
          </div>
        ) : (
          /* Messages Thread (WhatsApp-like bubbles in Tifli palette) */
          <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-3 bg-[#F4F7F9]/75">
            {messages.length === 0 ? (
              <div className="space-y-4 pt-1">
                <div className="rounded-2xl bg-amber-50/90 border border-amber-200/80 p-3.5 flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <p className="text-xs font-medium text-amber-950 leading-relaxed">
                    {aiT.assistant.safetyNote}
                  </p>
                </div>

                {/* 4 Ready-Made Quick Examples */}
                <div className="flex flex-col gap-2.5">
                  {quickQuestions.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void sendQuestion(q)}
                      className="text-start rounded-2xl bg-white border border-slate-200/80 hover:border-[#7ED6E8] hover:bg-[#EBF8FB]/50 px-4 py-3 text-sm font-bold text-slate-800 transition cursor-pointer shadow-xs flex items-center justify-between gap-2"
                    >
                      <span>{q}</span>
                      <Sparkles className="w-4 h-4 text-[#0E7490] shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'user';
                const isThisSpeaking = speakingId === msg.id;
                const isThisLoading = voiceLoadingId === msg.id;
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                        isUser
                          ? 'bg-[#0E7490] text-white font-medium rounded-ee-md'
                          : msg.isError
                            ? 'bg-rose-50 border border-rose-200 text-rose-900 font-medium'
                            : 'bg-white border border-slate-200/80 text-slate-900 shadow-xs rounded-es-md'
                      }`}
                    >
                      <p>{msg.text}</p>

                      {/* Grounded web citations when Gemini uses Search */}
                      {!isUser && !msg.isError && msg.sources && msg.sources.length > 0 && (
                        <div className="mt-2 pt-2 border-t border-slate-100 space-y-1">
                          <p className="text-[11px] font-bold text-slate-500">{aiT.assistant.sourcesLabel}</p>
                          <div className="flex flex-wrap gap-1.5">
                            {msg.sources.map((src) => (
                              <a
                                key={src.url}
                                href={src.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0E7490] bg-[#EBF8FB] px-2 py-1 rounded-lg hover:underline max-w-full truncate"
                              >
                                <ExternalLink className="w-3 h-3 shrink-0" />
                                <span className="truncate">{src.title || new URL(src.url).hostname}</span>
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Source + replay/stop + timestamp */}
                      <div className="mt-1.5 flex items-center justify-between gap-2">
                        {!isUser && !msg.isError ? (
                          <span
                            className={`text-[10px] font-semibold ${
                              msg.source === 'data' ? 'text-[#15803D]' : 'text-[#0E7490]'
                            }`}
                          >
                            {(() => {
                              const msgT = getTranslations(msg.lang || currentLang);
                              return msg.source === 'data'
                                ? fmt(msgT.assistant.sourceData, { name: babyData.name })
                                : msgT.assistant.sourceGemini;
                            })()}
                          </span>
                        ) : (
                          <span />
                        )}

                        <div className="flex items-center gap-2">
                          {!isUser && !msg.isError && audioSupported && (
                            <button
                              type="button"
                              onClick={() => {
                                if (isThisSpeaking || isThisLoading) {
                                  silenceAll();
                                } else {
                                  playReplyVoice(msg.id, msg.text, msg.lang || currentLang);
                                }
                              }}
                              className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-lg transition cursor-pointer ${
                                isThisSpeaking || isThisLoading
                                  ? 'bg-[#EFFBEE] text-[#15803D]'
                                  : 'bg-slate-100 text-slate-600 hover:bg-[#EBF8FB] hover:text-[#0E7490]'
                              }`}
                              aria-label={isThisSpeaking ? aiT.assistant.stopSpeaking : aiT.assistant.speakMessage}
                            >
                              {isThisLoading ? (
                                <>
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                  <span>...</span>
                                </>
                              ) : isThisSpeaking ? (
                                <>
                                  <VolumeX className="w-3 h-3" />
                                  <span>{aiT.assistant.stopSpeaking}</span>
                                </>
                              ) : (
                                <>
                                  <RotateCcw className="w-3 h-3" />
                                  <span>{aiT.assistant.speakMessage}</span>
                                </>
                              )}
                            </button>
                          )}
                          <span className={`text-[10px] tabular-nums ${isUser ? 'text-white/75' : 'text-slate-400'}`}>
                            {formatTimeHM(msg.timestamp)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}

            {(loading || uploadingAudio) && (
              <div className="flex justify-start">
                <div className="rounded-2xl bg-white border border-slate-200/80 px-4 py-2.5 flex items-center gap-2 text-xs font-semibold text-slate-600 shadow-xs">
                  <Loader2 className="w-4 h-4 animate-spin text-[#0E7490]" />
                  <span>{uploadingAudio ? aiT.assistant.transcribingAudio : aiT.assistant.thinking}</span>
                </div>
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        )}

        {/* Listening / Mic Status Bar */}
        {(listening || micError) && !settingsOpen && (
          <div className="px-4 py-2 text-xs font-bold border-t flex items-center justify-between gap-2 shrink-0 bg-rose-50 border-rose-200 text-rose-700">
            <span className="flex items-center gap-2 leading-relaxed">
              {listening && <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse shrink-0" />}
              <span>{micError || aiT.assistant.micListening}</span>
            </span>
            {micError && (
              <button
                type="button"
                onClick={() => setMicError(null)}
                className="text-rose-700 font-bold cursor-pointer shrink-0"
                aria-label={aiT.common.close}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Quick Examples + Clear Memory Strip inside active conversation */}
        {messages.length > 0 && !listening && !settingsOpen && (
          <div className="px-4 pt-2 bg-white border-t border-slate-100 flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
            <button
              type="button"
              onClick={clearAssistantMemory}
              className="whitespace-nowrap text-xs font-bold px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 hover:bg-rose-100 transition cursor-pointer shrink-0 flex items-center gap-1"
            >
              <span>مسح ذاكرة المساعد 🗑️</span>
            </button>
            {quickQuestions.map((q) => (
              <button
                key={q}
                type="button"
                disabled={loading}
                onClick={() => void sendQuestion(q)}
                className="whitespace-nowrap text-xs font-bold px-3 py-1.5 rounded-xl bg-[#F4F7F9] border border-slate-200/80 text-slate-700 hover:border-[#7ED6E8] hover:text-[#0E7490] disabled:opacity-50 transition cursor-pointer shrink-0"
              >
                {q}
              </button>
            ))}
          </div>
        )}

        {/* Input Form: Mic 🎤 (or Upload Audio fallback) + Keyboard + Send */}
        {!settingsOpen && (
          <form
            onSubmit={onSubmit}
            className="px-3.5 sm:px-4 py-3 bg-white border-t border-slate-100 flex items-center gap-2 shrink-0 pb-safe"
          >
            <input
              ref={audioInputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={handleAudioFileUpload}
            />

            {speechSupported ? (
              <button
                type="button"
                onClick={() => void toggleMic()}
                disabled={loading || uploadingAudio}
                aria-label={listening ? aiT.assistant.stopSpeaking : aiT.assistant.micStart}
                title={listening ? aiT.assistant.micListening : aiT.assistant.micStart}
                className={`min-h-[46px] min-w-[46px] rounded-2xl flex items-center justify-center transition cursor-pointer shrink-0 disabled:opacity-45 ${
                  listening
                    ? 'bg-rose-600 text-white animate-pulse shadow-md'
                    : 'bg-[#EFFBEE] text-[#15803D] border border-[#A8E6A3] hover:bg-[#A8E6A3]/40'
                }`}
              >
                {listening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => audioInputRef.current?.click()}
                disabled={loading || uploadingAudio}
                aria-label={aiT.assistant.uploadAudioBtn}
                title={aiT.assistant.uploadAudioBtn}
                className="min-h-[46px] px-3 rounded-2xl bg-[#EFFBEE] text-[#15803D] border border-[#A8E6A3] hover:bg-[#A8E6A3]/40 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer shrink-0 disabled:opacity-45"
              >
                <Upload className="w-4 h-4" />
                <span className="hidden sm:inline">{aiT.assistant.uploadAudioBtn}</span>
              </button>
            )}

            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={aiT.assistant.placeholder}
              maxLength={1000}
              className="flex-1 min-h-[46px] rounded-2xl bg-[#F4F7F9] border border-slate-200 px-4 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0E7490] focus:ring-2 focus:ring-[#7ED6E8]/40 transition"
            />

            <button
              type="submit"
              disabled={!input.trim() || loading || uploadingAudio}
              aria-label={aiT.assistant.send}
              className="min-h-[46px] min-w-[46px] px-4 rounded-2xl bg-[#0E7490] text-white font-bold text-sm flex items-center justify-center gap-1.5 hover:bg-[#0C637A] disabled:opacity-45 disabled:cursor-not-allowed transition cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">{aiT.assistant.send}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
