import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Compass,
  Mic,
  PenLine,
  Play,
  Shield,
  Video,
  X,
} from 'lucide-react';
import { playMechanicalClick } from '../utils/sound';

interface TeacherOnboardingModalProps {
  open: boolean;
  onClose: () => void;
  micVerified: boolean;
  camOn: boolean;
  onOpenAudioCheck: () => void;
  onOpenVideoQuality: () => void;
  onLaunchPracticeHall: () => void;
}

const CHECKLIST_STORAGE_KEY = 'olden-era-teacher-checklist';

function readChecklist(): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(CHECKLIST_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

export const TeacherOnboardingModal: React.FC<TeacherOnboardingModalProps> = ({
  open,
  onClose,
  micVerified,
  camOn,
  onOpenAudioCheck,
  onOpenVideoQuality,
  onLaunchPracticeHall,
}) => {
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>(readChecklist);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const toggleStep = (id: string) => {
    playMechanicalClick('on');
    setCheckedSteps((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        window.localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const items = [
    {
      id: 'audio',
      title: '1. Verify microphone level & speaker output',
      detail: micVerified
        ? 'Your microphone track is active. Record a 3-second test clip or test speakers to confirm voice clarity.'
        : 'Open Audio Check to verify microphone permissions, speaker test chime, and Echo Cancellation.',
      done: Boolean(checkedSteps.audio),
      actionLabel: 'Open Audio Check',
      icon: Mic,
      onAction: () => {
        onClose();
        onOpenAudioCheck();
      },
    },
    {
      id: 'video',
      title: '2. Choose broadcast quality (480p / 720p / 1080p)',
      detail: camOn
        ? 'Confirm your camera delivers your target dimensions cleanly. Use Original filter for full native resolution.'
        : 'Your camera is off; turn it on or pick Auto/720p under Video Quality settings.',
      done: Boolean(checkedSteps.video),
      actionLabel: 'Check Video Quality',
      icon: Video,
      onAction: () => {
        onClose();
        onOpenVideoQuality();
      },
    },
    {
      id: 'practice',
      title: '3. Rehearse in Solo Practice Main Hall',
      detail:
        'Test Blackboard multi-page drawing, slide presentation, live CC captions, and Ask Velvet privately without inviting students.',
      done: Boolean(checkedSteps.practice),
      actionLabel: 'Enter Practice Hall',
      icon: PenLine,
      onAction: () => {
        onClose();
        onLaunchPracticeHall();
      },
    },
    {
      id: 'moderation',
      title: '4. Review Hall controls & Co-Host readiness',
      detail:
        'Remember: you can lock the hall, enable the waiting room, appoint Teaching Assistants, mute seats, or pause student chat anytime inside People.',
      done: Boolean(checkedSteps.moderation),
      actionLabel: null,
      icon: Shield,
      onAction: undefined,
    },
  ];

  const completedCount = items.filter((item) => item.done).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Educator Preparation & Practice Guide"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg max-h-[90vh] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-header)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Compass className="w-5 h-5 text-[var(--accent-text)]" />
            <div>
              <h2
                className="text-base sm:text-lg font-semibold text-[var(--text-primary)]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Teacher Readiness &amp; Practice
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {completedCount} of {items.length} steps checked
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close educator preparation guide"
            className="min-w-[40px] min-h-[40px] rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto lecture-scroll p-5 space-y-3">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.id}
                className={`p-4 rounded-xl border transition-colors ${
                  item.done
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40'
                    : 'bg-[var(--bg-recessed)] border-[var(--border-subtle)]'
                }`}
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => toggleStep(item.id)}
                    aria-label={item.done ? `Unmark ${item.title}` : `Mark ${item.title} complete`}
                    className="mt-0.5 text-[var(--accent-text)] cursor-pointer shrink-0"
                  >
                    {item.done ? (
                      <CheckCircle2 className="w-5 h-5" />
                    ) : (
                      <Circle className="w-5 h-5 text-[var(--text-muted)]" />
                    )}
                  </button>
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
                      <Icon className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                      <span>{item.title}</span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      {item.detail}
                    </p>
                    {item.actionLabel && item.onAction && (
                      <button
                        type="button"
                        onClick={item.onAction}
                        className="mt-1 min-h-[34px] px-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-semibold text-[var(--accent-text)] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>{item.actionLabel}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-header)] flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => {
              playMechanicalClick('on');
              onClose();
              onLaunchPracticeHall();
            }}
            className="min-h-[42px] px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Launch Practice Main Hall</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
