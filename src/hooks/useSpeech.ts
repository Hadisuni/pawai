'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

// Abstraction over text-to-speech. Implemented today with the browser's free
// built-in Web Speech API; swap the body of `speak` for a fetch to a
// server-side ElevenLabs route later without touching any call site.
// iOS Safari only lets speechSynthesis start from inside a tap. Call this in
// the click handler that leads to a spoken conversation (even if the first
// line is spoken later, after a re-render): an empty, silent utterance
// unlocks speech for the rest of the page's life.
export function primeSpeech() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    window.speechSynthesis.speak(u);
  } catch {
    // Speech is optional; the conversation still works by tapping answers.
  }
}

export function useSpeech() {
  const [speaking, setSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const utterRef = useRef<SpeechSynthesisUtterance | null>(null);
  const voiceRef = useRef<SpeechSynthesisVoice | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const pickVoice = () => {
      const voices = window.speechSynthesis.getVoices();
      voiceRef.current =
        voices.find((v) => /Samantha|Female|Google US English/i.test(v.name) && v.lang.startsWith('en')) ||
        voices.find((v) => v.lang.startsWith('en')) ||
        voices[0] ||
        null;
    };

    pickVoice();
    window.speechSynthesis.addEventListener('voiceschanged', pickVoice);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', pickVoice);
  }, []);

  const cancel = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
  }, []);

  const speak = useCallback((text: string, opts?: { rate?: number; onEnd?: () => void }) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || muted) {
      opts?.onEnd?.();
      return;
    }
    // A new message supersedes whatever is still queued or speaking. Detach
    // the previous utterance's handlers BEFORE cancel(): browsers fire
    // onerror (and sometimes BOTH onerror and onend) for a canceled
    // utterance, which re-ran the previous message's onEnd and double-
    // advanced the conversation — the root cause of the duplicated first
    // question bubble.
    if (utterRef.current) {
      utterRef.current.onstart = null;
      utterRef.current.onend = null;
      utterRef.current.onerror = null;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = opts?.rate ?? 1;
    utter.pitch = 1.02;
    if (voiceRef.current) utter.voice = voiceRef.current;
    // Once-guard: onend and onerror can both fire for one utterance (e.g. a
    // cancel racing its natural end), so onEnd must be single-fire.
    let ended = false;
    let started = false;
    // Watchdogs: when the browser refuses to speak (iOS outside a tap, the
    // silent switch, an in-app browser), it often fires neither onstart nor
    // onend, which used to leave the conversation stuck on "In progress"
    // forever. Move on without sound instead.
    const rate = opts?.rate ?? 1;
    const maxMs = Math.ceil((text.length / 13 / rate) * 1000) + 5000;
    let startTimer: ReturnType<typeof setTimeout> | null = null;
    let endTimer: ReturnType<typeof setTimeout> | null = null;
    const finish = () => {
      if (ended) return;
      ended = true;
      if (startTimer) clearTimeout(startTimer);
      if (endTimer) clearTimeout(endTimer);
      setSpeaking(false);
      opts?.onEnd?.();
    };
    utter.onstart = () => {
      started = true;
      setSpeaking(true);
    };
    utter.onend = finish;
    utter.onerror = finish;
    utterRef.current = utter;
    window.speechSynthesis.speak(utter);
    startTimer = setTimeout(() => {
      if (started || ended) return;
      utter.onstart = null;
      utter.onend = null;
      utter.onerror = null;
      window.speechSynthesis.cancel();
      finish();
    }, 2500);
    endTimer = setTimeout(finish, maxMs);
  }, [muted]);

  const toggleMuted = useCallback(() => {
    setMuted((m) => {
      if (!m) cancel();
      return !m;
    });
  }, [cancel]);

  return { speak, cancel, speaking, muted, toggleMuted };
}
