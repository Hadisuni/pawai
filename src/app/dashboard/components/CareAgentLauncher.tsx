'use client';

import { useEffect, useRef, useState } from 'react';
import { ConversationProvider, useConversation } from '@elevenlabs/react';
import type { PetInfo } from '@/lib/session';
import { addRecordEntry, type NewRecordEntry, type RecordEntry } from '@/lib/record';

// The Care Agent is a SEPARATE ElevenLabs agent from the public support
// widget: its prompt, first message, and dynamic-variable contract are
// dashboard-specific. Never fall back to the support agent ID — the support
// agent's phone-intake first message makes no sense mid-dashboard, and the
// two agents' data boundaries (public: zero user data; private: pet-only
// context) must stay independent.
const AGENT_ID = process.env.NEXT_PUBLIC_ELEVENLABS_CARE_AGENT_ID;
// Launch gate (spec §6.2 R1): the Care Agent only goes live once the
// ElevenLabs prompt update + dynamic variables are verified with a real
// call. Until then a safe placeholder renders — an agent that pretends to
// know the pet would be fake personalization. Both the flag AND the care
// agent ID must be present.
const CARE_AGENT_LIVE = process.env.NEXT_PUBLIC_CARE_AGENT === '1';

type Summary = Extract<RecordEntry, { type: 'summary' }>;
type NavTarget = 'profile' | 'summary' | 'timeline';
type Msg = { speaker: 'ai' | 'owner'; text: string };

// The agent's prompt uses bracketed voice-delivery tags (e.g. "[warmly]") as
// TTS stage directions — meaningful for speech, meaningless as literal text
// in a written transcript, so strip them before display.
function stripVoiceTags(text: string): string {
  return text.replace(/\[[a-z][a-z\s]*\]/gi, '').replace(/\s{2,}/g, ' ').trim();
}

function entryLabel(e: RecordEntry): string {
  switch (e.type) {
    case 'summary': return `Vet-ready summary — ${e.concern} (${e.tier})`;
    case 'weight': return `Weight: ${e.value} ${e.unit}`;
    case 'vaccination': return `Vaccination: ${e.vaccine}${e.nextDue ? ` (next due ${e.nextDue})` : ''}`;
    case 'medication': return `Medication: ${e.name}${e.dose ? ` — ${e.dose}` : ''}`;
    case 'qol': return `Wellness check-in: ${e.score}/5`;
    case 'note': return e.text;
    case 'reminder': return `Reminder: ${e.title}`;
    default: return 'Record entry';
  }
}

// Data minimization (spec §6.2 R2): ONLY pet-care-relevant fields are passed
// to the agent. Owner name, email, phone, and location must never appear
// here — nothing in this function reads from session.owner.
// Every variable is ALWAYS sent (with a "not provided" fallback): the agent's
// prompt references each one as a {{placeholder}}, and ElevenLabs rejects the
// session if any referenced variable is missing.
const NOT_PROVIDED = 'not provided';

function petVariables(pet: PetInfo, entries: RecordEntry[], latestSummary?: Summary): Record<string, string> {
  const recentTimeline = entries
    .filter((e) => e.type !== 'reminder')
    .slice(0, 5)
    .map((e) => `${e.createdAt.slice(0, 10)}: ${entryLabel(e)}`)
    .join(' | ');

  const upcomingReminders = entries
    .filter((e): e is Extract<RecordEntry, { type: 'reminder' }> => e.type === 'reminder' && !e.done)
    .map((e) => `${e.title} (due ${e.due})`)
    .join(' | ');

  const latestQol = entries.find((e): e is Extract<RecordEntry, { type: 'qol' }> => e.type === 'qol');

  return {
    mode: 'care',
    pet_name: pet.name,
    species: pet.species,
    breed: pet.breed || NOT_PROVIDED,
    age_bucket: pet.ageBucket || pet.age || NOT_PROVIDED,
    sex_neutered: pet.sexNeutered || pet.sex || NOT_PROVIDED,
    weight: pet.weight || NOT_PROVIDED,
    conditions: pet.conditions || NOT_PROVIDED,
    medications: pet.medications || NOT_PROVIDED,
    current_concern: latestSummary?.concern || NOT_PROVIDED,
    previous_summary: latestSummary ? latestSummary.text.slice(0, 600) : NOT_PROVIDED,
    recent_timeline: recentTimeline || NOT_PROVIDED,
    reminders: upcomingReminders || NOT_PROVIDED,
    wellness_signal: latestQol ? `${latestQol.score}/5 on ${latestQol.date}` : NOT_PROVIDED,
  };
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const today = () => new Date().toISOString().slice(0, 10);

// Turns one client-tool call from the Care Agent into a record entry.
// Returns null when a required field is missing, so nothing half-filled is
// written to the pet's record.
function toEntry(kind: string, p: Record<string, unknown>): NewRecordEntry | null {
  switch (kind) {
    case 'weight': {
      const value = str(p.value);
      if (!value) return null;
      return { type: 'weight', value, unit: str(p.unit) || 'kg', date: str(p.date) || today(), notes: str(p.notes) || undefined };
    }
    case 'vaccination': {
      const vaccine = str(p.vaccine);
      if (!vaccine) return null;
      return {
        type: 'vaccination', vaccine, dateGiven: str(p.date_given) || today(),
        nextDue: str(p.next_due) || undefined, vetName: str(p.vet_name) || undefined, notes: str(p.notes) || undefined,
      };
    }
    case 'medication': {
      const name = str(p.name);
      if (!name) return null;
      return {
        type: 'medication', name, dose: str(p.dose) || undefined, frequency: str(p.frequency) || undefined,
        startDate: str(p.start_date) || undefined, notes: str(p.notes) || undefined,
      };
    }
    case 'wellness': {
      const score = Math.round(Number(p.score));
      if (!Number.isFinite(score) || score < 1 || score > 5) return null;
      return { type: 'qol', score, date: today(), notes: str(p.notes) || undefined };
    }
    case 'reminder': {
      const title = str(p.title);
      const due = str(p.due);
      if (!title || !due) return null;
      return { type: 'reminder', title, due, done: false };
    }
    case 'note': {
      const text = str(p.text);
      if (!text) return null;
      return { type: 'note', text: text.slice(0, 2000) };
    }
    default:
      return null;
  }
}

function greetingFor(pet: PetInfo): string {
  return `Hi — I can help with ${pet.name}'s record, symptoms, reminders, or prepare a vet-ready summary. What would you like to do?`;
}

type QuickActionId = 'health' | 'question' | 'profile' | 'summary' | 'timeline';

const QUICK_ACTIONS: ReadonlyArray<{ id: QuickActionId; label: string }> = [
  { id: 'health', label: 'Start health check' },
  { id: 'question', label: 'Ask a care question' },
  { id: 'profile', label: 'Update record' },
  { id: 'summary', label: 'Prepare vet summary' },
  { id: 'timeline', label: 'Review timeline' },
];

interface LauncherProps {
  pet: PetInfo;
  entries: RecordEntry[];
  latestSummary?: Summary;
  onStartHealthCheck: () => void;
  onNavigate: (target: NavTarget) => void;
}

function CareAgentPanel({ pet, entries, latestSummary, onStartHealthCheck, onNavigate, onClose }: LauncherProps & { onClose: () => void }) {
  const [transcript, setTranscript] = useState<Msg[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [callMode, setCallMode] = useState<'text' | 'voice' | null>(null);
  const [draft, setDraft] = useState('');
  const [savedCount, setSavedCount] = useState(0);
  const transcriptRef = useRef<Msg[]>([]);
  const conversationSavedRef = useRef(false);

  // Every update the agent hears is written straight onto the pet's record.
  // The agent calls these client tools (they must also be added to the Care
  // Agent in ElevenLabs with the same names); each one returns a short result
  // the agent can say back, so it never claims a save that didn't happen.
  function saveFromAgent(kind: string) {
    return async (params: unknown) => {
      const entry = toEntry(kind, (params ?? {}) as Record<string, unknown>);
      if (!entry) return 'not saved: a required detail is missing';
      const result = addRecordEntry(entry);
      if (!result.ok) return `not saved: ${result.error}`;
      setSavedCount((n) => n + 1);
      return `saved to ${pet.name}'s record`;
    };
  }

  // When a conversation ends, keep it on the record as a note, so what the
  // owner said is never lost even if the agent didn't call a save tool.
  function saveConversationNote() {
    if (conversationSavedRef.current) return;
    const lines = transcriptRef.current;
    if (!lines.some((m) => m.speaker === 'owner')) return;
    conversationSavedRef.current = true;
    const body = lines.map((m) => `${m.speaker === 'ai' ? 'PAWai' : 'Owner'}: ${m.text}`).join('\n');
    const result = addRecordEntry({
      type: 'note',
      text: `Care Agent conversation, ${today()}:\n${body}`.slice(0, 2000),
    });
    if (result.ok) setSavedCount((n) => n + 1);
  }
  const saveNoteRef = useRef(saveConversationNote);
  useEffect(() => { saveNoteRef.current = saveConversationNote; });

  const conversation = useConversation({
    clientTools: {
      save_weight: saveFromAgent('weight'),
      save_vaccination: saveFromAgent('vaccination'),
      save_medication: saveFromAgent('medication'),
      save_wellness: saveFromAgent('wellness'),
      add_reminder: saveFromAgent('reminder'),
      save_note: saveFromAgent('note'),
    },
    onMessage: (props) => {
      const msg: Msg = { speaker: props.role === 'user' ? 'owner' : 'ai', text: stripVoiceTags(props.message) };
      transcriptRef.current = [...transcriptRef.current, msg];
      setTranscript((t) => [...t, msg]);
    },
    onError: (message) => {
      console.warn('[PAWai] Care Agent error:', message);
      setError("The conversation couldn't continue right now. Please try again in a moment.");
    },
    onDisconnect: (details) => {
      console.warn('[PAWai] Care Agent disconnected:', details);
      saveNoteRef.current();
      setCallMode(null);
      if (details.reason === 'user') return;
      const raw = details.reason === 'error' ? details.message : details.closeReason ?? '';
      setError(
        /quota|credit|limit/i.test(raw)
          ? "PAWai's Care Agent is resting for a moment. Please try again shortly."
          : "The conversation couldn't continue right now. Please try again."
      );
    },
  });

  // Never leave a live connection running once the panel is closed/unmounted.
  const endSessionRef = useRef(conversation.endSession);
  useEffect(() => { endSessionRef.current = conversation.endSession; }, [conversation.endSession]);
  useEffect(() => () => { saveNoteRef.current(); endSessionRef.current(); }, []);

  const connected = conversation.status === 'connected' || conversation.status === 'connecting';
  const live = CARE_AGENT_LIVE && !!AGENT_ID;

  async function startText() {
    setError(null);
    transcriptRef.current = [];
    conversationSavedRef.current = false;
    setTranscript([]);
    if (!live) return;
    setCallMode('text');
    try {
      await conversation.startSession({
        agentId: AGENT_ID,
        connectionType: 'websocket',
        dynamicVariables: petVariables(pet, entries, latestSummary),
        overrides: {
          conversation: { textOnly: true },
        },
      });
    } catch {
      setError('Could not start the text conversation. Please try again.');
      setCallMode(null);
    }
  }

  async function startVoice() {
    setError(null);
    transcriptRef.current = [];
    conversationSavedRef.current = false;
    setTranscript([]);
    if (!live) return;
    setCallMode('voice');
    try {
      const probeStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      probeStream.getTracks().forEach((t) => t.stop());
      await conversation.startSession({
        agentId: AGENT_ID,
        connectionType: 'webrtc',
        dynamicVariables: petVariables(pet, entries, latestSummary),
      });
    } catch {
      setError('Microphone access is needed for the voice conversation.');
      setCallMode(null);
    }
  }

  function endCall() {
    conversation.endSession();
    setCallMode(null);
  }

  function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    conversation.sendUserMessage(text);
    const msg: Msg = { speaker: 'owner', text };
    transcriptRef.current = [...transcriptRef.current, msg];
    setTranscript((t) => [...t, msg]);
    setDraft('');
  }

  // One handler for every quick action, called only from the click event.
  // (Building closures over refs into an array during render tripped
  // react-hooks/refs; a switch on a stable id doesn't.)
  function runQuickAction(id: QuickActionId) {
    switch (id) {
      case 'health':
        onClose();
        onStartHealthCheck();
        break;
      case 'question':
        if (live && !connected) startText();
        break;
      case 'profile':
        onClose();
        onNavigate('profile');
        break;
      case 'summary':
        onClose();
        if (latestSummary) onNavigate('summary');
        else onStartHealthCheck();
        break;
      case 'timeline':
        onClose();
        onNavigate('timeline');
        break;
    }
  }

  return (
    <div
      role="dialog"
      aria-label="PAWai Care Agent"
      style={{
        position: 'fixed', zIndex: 999,
        right: 0, left: 0, bottom: 0, top: 'auto', maxHeight: '85vh',
        margin: '0 auto', maxWidth: 420,
        background: 'var(--bg, #fff)', border: '1px solid var(--border)',
        borderRadius: '18px 18px 0 0',
        boxShadow: '0 -8px 32px rgba(0,0,0,0.25)',
        padding: '20px 20px 24px', overflowY: 'auto',
        display: 'flex', flexDirection: 'column', gap: 14,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h2 style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--tx1)', display: 'flex', alignItems: 'center', gap: 8, margin: 0 }}>
          <span aria-hidden="true">💬</span> PAWai Care Agent
        </h2>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          style={{ background: 'none', border: 'none', color: 'var(--tx3)', fontSize: '1.2rem', cursor: 'pointer', lineHeight: 1 }}
        >
          ✕
        </button>
      </div>

      <p style={{ color: 'var(--tx2)', fontSize: '0.92rem', lineHeight: 1.6, margin: 0 }}>
        {greetingFor(pet)}
      </p>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {QUICK_ACTIONS.map((a) => (
          <button
            key={a.label}
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => runQuickAction(a.id)}
            style={{ textAlign: 'left' }}
          >
            {a.label}
          </button>
        ))}
      </div>

      {live ? (
        <>
          {!connected ? (
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn--pri btn--sm" onClick={startText}>
                💬 Start text chat
              </button>
              <button type="button" className="btn btn--ghost btn--sm" onClick={startVoice}>
                🎙 Start voice call
              </button>
            </div>
          ) : (
            <>
              <div
                aria-live="polite"
                style={{
                  display: 'flex', flexDirection: 'column', gap: 8,
                  maxHeight: 220, overflowY: 'auto',
                  border: '1px solid var(--border)', borderRadius: 'var(--r-sm)',
                  padding: '10px 12px', background: 'rgba(var(--bg-rgb), 0.5)',
                }}
              >
                {transcript.length === 0 ? (
                  <p style={{ color: 'var(--tx3)', fontSize: '0.85rem', margin: 0 }}>
                    {callMode === 'voice'
                      ? (conversation.isSpeaking ? 'PAWai is speaking…' : 'Listening…')
                      : 'Connecting…'}
                  </p>
                ) : (
                  transcript.map((m, i) => (
                    <div key={i} style={{ fontSize: '0.86rem', color: m.speaker === 'ai' ? 'var(--tx1)' : 'var(--tx2)' }}>
                      <strong>{m.speaker === 'ai' ? '🐾 PAWai' : 'You'}:</strong> {m.text}
                    </div>
                  ))
                )}
              </div>
              {callMode === 'text' && (
                <form onSubmit={handleSend} style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder={`Ask about ${pet.name}…`}
                    aria-label="Message"
                    style={{ flex: 1 }}
                  />
                  <button type="submit" className="btn btn--pri btn--sm">Send</button>
                </form>
              )}
              <button type="button" className="btn btn--ghost btn--sm" onClick={endCall}>
                End conversation
              </button>
            </>
          )}
        </>
      ) : (
        <p style={{ color: 'var(--tx3)', fontSize: '0.86rem', lineHeight: 1.6, margin: 0 }}>
          Free-form chat isn&apos;t live yet — it launches once it can genuinely use
          {' '}{pet.name}&apos;s profile. Meanwhile, the quick actions above still work today.
        </p>
      )}

      {savedCount > 0 && (
        <p role="status" style={{ color: 'var(--teal)', fontSize: '0.84rem', margin: 0 }}>
          Saved {savedCount} {savedCount === 1 ? 'update' : 'updates'} to {pet.name}&apos;s record on this device.
        </p>
      )}

      {error && (
        <p className="welcome-form__error" role="alert" style={{ margin: 0, fontSize: '0.82rem' }}>
          {error}
        </p>
      )}

      <p style={{ color: 'var(--tx3)', fontSize: '0.74rem', lineHeight: 1.5, margin: 0 }}>
        PAWai organizes information and never diagnoses — medical decisions belong to
        your veterinarian. Conversations, including the pet profile details you&apos;ve
        added, are processed by ElevenLabs to power PAWai&apos;s voice.
      </p>
    </div>
  );
}

export default function CareAgentLauncher(props: LauncherProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <ConversationProvider>
      <button
        type="button"
        aria-label="Open PAWai Care Agent"
        onClick={() => setOpen((v) => !v)}
        data-mag
        style={{
          position: 'fixed', right: 20, bottom: 20, zIndex: 1000,
          width: 58, height: 58, borderRadius: '50%',
          background: 'var(--teal, #0f766e)', color: '#fff', border: 'none',
          boxShadow: '0 8px 24px rgba(0,0,0,0.22)', cursor: 'pointer',
          fontSize: '1.5rem', display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}
      >
        {open ? '✕' : '💬'}
      </button>

      {open && (
        <>
          <div
            onClick={() => setOpen(false)}
            aria-hidden="true"
            style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.28)', zIndex: 998 }}
          />
          <CareAgentPanel {...props} onClose={() => setOpen(false)} />
        </>
      )}
    </ConversationProvider>
  );
}
