import { useEffect, useRef, useState } from 'react';
import { CaptionSettings } from '../types/classroom';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives?: number;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string; message?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export const CAPTION_LANGUAGES: { code: string; label: string }[] = [
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'fr-FR', label: 'Français' },
  { code: 'es-ES', label: 'Español' },
  { code: 'de-DE', label: 'Deutsch' },
  { code: 'pt-BR', label: 'Português' },
  { code: 'hi-IN', label: 'हिन्दी (Hindi)' },
  { code: 'ja-JP', label: '日本語' },
  { code: 'ar-SA', label: 'العربية' },
];

const CAPTION_SETTINGS_KEY = 'olden-era-caption-settings';

export function loadInitialCaptionSettings(): CaptionSettings {
  const defaults: CaptionSettings = {
    enabled: false,
    language: 'en-US',
    fontSize: 'md',
    background: 'dark',
    position: 'bottom',
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(CAPTION_SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<CaptionSettings>;
    return {
      enabled: Boolean(parsed.enabled),
      language:
        typeof parsed.language === 'string' &&
        CAPTION_LANGUAGES.some((l) => l.code === parsed.language)
          ? parsed.language
          : defaults.language,
      fontSize:
        parsed.fontSize === 'sm' ||
        parsed.fontSize === 'md' ||
        parsed.fontSize === 'lg' ||
        parsed.fontSize === 'xl'
          ? parsed.fontSize
          : defaults.fontSize,
      background:
        parsed.background === 'dark' ||
        parsed.background === 'contrast' ||
        parsed.background === 'parchment'
          ? parsed.background
          : defaults.background,
      position:
        parsed.position === 'top' || parsed.position === 'bottom'
          ? parsed.position
          : defaults.position,
    };
  } catch {
    return defaults;
  }
}

export function saveCaptionSettings(settings: CaptionSettings): void {
  try {
    window.localStorage.setItem(CAPTION_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage issues
  }
}

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function newSegmentId(): string {
  return `cap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function formatCaptionSentence(raw: string, isFinal: boolean): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  const capitalized = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  if (isFinal && !/[.!?。？！]$/.test(capitalized)) {
    return `${capitalized}.`;
  }
  return capitalized;
}

interface UseLiveCaptionsOptions {
  active: boolean;
  micOn: boolean;
  language: string;
  onEmitCaption: (segmentId: string, text: string, isFinal: boolean, language: string) => void;
}

export function useLiveCaptions({
  active,
  micOn,
  language,
  onEmitCaption,
}: UseLiveCaptionsOptions) {
  const speechSupported = Boolean(getSpeechRecognitionCtor());
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);

  const onEmitRef = useRef(onEmitCaption);
  onEmitRef.current = onEmitCaption;
  const activeSegmentIdRef = useRef<string>(newSegmentId());
  const pendingInterimRef = useRef<string>('');

  useEffect(() => {
    if (!active) {
      setIsListening(false);
      setStatusNote(null);
      pendingInterimRef.current = '';
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setIsListening(false);
      setStatusNote(
        'Browser speech-to-text is unavailable in this browser (e.g. Firefox or iOS WebView). You can still read subtitles shared by speakers in Chrome, Edge, or Safari.',
      );
      return;
    }

    if (!micOn) {
      setIsListening(false);
      setStatusNote(null);
      pendingInterimRef.current = '';
      return;
    }

    let cancelled = false;
    let restartTimer: number | null = null;
    let idleFinalizeTimer: number | null = null;
    let recognition: SpeechRecognitionLike | null = null;
    let lastInterimSentAt = 0;
    let lastInterimSentText = '';
    let consecutiveAudioCaptureErrors = 0;
    let consecutiveNetworkErrors = 0;
    let quickEndCount = 0;
    let lastStartedAt = 0;

    const isAndroidUa =
      typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);

    const flushInterimAsFinal = () => {
      const pending = pendingInterimRef.current.trim();
      if (!pending) return;
      const formatted = formatCaptionSentence(pending, true);
      pendingInterimRef.current = '';
      lastInterimSentText = '';
      lastInterimSentAt = 0;
      if (formatted) {
        onEmitRef.current(activeSegmentIdRef.current, formatted, true, language);
        activeSegmentIdRef.current = newSegmentId();
      }
    };

    const clearTimers = () => {
      if (restartTimer !== null) {
        window.clearTimeout(restartTimer);
        restartTimer = null;
      }
      if (idleFinalizeTimer !== null) {
        window.clearTimeout(idleFinalizeTimer);
        idleFinalizeTimer = null;
      }
    };

    const startRecognition = () => {
      if (cancelled) return;
      clearTimers();
      try {
        const rec = new Ctor();
        // On Android Chrome, continuous=true frequently stalls after one utterance;
        // single-utterance mode with fast restart is substantially more reliable.
        rec.continuous = !isAndroidUa;
        rec.interimResults = true;
        rec.maxAlternatives = 1;
        rec.lang = language;
        lastStartedAt = Date.now();

        rec.onresult = (event) => {
          if (cancelled) return;
          consecutiveAudioCaptureErrors = 0;
          consecutiveNetworkErrors = 0;
          quickEndCount = 0;
          setStatusNote(null);

          const interimParts: string[] = [];
          const startIdx = Math.max(0, event.resultIndex || 0);

          for (let i = startIdx; i < event.results.length; i++) {
            const result = event.results[i];
            const transcript = result?.[0]?.transcript ?? '';
            if (!transcript.trim()) continue;

            if (result.isFinal) {
              const formattedFinal = formatCaptionSentence(transcript, true);
              pendingInterimRef.current = '';
              lastInterimSentText = '';
              lastInterimSentAt = 0;
              if (idleFinalizeTimer !== null) {
                window.clearTimeout(idleFinalizeTimer);
                idleFinalizeTimer = null;
              }
              if (formattedFinal) {
                onEmitRef.current(activeSegmentIdRef.current, formattedFinal, true, language);
                activeSegmentIdRef.current = newSegmentId();
              }
            } else {
              interimParts.push(transcript.trim());
            }
          }

          if (interimParts.length > 0) {
            const combinedInterim = interimParts.join(' ');
            pendingInterimRef.current = combinedInterim;
            const formattedInterim = formatCaptionSentence(combinedInterim, false);
            const now = Date.now();
            if (
              formattedInterim &&
              formattedInterim !== lastInterimSentText &&
              now - lastInterimSentAt >= 160
            ) {
              lastInterimSentAt = now;
              lastInterimSentText = formattedInterim;
              onEmitRef.current(activeSegmentIdRef.current, formattedInterim, false, language);
            }

            if (idleFinalizeTimer !== null) {
              window.clearTimeout(idleFinalizeTimer);
            }
            idleFinalizeTimer = window.setTimeout(() => {
              if (!cancelled) flushInterimAsFinal();
            }, 3200);
          }
        };

        rec.onerror = (ev) => {
          if (cancelled) return;
          const code = ev.error || '';
          if (code === 'not-allowed' || code === 'service-not-allowed') {
            setStatusNote(
              'Microphone speech-to-text permission was declined. Check site mic permissions in browser settings.',
            );
            setIsListening(false);
            cancelled = true;
          } else if (code === 'audio-capture') {
            consecutiveAudioCaptureErrors += 1;
            setStatusNote(
              'Mic audio unavailable for browser speech recognition (on some mobile browsers, live call audio holds exclusive mic focus).',
            );
            if (consecutiveAudioCaptureErrors >= 3) {
              setIsListening(false);
              cancelled = true;
            }
          } else if (code === 'network') {
            consecutiveNetworkErrors += 1;
            setStatusNote(
              'Browser speech recognition could not reach the speech service (offline or blocked by browser privacy shields).',
            );
            if (consecutiveNetworkErrors >= 4) {
              setIsListening(false);
              cancelled = true;
            }
          } else if (code === 'language-not-supported') {
            setStatusNote(
              `Language ${language} is not supported by this browser's speech engine. Try English (US).`,
            );
            setIsListening(false);
            cancelled = true;
          }
        };

        rec.onend = () => {
          if (cancelled) return;
          setIsListening(false);
          flushInterimAsFinal();

          const elapsed = Date.now() - lastStartedAt;
          if (elapsed < 900) {
            quickEndCount += 1;
          } else {
            quickEndCount = 0;
          }

          if (quickEndCount >= 8) {
            setStatusNote(
              'Browser speech recognition stopped unexpectedly (this device/browser may block simultaneous mic + speech capture).',
            );
            return;
          }

          const delay =
            consecutiveAudioCaptureErrors > 0 || consecutiveNetworkErrors > 0
              ? 1800
              : quickEndCount >= 3
              ? 1200
              : 300;

          restartTimer = window.setTimeout(() => {
            if (!cancelled) startRecognition();
          }, delay);
        };

        recognition = rec;
        rec.start();
        setIsListening(true);
      } catch {
        setIsListening(false);
        restartTimer = window.setTimeout(() => {
          if (!cancelled) startRecognition();
        }, 1200);
      }
    };

    startRecognition();

    return () => {
      cancelled = true;
      setIsListening(false);
      clearTimers();
      flushInterimAsFinal();
      if (recognition) {
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
        try {
          recognition.abort ? recognition.abort() : recognition.stop();
        } catch {
          // Ignore stop race
        }
      }
    };
  }, [active, micOn, language]);

  return {
    speechSupported,
    isListening,
    statusNote,
  };
}
