import React, { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { playMechanicalClick } from '../utils/sound';
import { AskVelvetWidget } from './AskVelvetWidget';
import { ThemeMode, ThemeToggle } from './ThemeToggle';

interface ChallengePayload {
  challengeId: string;
  nonce: string;
  difficulty: number;
  expiresAt: number;
  sig: string;
}

interface SecurityGateProps {
  onVerified: (verificationToken: string) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

function bytesToHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

async function solveProofOfWork(
  challengeId: string,
  nonce: string,
  difficulty: number,
  isCancelled: () => boolean,
): Promise<string | null> {
  const targetPrefix = '0'.repeat(difficulty);
  const encoder = new TextEncoder();
  let counter = 0;

  while (!isCancelled()) {
    const candidate = counter.toString(36);
    const data = encoder.encode(`${challengeId}:${nonce}:${candidate}`);
    const digest = await crypto.subtle.digest('SHA-256', data);
    if (bytesToHex(digest).startsWith(targetPrefix)) {
      return candidate;
    }
    counter += 1;
    if (counter % 350 === 0) {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    }
  }
  return null;
}

export const SecurityGate: React.FC<SecurityGateProps> = ({
  onVerified,
  theme,
  onToggleTheme,
}) => {
  const [stage, setStage] = useState<'checking' | 'ready' | 'submitting' | 'verified' | 'error'>(
    'checking',
  );
  const [challenge, setChallenge] = useState<ChallengePayload | null>(null);
  const [solution, setSolution] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retrySeed, setRetrySeed] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function prepareChallenge() {
      setStage('checking');
      setErrorMessage(null);
      setChallenge(null);
      setSolution(null);

      try {
        const res = await fetch('/api/security/challenge', { method: 'POST' });
        if (!res.ok) {
          throw new Error('Could not initialize security verification.');
        }
        const data = (await res.json()) as ChallengePayload;
        if (cancelled) return;

        const startedAt = Date.now();
        const solved = await solveProofOfWork(
          data.challengeId,
          data.nonce,
          data.difficulty,
          () => cancelled,
        );
        if (cancelled || !solved) return;

        // Keep spinner visible briefly so the check feels deliberate rather than flashing
        const elapsed = Date.now() - startedAt;
        if (elapsed < 450) {
          await new Promise((resolve) => window.setTimeout(resolve, 450 - elapsed));
        }
        if (cancelled) return;

        setChallenge(data);
        setSolution(solved);
        setStage('ready');
      } catch {
        if (cancelled) return;
        setStage('error');
        setErrorMessage('Unable to complete browser security check. Please retry.');
      }
    }

    void prepareChallenge();

    return () => {
      cancelled = true;
    };
  }, [retrySeed]);

  useEffect(() => {
    if (stage !== 'ready' || !challenge) return;
    const msUntilRefresh = Math.max(5000, challenge.expiresAt - Date.now() - 20_000);
    const timer = window.setTimeout(() => {
      setRetrySeed((s) => s + 1);
    }, msUntilRefresh);
    return () => window.clearTimeout(timer);
  }, [stage, challenge]);

  const handleConfirmHuman = useCallback(async () => {
    if (stage !== 'ready' || !challenge || !solution) return;
    playMechanicalClick('on');
    setStage('submitting');
    setErrorMessage(null);

    try {
      const res = await fetch('/api/security/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: challenge.challengeId,
          nonce: challenge.nonce,
          expiresAt: challenge.expiresAt,
          sig: challenge.sig,
          solution,
          humanConfirmed: true,
        }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        verificationToken?: string;
        error?: string;
      };

      if (!res.ok || !data.verificationToken) {
        setStage('error');
        setErrorMessage(data.error ?? 'Verification expired. Please retry.');
        return;
      }

      setStage('verified');
      const token = data.verificationToken;
      window.setTimeout(() => {
        onVerified(token);
      }, 420);
    } catch {
      setStage('error');
      setErrorMessage('Network error during verification. Please retry.');
    }
  }, [stage, challenge, solution, onVerified]);

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col justify-between px-5 py-6 sm:px-8 sm:py-8 lg:px-12 xl:px-16 2xl:px-20 transition-colors">
      <header className="w-full flex items-center justify-between gap-4 pb-6 border-b border-[var(--border-subtle)]">
        <span
          className="text-2xl font-semibold text-[var(--text-primary)] tracking-tight whitespace-nowrap shrink-0"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Olden Era
        </span>
        <ThemeToggle theme={theme} onToggle={onToggleTheme} showLabel />
      </header>

      <main className="w-full py-10 lg:py-14 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 xl:gap-16 items-center">
        <section className="lg:col-span-7 space-y-4">
          <p className="text-sm sm:text-base text-[var(--text-secondary)] leading-relaxed max-w-2xl">
            Before entering the Academy landing hall, confirm this browser session to protect room
            capacity, invitation codes, and scholar privacy.
          </p>
        </section>

        <section className="lg:col-span-5 w-full space-y-4 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl p-5 sm:p-7 shadow-sm">
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-semibold text-[var(--text-primary)]">
              Quick browser check
            </h2>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
              Confirm you’re a person before entering the Academy.
            </p>
          </div>

          <div className="bg-[var(--bg-recessed)] border border-[var(--border-strong)] rounded-xl p-4 sm:p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              {stage === 'checking' || stage === 'submitting' ? (
                <div className="w-7 h-7 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-strong)] flex items-center justify-center shrink-0">
                  <Loader2 className="w-4 h-4 text-[var(--accent-text)] animate-spin" />
                </div>
              ) : stage === 'verified' ? (
                <div className="w-7 h-7 rounded-md bg-[#2D7A4D] text-white flex items-center justify-center shrink-0">
                  <Check className="w-4 h-4 stroke-[2.5]" />
                </div>
              ) : stage === 'ready' ? (
                <button
                  type="button"
                  onClick={handleConfirmHuman}
                  aria-label="Confirm you are human"
                  className="w-7 h-7 rounded-md bg-[var(--bg-input)] border-2 border-[var(--border-hover)] hover:border-[var(--accent)] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    playMechanicalClick('on');
                    setRetrySeed((s) => s + 1);
                  }}
                  aria-label="Retry verification"
                  className="w-7 h-7 rounded-md bg-[var(--danger-soft)] border border-[var(--danger)]/45 text-[var(--danger-text)] flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              )}

              <div className="min-w-0">
                {stage === 'checking' && (
                  <div className="text-sm font-medium text-[var(--text-primary)]">
                    Checking browser…
                  </div>
                )}
                {stage === 'ready' && (
                  <button
                    type="button"
                    onClick={handleConfirmHuman}
                    className="text-sm font-medium text-[var(--text-primary)] hover:text-[var(--accent-text)] text-left cursor-pointer"
                  >
                    I’m human
                  </button>
                )}
                {stage === 'submitting' && (
                  <div className="text-sm font-medium text-[var(--text-primary)]">
                    Opening lobby…
                  </div>
                )}
                {stage === 'verified' && (
                  <div className="text-sm font-medium text-[var(--success-text)]">Verified</div>
                )}
                {stage === 'error' && (
                  <div className="text-xs text-[var(--danger-text)]">
                    {errorMessage ?? 'Verification failed. Tap to retry.'}
                  </div>
                )}
              </div>
            </div>

            <ShieldCheck className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
          </div>

          {stage === 'ready' && (
            <p className="text-xs text-[var(--text-secondary)]">
              Click the box above to enter Olden Era.
            </p>
          )}
        </section>
      </main>

      <footer className="w-full pt-6 pb-14 sm:pb-0 border-t border-[var(--border-subtle)] flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
        <span>Olden Era · Where AI Meets the Art of Learning</span>
      </footer>

      <AskVelvetWidget
        context={{
          view: 'security',
          activeSurface: 'default',
          role: 'student',
          isHost: false,
          isCohost: false,
          isPracticeMode: false,
        }}
      />
    </div>
  );
};
