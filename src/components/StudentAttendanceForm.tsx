import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { playMechanicalClick } from '../utils/sound';
import { AskVelvetWidget } from './AskVelvetWidget';

interface PublicAttendanceMeta {
  id: string;
  roomCode: string;
  classroomName: string;
  title: string;
  lecturerName: string;
  createdAt: number;
  closingTime: number | null;
  status: 'open' | 'closed';
  hasRosterValidation: boolean;
  submissionCount: number;
}

interface StudentAttendanceFormProps {
  sessionId: string;
  onEnterClassroom: (roomCode: string) => void;
}

export const StudentAttendanceForm: React.FC<StudentAttendanceFormProps> = ({
  sessionId,
  onEnterClassroom,
}) => {
  const [meta, setMeta] = useState<PublicAttendanceMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedInfo, setSubmittedInfo] = useState<{
    message: string;
    submittedAt: number;
    fullName: string;
    registrationNumber: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    void (async () => {
      try {
        const res = await fetch(`/api/attendance/sessions/${encodeURIComponent(sessionId)}`);
        const data = (await res.json()) as {
          session?: PublicAttendanceMeta;
          error?: string;
        };
        if (!res.ok || !data.session) {
          throw new Error(data.error || 'Attendance register not found.');
        }
        if (active) setMeta(data.session);
      } catch (err) {
        if (active) {
          setLoadError(
            err instanceof Error ? err.message : 'Unable to load attendance register.',
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [sessionId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meta || submitting) return;
    setSubmitError(null);

    const cleanName = fullName.trim();
    const cleanReg = registrationNumber.trim();
    if (cleanName.length < 2) {
      setSubmitError('Please enter your full name.');
      return;
    }
    if (!cleanReg) {
      setSubmitError('Please enter your student registration number.');
      return;
    }

    setSubmitting(true);
    playMechanicalClick('on');
    try {
      const res = await fetch(`/api/attendance/sessions/${encodeURIComponent(sessionId)}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: cleanName,
          registrationNumber: cleanReg,
          email: email.trim(),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        submittedAt?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not record attendance.');
      }
      setSubmittedInfo({
        message: data.message || 'Your attendance has been recorded successfully.',
        submittedAt: data.submittedAt ?? Date.now(),
        fullName: cleanName,
        registrationNumber: cleanReg,
      });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Attendance submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const deadlinePassed = Boolean(meta?.closingTime && Date.now() > meta.closingTime);
  const isClosed = meta?.status === 'closed' || deadlinePassed;

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center p-4 sm:p-6 lg:px-12">
      <div className="w-full max-w-lg lg:max-w-3xl bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl shadow-2xl overflow-hidden">
        {/* Vintage Burgundy Header */}
        <div className="px-5 py-4 bg-[var(--academy-surface)] text-[var(--academy-ink)] border-b border-[var(--academy-border)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--academy-burgundy)] border border-[var(--academy-gold)]/55 flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-4 h-4 text-[var(--academy-gold)]" />
            </div>
            <div className="min-w-0">
              <h1
                className="text-lg font-semibold leading-tight"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Olden Era · Class Attendance
              </h1>
              <p className="text-[11px] text-[var(--academy-ink-muted)] truncate">
                1970-Classroom Digital Register
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onEnterClassroom(meta?.roomCode || '')}
            className="min-h-[36px] px-3 rounded-lg bg-black/20 border border-white/15 hover:border-[var(--academy-gold)]/60 text-xs font-medium text-[#f6efe0] whitespace-nowrap cursor-pointer shrink-0"
          >
            Enter Main Hall
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          {loading ? (
            <div className="py-10 text-center space-y-2 text-sm text-[var(--text-secondary)]">
              <div className="w-8 h-8 rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin mx-auto" />
              <p>Loading lecture register…</p>
            </div>
          ) : loadError || !meta ? (
            <div className="py-6 text-center space-y-4">
              <AlertCircle className="w-10 h-10 text-[var(--danger-text)] mx-auto" />
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Register Unavailable
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  {loadError || 'This attendance link is invalid or expired.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onEnterClassroom('')}
                className="min-h-[42px] px-4 rounded-xl bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold cursor-pointer"
              >
                Open Olden Era Lobby
              </button>
            </div>
          ) : (
            <>
              {/* Lecture Metadata Card */}
              <div className="rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-base font-semibold text-[var(--text-primary)]">
                      {meta.title}
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] mt-0.5 inline-flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                      <span>
                        {meta.classroomName} · Room{' '}
                        <strong className="font-mono uppercase">{meta.roomCode}</strong>
                      </span>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 ${
                      isClosed
                        ? 'bg-[var(--danger-soft)] text-[var(--danger-text)] border border-[var(--danger)]/40'
                        : 'bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent)]/40'
                    }`}
                  >
                    {isClosed ? 'Closed' : 'Open'}
                  </span>
                </div>

                <div className="pt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                  <span>
                    Lecturer: <strong className="text-[var(--text-primary)]">{meta.lecturerName}</strong>
                  </span>
                  {meta.closingTime && (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                      <span>
                        Closes{' '}
                        {new Date(meta.closingTime).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </span>
                  )}
                </div>

                {meta.hasRosterValidation && (
                  <div className="pt-1 text-[11px] text-[var(--accent-text)] inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>Class roster check enabled: use your official registration number.</span>
                  </div>
                )}
              </div>

              {submittedInfo ? (
                <div className="rounded-xl bg-[var(--bg-elevated)] border border-[var(--accent)]/45 p-5 text-center space-y-4">
                  <CheckCircle2 className="w-11 h-11 text-[var(--accent-text)] mx-auto" />
                  <div className="space-y-1">
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">
                      {submittedInfo.message}
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Recorded for <strong>{submittedInfo.fullName}</strong> (Reg:{' '}
                      <span className="font-mono text-[var(--text-primary)]">
                        {submittedInfo.registrationNumber}
                      </span>
                      ) at{' '}
                      {new Date(submittedInfo.submittedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      .
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onEnterClassroom(meta.roomCode)}
                    className="w-full min-h-[44px] px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>Join or Return to Main Hall ({meta.roomCode})</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              ) : isClosed ? (
                <div className="rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/40 p-4 text-center space-y-2">
                  <Lock className="w-6 h-6 text-[var(--danger-text)] mx-auto" />
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    Attendance Submission Closed
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    This register is no longer accepting submissions. Speak to your lecturer or TA if
                    you need manual verification.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  {submitError && (
                    <div
                      role="alert"
                      className="px-3.5 py-2.5 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/45 text-xs text-[var(--danger-text)] flex items-start gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{submitError}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="att-fullname"
                        className="block text-xs font-semibold text-[var(--text-primary)]"
                      >
                        Full Name <span className="text-[var(--danger-text)]">*</span>
                      </label>
                      <input
                        id="att-fullname"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="e.g., Ada Lovelace"
                        maxLength={80}
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="att-regnum"
                        className="block text-xs font-semibold text-[var(--text-primary)]"
                      >
                        Registration Number <span className="text-[var(--danger-text)]">*</span>
                      </label>
                      <input
                        id="att-regnum"
                        type="text"
                        required
                        value={registrationNumber}
                        onChange={(e) => setRegistrationNumber(e.target.value)}
                        placeholder="e.g., 00412/CS"
                        maxLength={48}
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-sm font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                      />
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        Leading zeros and slashes are preserved verbatim. Duplicate submissions are
                        rejected.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="att-email"
                      className="block text-xs font-semibold text-[var(--text-primary)]"
                    >
                      Email Address <span className="text-[var(--text-muted)]">(Optional)</span>
                    </label>
                    <input
                      id="att-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="scholar@university.edu"
                      maxLength={120}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[46px] px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-contrast)] text-sm font-semibold cursor-pointer"
                  >
                    {submitting ? 'Recording Attendance…' : 'Submit Attendance'}
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>

      <AskVelvetWidget
        context={{
          view: 'attendance_form',
          activeSurface: 'attendance',
          role: 'student',
          isHost: false,
          isCohost: false,
          isPracticeMode: false,
          hallTitle: meta?.classroomName,
        }}
      />
    </div>
  );
};
