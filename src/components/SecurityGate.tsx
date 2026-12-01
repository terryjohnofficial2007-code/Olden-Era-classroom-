import React, { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { playMechanicalClick } from '../utils/sound';

interface ChallengePayload {
  challengeId: string;
  nonce: string;
  difficulty: number;
  expiresAt: number;
  sig: string;
}

interface SecurityGateProps {
  onVerified: (verificationToken: string) => void;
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

export const SecurityGate: React.FC<SecurityGateProps> = ({ onVerified }) => {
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
    <div className="min-h-screen bg-[#141715] vintage-grain text-[#F4EFE6] flex flex-col justify-between p-6 sm:p-10">
      <div />

      <main className="max-w-lg w-full mx-auto space-y-6">
        <div className="space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#23201B] border border-[#D4943A]/40 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-[#E8AE58]" />
            </div>
            <span
              className="text-2xl sm:text-3xl font-semibold text-[#F4EFE6] tracking-tight"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Olden era
            </span>
          </div>

          <h1
            className="text-xl sm:text-2xl font-semibold text-[#F4EFE6]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Performing security verification
          </h1>

          <p className="text-sm text-[#B7B0A2] leading-relaxed">
            Olden era uses an automated security check to protect lecture halls against malicious
            bots. This screen confirms you are human before allowing entry.
          </p>
        </div>

        {/* Turnstile-inspired Verification Box */}
        <div className="bg-[#1C211E] border border-[#D4943A]/30 rounded-2xl p-4 sm:p-5 shadow-xl flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {stage === 'checking' || stage === 'submitting' ? (
              <div className="w-8 h-8 rounded-lg bg-[#23201B] border border-[#D4943A]/30 flex items-center justify-center shrink-0">
                <Loader2 className="w-5 h-5 text-[#E8AE58] animate-spin" />
              </div>
            ) : stage === 'verified' ? (
              <div className="w-8 h-8 rounded-lg bg-[#2D7A4D] text-white flex items-center justify-center shrink-0">
                <Check className="w-5 h-5 stroke-[2.5]" />
              </div>
            ) : stage === 'ready' ? (
              <button
                type="button"
                onClick={handleConfirmHuman}
                aria-label="Verify you are human"
                className="w-8 h-8 rounded-lg bg-[#141715] border-2 border-[#D4943A]/70 hover:border-[#E8AE58] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick('on');
                  setRetrySeed((s) => s + 1);
                }}
                aria-label="Retry verification"
                className="w-8 h-8 rounded-lg bg-[#C84B31]/20 border border-[#C84B31]/50 text-[#F28B76] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            )}

            <div className="min-w-0">
              {stage === 'checking' && (
                <div className="text-sm font-medium text-[#F4EFE6]">Verifying...</div>
              )}
              {stage === 'ready' && (
                <button
                  type="button"
                  onClick={handleConfirmHuman}
                  className="text-sm font-medium text-[#F4EFE6] hover:text-[#E8AE58] text-left cursor-pointer"
                >
                  Verify you are human
                </button>
              )}
              {stage === 'submitting' && (
                <div className="text-sm font-medium text-[#F4EFE6]">Confirming pass...</div>
              )}
              {stage === 'verified' && (
                <div className="text-sm font-semibold text-[#82C99E]">Success! Verified</div>
              )}
              {stage === 'error' && (
                <div className="text-xs text-[#F28B76]">
                  {errorMessage ?? 'Verification failed. Tap to retry.'}
                </div>
              )}
            </div>
          </div>

          <div className="text-right shrink-0 space-y-0.5">
            <div className="flex items-center justify-end gap-1.5 text-xs font-semibold text-[#E8AE58]">
              <ShieldCheck className="w-4 h-4" />
              <span>HallGuard</span>
            </div>
            <div className="text-[10px] text-[#B7B0A2]">PoW · E2EE Ready</div>
          </div>
        </div>

        {stage === 'ready' && (
          <p className="text-xs text-[#B7B0A2]">
            Click the verification box above to confirm your browser and continue to the lobby.
          </p>
        )}
      </main>

      <footer className="max-w-lg w-full mx-auto pt-8 border-t border-[#D4943A]/15 text-center text-[11px] text-[#7E786D] space-y-1">
        <div className="font-mono">
          Check ID: {challenge?.challengeId ?? 'initializing'}
        </div>
        <div>Performance &amp; Bot Protection · Olden era Lecture Hall</div>
      </footer>
    </div>
  );
};
