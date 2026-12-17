'use client';

import { useEffect, useRef, useState } from 'react';
import PawAvatar from './care-journey/PawAvatar';
import PriorityBadge from './care-journey/PriorityBadge';
import FindingsPanel from './care-journey/FindingsPanel';
import TimelinePanel from './care-journey/TimelinePanel';
import SummaryCard from './care-journey/SummaryCard';
import SaveRecordCard from './care-journey/SaveRecordCard';
import { useSpeech } from '@/hooks/useSpeech';
import { useListen, matchAnswer, type ListenError } from '@/hooks/useListen';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { loadSession, useSession } from '@/lib/session';
import { addRecordEntry } from '@/lib/record';
import {
  BRANCHES, getBranch, tierFromScore, personalize, DEFAULT_PET, TIER_META,
  type Branch, type Finding, type TimelineEvent, type StepOption, type Tier,
} from '@/lib/careJourney';

type Phase = 'greeting' | 'picker' | 'asking' | 'summary';
type Msg = { speaker: 'ai' | 'owner'; text: string };
type Speed = 1 | 1.5 | 2;

const greetingFor = (petName: string) =>
  `Hi, I'm PAWai. I'll ask a few questions to better understand what's happening with ${petName} before your veterinary visit. This usually takes about three minutes.`;
const pickerQuestionFor = (petName: string) => `First, what's going on with ${petName} today?`;
const TRANSITION_LINE = "Let's walk through another scenario.";

const STEP_DELAY = 3200;
const THINK_DELAY = 1100;
const LOOP_DELAY = 7000;

let uidCounter = 0;
const uid = () => `f${++uidCounter}`;

// Two ways to run this component:
// - driven (a session exists and `demo` is not set): the visitor answers every
//   question themselves, the summary is the destination, and it is saved to
//   the device-local record. No showreel controls, no auto-play.
// - demo (`demo` prop, used on /demo): the self-playing showreel with the
//   default pet. Sessions are ignored entirely so a returning owner watching
//   the demo never sees their own pet auto-answered by a script.
export default function AICareJourney({ autoStart, demo }: { autoStart?: boolean; demo?: boolean } = {}) {
  const reducedMotion = usePrefersReducedMotion();
  const [started, setStarted] = useState(false);
  const [driven, setDriven] = useState(false);
  // `scripted` = the reduced-motion pre-baked transcript (showreel only —
  // driven conversations always run interactively since they need clicks,
  // not animation).
  const [scripted, setScripted] = useState(false);
  const [phase, setPhase] = useState<Phase>('greeting');
  const [branch, setBranch] = useState<Branch | null>(null);
  const [stepIndex, setStepIndex] = useState(-1);
  const [transcript, setTranscript] = useState<Msg[]>([]);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [points, setPoints] = useState(0);
  const [picks, setPicks] = useState<string[]>([]);
  const [awaitingInput, setAwaitingInput] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const session = useSession();
  const activeSession = demo ? null : session;

  const petName = activeSession?.pet.name || DEFAULT_PET;
  const patientLine = activeSession
    ? [
        activeSession.pet.name,
        activeSession.pet.species,
        activeSession.pet.ageBucket || activeSession.pet.age,
        activeSession.pet.sexNeutered || activeSession.pet.sex,
        activeSession.pet.breed,
      ].filter(Boolean).join(' — ')
    : 'Max — Dog — 6 years — Neutered Male';

  const speech = useSpeech();
  const listen = useListen();
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const startedRef = useRef(false);
  const drivenRef = useRef(false);
  const savedSummaryRef = useRef(false);
  // Synchronous mirror of awaitingInput: a double-tap on an answer chip must
  // not register twice (it would double-add points and inflate the urgency
  // tier in the saved summary). State alone is async; the ref is checked and
  // cleared in the same tick.
  const awaitingRef = useRef(false);
  const autoPausedRef = useRef(false);
  const pausedRef = useRef(false);
  const speedRef = useRef<Speed>(1);
  const branchCycleRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<null | (() => void)>(null);

  useEffect(() => { pausedRef.current = paused; }, [paused]);
  useEffect(() => { speedRef.current = speed; }, [speed]);
  useEffect(() => { startedRef.current = started; }, [started]);

  useEffect(() => {
    if (feedRef.current) feedRef.current.scrollTop = feedRef.current.scrollHeight;
  }, [transcript, thinking]);

  function clearAutoTimer() {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
  }

  function cancelPending() {
    clearAutoTimer();
    pendingRef.current = null;
  }

  function scheduleAutoAdvance(fn: () => void, delay = STEP_DELAY) {
    clearAutoTimer();
    pendingRef.current = fn;
    if (pausedRef.current) return;
    timerRef.current = setTimeout(() => {
      pendingRef.current = null;
      fn();
    }, delay / speedRef.current);
  }

  function togglePause() {
    setPaused((p) => {
      const next = !p;
      pausedRef.current = next;
      if (!next && pendingRef.current) {
        const fn = pendingRef.current;
        timerRef.current = setTimeout(() => { pendingRef.current = null; fn(); }, 400);
      } else {
        clearAutoTimer();
      }
      return next;
    });
  }

  function cycleSpeed() {
    setSpeed((s) => (s === 1 ? 1.5 : s === 1.5 ? 2 : 1));
  }

  function appendAI(text: string, onEnd?: () => void) {
    const finalText = personalize(text, petName);
    setTranscript((t) => [...t, { speaker: 'ai', text: finalText }]);
    speech.speak(finalText, { rate: speed === 2 ? 1.3 : speed === 1.5 ? 1.15 : 1, onEnd });
  }

  function appendOwner(text: string) {
    setTranscript((t) => [...t, { speaker: 'owner', text: personalize(text, petName) }]);
  }

  function startGreeting() {
    cancelPending();
    savedSummaryRef.current = false;
    awaitingRef.current = false;
    setSaveFailed(false);
    setPhase('greeting');
    setTranscript([]);
    setFindings([]);
    setTimeline([]);
    setPoints(0);
    setPicks([]);
    setBranch(null);
    setStepIndex(-1);
    setAwaitingInput(false);
    setThinking(false);
    appendAI(greetingFor(petName), () => scheduleAutoAdvance(startPicker, 600));
  }

  function startPicker() {
    setPhase('picker');
    appendAI(pickerQuestionFor(petName), () => {
      setAwaitingInput(true);
      awaitingRef.current = true;
      if (drivenRef.current) return; // wait for the visitor's real answer
      scheduleAutoAdvance(() => {
        const b = BRANCHES[branchCycleRef.current % BRANCHES.length];
        handlePickBranch(b);
      });
    });
  }

  function handlePickBranch(b: Branch) {
    if (!awaitingRef.current) return;
    awaitingRef.current = false;
    cancelPending();
    branchCycleRef.current += 1;
    setAwaitingInput(false);
    setBranch(b);
    appendOwner(b.patientLine);
    setVoiceNote(null);
    setPhase('asking');
    setStepIndex(-1);
    appendAI(b.intro, () => scheduleAutoAdvance(() => goToStep(b, 0), 900));
  }

  function goToStep(b: Branch, idx: number) {
    setThinking(false);
    setStepIndex(idx);
    const step = b.steps[idx];
    appendAI(step.question, () => {
      setAwaitingInput(true);
      awaitingRef.current = true;
      if (drivenRef.current) return; // wait for the visitor's real answer
      scheduleAutoAdvance(() => {
        const opt = step.options[Math.floor(Math.random() * step.options.length)];
        handleChoose(b, idx, opt);
      });
    });
  }

  function handleChoose(b: Branch, idx: number, opt: StepOption) {
    if (!awaitingRef.current) return;
    awaitingRef.current = false;
    cancelPending();
    setAwaitingInput(false);
    appendOwner(opt.label);
    setVoiceNote(null);
    setPicks((p) => { const next = [...p]; next[idx] = opt.label; return next; });
    setPoints((pt) => pt + opt.points);
    if (opt.finding) setFindings((f) => [...f, { id: uid(), ...opt.finding! }]);
    if (opt.timeline) setTimeline((tl) => [...tl, { id: uid(), ...opt.timeline! }]);
    setThinking(true);

    const next = idx + 1;
    if (next < b.steps.length) {
      scheduleAutoAdvance(() => goToStep(b, next), THINK_DELAY);
    } else {
      scheduleAutoAdvance(finishBranch, THINK_DELAY);
    }
  }

  function finishBranch() {
    setThinking(false);
    setPhase('summary');
    // Driven conversations end at the summary — it's the destination, not a
    // scene transition. Only the self-playing demo loops to the next scenario.
    if (!drivenRef.current) scheduleAutoAdvance(loopToNextBranch, LOOP_DELAY);
  }

  function loopToNextBranch() {
    setPhase('picker');
    setTranscript([]);
    setFindings([]);
    setTimeline([]);
    setPoints(0);
    setPicks([]);
    setBranch(null);
    setStepIndex(-1);
    appendAI(TRANSITION_LINE, () => {
      scheduleAutoAdvance(() => {
        const b = BRANCHES[branchCycleRef.current % BRANCHES.length];
        handlePickBranch(b);
      }, 900);
    });
  }

  // Answer by voice: one tap opens the mic for one phrase, which is matched
  // to the answers on screen. Nothing is guessed: an unclear phrase asks the
  // owner to tap instead, because the answer goes into the pet's record.
  async function handleVoiceAnswer() {
    if (!awaitingRef.current) return;
    setVoiceNote(null);
    speech.cancel();
    const onPicker = phase === 'picker';
    const labels = onPicker
      ? BRANCHES.map((b) => b.label)
      : branch && stepIndex >= 0 ? branch.steps[stepIndex].options.map((o) => o.label) : [];
    if (!labels.length) return;
    try {
      const heard = await listen.listenOnce();
      const i = matchAnswer(heard, labels);
      if (i < 0) {
        setVoiceNote(`I heard "${heard.split(' | ')[0]}". Tap the answer that fits best.`);
        return;
      }
      if (onPicker) handlePickBranch(BRANCHES[i]);
      else if (branch) handleChoose(branch, stepIndex, branch.steps[stepIndex].options[i]);
    } catch (err) {
      const e = err as ListenError;
      setVoiceNote(
        e === 'denied'
          ? 'Microphone access is off for this site. You can still tap an answer.'
          : e === 'no-speech'
            ? "I didn't hear anything. Tap the mic and try again, or tap an answer."
            : "Voice answers aren't working in this browser right now. Tap an answer instead.",
      );
    }
  }

  function handleReplay() {
    cancelPending();
    speech.cancel();
    branchCycleRef.current = 0;
    setPaused(false);
    pausedRef.current = false;
    startGreeting();
  }

  function handleStart() {
    if (startedRef.current) return;
    const s = demo ? null : loadSession();
    drivenRef.current = !!s;
    setDriven(!!s);
    setStarted(true);
    startedRef.current = true;
    startGreeting();
  }

  useEffect(() => {
    const loadedSession = demo ? null : loadSession();
    const activePetName = loadedSession?.pet.name || DEFAULT_PET;

    if (reducedMotion && !loadedSession) {
      // Reduced-motion showreel: a pre-baked transcript instead of the
      // animated auto-play. Driven conversations never take this path — they
      // are click-driven and must never fabricate answers into a record.
      // `reducedMotion` only resolves to its real value after hydration (the
      // SSR snapshot is always `false`), so reacting to it here, once, on
      // mount is the correct place for this setup.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setScripted(true);
      setStarted(true);
      const b = getBranch('vomiting')!;
      setBranch(b);
      setPhase('summary');
      setTranscript([
        { speaker: 'owner', text: personalize(b.patientLine, activePetName) },
        { speaker: 'ai', text: personalize(b.intro, activePetName) },
        ...b.steps.flatMap((s) => [{ speaker: 'ai' as const, text: personalize(s.question, activePetName) }, { speaker: 'owner' as const, text: s.options[0].label }]),
      ]);
      const allFindings: Finding[] = [];
      const allTimeline: TimelineEvent[] = [];
      let pts = 0;
      const allPicks: string[] = [];
      b.steps.forEach((s) => {
        const opt = s.options[0];
        allPicks.push(opt.label);
        pts += opt.points;
        if (opt.finding) allFindings.push({ id: uid(), ...opt.finding });
        if (opt.timeline) allTimeline.push({ id: uid(), ...opt.timeline });
      });
      setFindings(allFindings);
      setTimeline(allTimeline);
      setPoints(pts);
      setPicks(allPicks);
      return;
    }

    if (autoStart) handleStart();

    function onVisibilityChange() {
      if (document.hidden) {
        if (!pausedRef.current) {
          autoPausedRef.current = true;
          pausedRef.current = true;
          setPaused(true);
          clearAutoTimer();
          speech.cancel();
        }
      } else if (autoPausedRef.current) {
        autoPausedRef.current = false;
        pausedRef.current = false;
        setPaused(false);
        if (pendingRef.current) {
          const fn = pendingRef.current;
          timerRef.current = setTimeout(() => { pendingRef.current = null; fn(); }, 400);
        }
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      cancelPending();
      speech.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tier: Tier = branch ? tierFromScore(points, branch.minTier) : 'routine';

  // Plain-text mirror of the on-screen SummaryCard. Saved to the device
  // record and sent in the intake `message` field so the confirmation email
  // contains the actual summary.
  const summaryText = branch
    ? [
        `Vet-Ready Summary — ${TIER_META[tier].label}`,
        `Patient: ${patientLine}`,
        `Presenting complaint: ${branch.summary.complaint}`,
        'History:',
        ...branch.summary.historyTemplate(picks).map((l) => `• ${l}`),
        `Recommended action: ${personalize(branch.summary.action(tier), petName)}`,
        '',
        'PAWai organizes information. PAWai does not diagnose. Final medical decisions are always made by licensed veterinarians.',
      ].join('\n')
    : '';

  // Driven conversations save their summary to the device-local record the
  // moment it appears — the record is the product surface, not the email.
  useEffect(() => {
    if (phase === 'summary' && drivenRef.current && branch && summaryText && !savedSummaryRef.current) {
      savedSummaryRef.current = true;
      const result = addRecordEntry({ type: 'summary', concern: branch.label, tier: TIER_META[tier].label, text: summaryText });
      // Never claim "saved" when storage failed — surface it instead.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (!result.ok) setSaveFailed(true);
    }
  }, [phase, branch, summaryText, tier]);

  return (
    <div className="cj">
      <div className="cj__grid" ref={stageRef} data-r>
        <div className="cj__call">
          <div className="callcard">
            <div className="callcard__top">
              <span className="callcard__title">{driven ? 'Guided health check' : 'PAWai AI Assistant'}</span>
            </div>
            <div className={`callcard__stage${!started ? ' is-idle' : ''}`}>
              <PawAvatar speaking={speech.speaking} listening={awaitingInput} />
              {!started && !scripted && (
                <button type="button" className="callcard__start" onClick={handleStart} data-mag>
                  ▶ Start the Conversation
                </button>
              )}
            </div>
            <div className="callcard__status">
              <span className="callcard__status-dot" aria-hidden="true" />
              {!started ? 'Tap to begin' : phase === 'summary' ? 'Wrapping up' : awaitingInput ? 'Your turn' : thinking ? 'Thinking…' : 'In progress'}
            </div>
            <div className="callcard__controls">
              <button
                type="button"
                className="callcard__ctrl"
                onClick={speech.toggleMuted}
                aria-label={speech.muted ? 'Unmute PAWai voice' : 'Mute PAWai voice'}
                data-mag
              >
                {speech.muted ? '🔇' : '🔊'}
              </button>
              {driven && listen.supported && (
                <button
                  type="button"
                  className={`callcard__ctrl${listen.listening ? ' callcard__ctrl--on' : ''}`}
                  onClick={listen.listening ? listen.stop : handleVoiceAnswer}
                  disabled={!awaitingInput && !listen.listening}
                  aria-label={listen.listening ? 'Stop listening' : 'Answer by voice'}
                  aria-pressed={listen.listening}
                >
                  🎙
                </button>
              )}
              <button
                type="button"
                className="callcard__ctrl callcard__ctrl--end"
                onClick={handleReplay}
                aria-label="Restart the conversation"
                data-mag
              >
                ↻
              </button>
            </div>
          </div>
        </div>

        <div className="cj__convo">
          <div className="convo">
            <div className="convo__hd">Conversation</div>
            <div className="convo__feed" ref={feedRef} aria-live="polite">
              {transcript.map((m, i) => (
                <div key={i} className={`ch ${m.speaker === 'ai' ? 'ch--ai' : 'ch--me'}`}>
                  {m.speaker === 'ai' && <div className="ch__tag">🐾 PAWai</div>}
                  {m.text}
                </div>
              ))}
              {thinking && (
                <div className="demo__scan">
                  <span className="demo__scan-dot" aria-hidden="true" />
                  PAWai is thinking…
                </div>
              )}
              {!started && !scripted && (
                <p className="convo__empty">Tap &ldquo;Start the Conversation&rdquo; to begin.</p>
              )}
            </div>

            {driven && awaitingInput && (listen.listening || voiceNote) && (
              <p className="convo__empty" role="status" style={{ marginTop: 8 }}>
                {listen.listening ? 'Listening… say your answer.' : voiceNote}
              </p>
            )}

            {!scripted && phase === 'picker' && awaitingInput && (
              <div className="convo__choices" role="group" aria-label={pickerQuestionFor(petName)}>
                {BRANCHES.map((b) => (
                  <button key={b.id} type="button" className="chip-btn" onClick={() => handlePickBranch(b)} data-mag>
                    <span aria-hidden="true">{b.icon}</span> {b.label}
                  </button>
                ))}
              </div>
            )}

            {!scripted && phase === 'asking' && awaitingInput && branch && stepIndex >= 0 && (
              <div className="convo__choices" role="group" aria-label={branch.steps[stepIndex].question}>
                {branch.steps[stepIndex].options.map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    className="chip-btn"
                    onClick={() => handleChoose(branch, stepIndex, opt)}
                    data-mag
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="cj__side">
          {branch && <PriorityBadge tier={tier} />}
          <FindingsPanel findings={findings} active={phase === 'asking'} />
          <TimelinePanel events={timeline} />
          {phase === 'summary' && branch && <SummaryCard branch={branch} picks={picks} tier={tier} patientLine={patientLine} petName={petName} />}
          {phase === 'summary' && saveFailed && (
            <p className="welcome-form__error" role="alert" style={{ margin: '10px 0 0' }}>
              This summary couldn&apos;t be saved to this device (storage is full or unavailable) —
              email yourself a copy below so it isn&apos;t lost.
            </p>
          )}
          {phase === 'summary' && branch && driven && activeSession && (
            <SaveRecordCard pet={activeSession.pet} concern={branch.label} summaryText={summaryText} />
          )}
        </div>
      </div>

      {/* Showreel controls exist for the self-playing demo only — a real
          guided check must feel like a tool, not a video player. */}
      {!scripted && started && !driven && (
        <div className="intake-controls">
          <button type="button" className="btn btn--ghost btn--sm" data-mag onClick={togglePause} aria-label={paused ? 'Resume demo' : 'Pause demo'}>
            {paused ? '▶ Resume' : '⏸ Pause'}
          </button>
          <button type="button" className="btn btn--ghost btn--sm" data-mag onClick={handleReplay} aria-label="Replay from the start">
            ↻ Replay
          </button>
          <button type="button" className="btn btn--ghost btn--sm" data-mag onClick={cycleSpeed} aria-label="Change playback speed">
            {speed}x
          </button>
        </div>
      )}
    </div>
  );
}
