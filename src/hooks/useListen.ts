'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

// Free, on-device speech-to-text through the browser's Web Speech API
// (webkitSpeechRecognition on Safari/iOS and Chrome). Used to let an owner
// answer the guided health check out loud. Each listen must start from a tap:
// browsers only open the microphone after a user gesture.

type RecognitionResultEvent = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type RecognitionErrorEvent = { error?: string };
interface Recognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((e: RecognitionResultEvent) => void) | null;
  onerror: ((e: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type RecognitionCtor = new () => Recognition;

function getCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export type ListenError = 'denied' | 'no-speech' | 'failed';

export function useListen() {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const recRef = useRef<Recognition | null>(null);

  useEffect(() => {
    // Feature detection can only run in the browser, after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupported(!!getCtor());
    return () => recRef.current?.abort();
  }, []);

  const stop = useCallback(() => {
    recRef.current?.stop();
  }, []);

  /** Listens for one phrase. Resolves with what was heard, or rejects with a ListenError. */
  const listenOnce = useCallback((lang = 'en-US'): Promise<string> => {
    const Ctor = getCtor();
    if (!Ctor) return Promise.reject<string>('failed' as ListenError);
    recRef.current?.abort();
    return new Promise<string>((resolve, reject) => {
      const rec = new Ctor();
      rec.lang = lang;
      rec.interimResults = false;
      rec.maxAlternatives = 3;
      rec.continuous = false;
      let heard = '';
      let failed: ListenError | null = null;
      rec.onresult = (e) => {
        const alts = e.results[0];
        heard = Array.from({ length: alts.length }, (_, i) => alts[i].transcript).join(' | ');
      };
      rec.onerror = (e) => {
        failed = e.error === 'not-allowed' || e.error === 'service-not-allowed'
          ? 'denied'
          : e.error === 'no-speech' ? 'no-speech' : 'failed';
      };
      rec.onend = () => {
        setListening(false);
        recRef.current = null;
        if (heard) resolve(heard);
        else reject(failed ?? 'no-speech');
      };
      recRef.current = rec;
      setListening(true);
      try {
        rec.start();
      } catch {
        setListening(false);
        recRef.current = null;
        reject('failed');
      }
    });
  }, []);

  return { supported, listening, listenOnce, stop };
}

const STOP = new Set(['a', 'an', 'the', 'i', 'he', 'she', 'it', 'is', 'was', 'of', 'to', 'and', 'my', 'that', 'this', 'just', 'some', 'too', 'now', 'or', 'with', 'about', 'than', 'usual', 'seems', 'right']);

function words(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Picks the answer whose words best match what the owner said. Returns -1
 * when nothing matches clearly, so the owner is asked to tap instead of the
 * check guessing an answer that goes into their pet's record.
 */
export function matchAnswer(heard: string, labels: string[]): number {
  const said = new Set(words(heard));
  let best = -1;
  let bestScore = 0;
  let tie = false;
  labels.forEach((label, i) => {
    const toks = words(label);
    const key = toks.filter((t) => !STOP.has(t));
    const use = key.length ? key : toks;
    if (!use.length) return;
    const hit = use.filter((t) => said.has(t)).length;
    // "no" / "not" decide meaning, so a label that needs one and wasn't said loses.
    const negNeeded = toks.some((t) => t === 'no' || t === 'not' || t === 'none' || t === 'nothing');
    const negSaid = ['no', 'not', 'none', 'nothing', 'nope'].some((t) => said.has(t));
    let score = hit / use.length;
    if (negNeeded && !negSaid) score *= 0.4;
    if (!negNeeded && negSaid && toks.includes('yes') === false && hit === 0) score = 0;
    if (score > bestScore) {
      bestScore = score;
      best = i;
      tie = false;
    } else if (score === bestScore && score > 0) {
      tie = true;
    }
  });
  return bestScore > 0 && !tie ? best : -1;
}
