import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Coffee, Copy, HeartHandshake, X } from 'lucide-react';
import { playMechanicalClick } from '../utils/sound';

const MPESA_TILL = (import.meta.env.VITE_MPESA_TILL as string | undefined)?.trim() || '';
const MPESA_PAYBILL = (import.meta.env.VITE_MPESA_PAYBILL as string | undefined)?.trim() || '';
const MPESA_ACCOUNT =
  (import.meta.env.VITE_MPESA_ACCOUNT as string | undefined)?.trim() || 'OldenEra';
const MPESA_PHONE =
  (import.meta.env.VITE_MPESA_PHONE as string | undefined)?.trim() || '0729229867';
const MPESA_NAME = (import.meta.env.VITE_MPESA_NAME as string | undefined)?.trim() || '';

export const BuyMeACoffeeButton: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const hasConfiguredMpesa = Boolean(MPESA_TILL || MPESA_PAYBILL || MPESA_PHONE);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  const closeModal = () => {
    playMechanicalClick('off');
    setOpen(false);
  };

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const modalContent =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="coffee-dialog-title"
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
            onClick={closeModal}
          >
            <div
              className="w-full max-w-md max-h-[88dvh] overflow-y-auto rounded-2xl bg-[var(--academy-surface)] border border-[var(--academy-border)] shadow-2xl text-[var(--academy-ink)] relative"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="sticky top-0 z-10 flex items-start justify-between gap-3 px-6 pt-5 pb-3 bg-[var(--academy-surface)] border-b border-[var(--academy-border-subtle)] rounded-t-2xl">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#4d2817] border border-[#e09f3e]/60 flex items-center justify-center shrink-0">
                    <Coffee className="w-5 h-5 text-[#f2b85c]" />
                  </div>
                  <div className="min-w-0">
                    <h3
                      id="coffee-dialog-title"
                      className="text-lg font-semibold text-[var(--academy-ink)]"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      Enjoying this little project?
                    </h3>
                    <p className="text-xs text-[var(--academy-gold)] font-medium">
                      Free to use · Send Money works everywhere · All amounts accepted
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeModal}
                  aria-label="Close coffee appreciation dialog"
                  title="Close"
                  className="min-w-[36px] min-h-[36px] rounded-xl bg-[var(--academy-recessed)] border border-[var(--academy-border)] text-[var(--academy-ink)] hover:border-[var(--academy-gold)] hover:text-[var(--academy-gold)] inline-flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-6 pt-4 space-y-4">
                <div className="space-y-2 text-sm text-[var(--academy-ink)]/90 leading-relaxed">
                  <p>
                    Built with curiosity, dedication, and a love for useful tools. Enjoying Olden
                    Era is already wonderful support; there&apos;s never any obligation.
                  </p>
                  <p>
                    If you&apos;d like to buy me a coffee,{' '}
                    <strong>M-Pesa Send Money works everywhere</strong> (in Kenya and
                    internationally). Every amount is sincerely appreciated!
                  </p>
                </div>

                <div className="rounded-xl bg-[var(--academy-recessed)] border border-[var(--academy-border-subtle)] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-[0.12em] text-[#4da662]">
                      M-Pesa Send Money · Works Worldwide
                    </span>
                    <HeartHandshake className="w-4 h-4 text-[var(--academy-gold)]" />
                  </div>

                  {hasConfiguredMpesa ? (
                    <div className="space-y-2 text-xs">
                      {MPESA_TILL && (
                        <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--academy-surface)] border border-[var(--academy-border-subtle)]">
                          <div>
                            <div className="text-[var(--academy-ink-muted)]">
                              Buy Goods Till Number
                            </div>
                            <div className="font-mono font-semibold text-sm text-[var(--academy-ink)]">
                              {MPESA_TILL}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleCopy('till', MPESA_TILL)}
                            className="px-2.5 py-1.5 rounded-lg bg-[var(--academy-gold)] text-[var(--academy-gold-contrast)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            {copiedKey === 'till' ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedKey === 'till' ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                      )}

                      {MPESA_PAYBILL && (
                        <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--academy-surface)] border border-[var(--academy-border-subtle)]">
                          <div>
                            <div className="text-[var(--academy-ink-muted)]">
                              Paybill ({MPESA_ACCOUNT})
                            </div>
                            <div className="font-mono font-semibold text-sm text-[var(--academy-ink)]">
                              {MPESA_PAYBILL} · Acc: {MPESA_ACCOUNT}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleCopy('paybill', MPESA_PAYBILL)}
                            className="px-2.5 py-1.5 rounded-lg bg-[var(--academy-gold)] text-[var(--academy-gold-contrast)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            {copiedKey === 'paybill' ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedKey === 'paybill' ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                      )}

                      {MPESA_PHONE && (
                        <>
                          <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--academy-surface)] border border-[var(--academy-border-subtle)]">
                            <div>
                              <div className="text-[var(--academy-ink-muted)]">
                                In Kenya · M-Pesa Send Money
                                {MPESA_NAME ? ` (${MPESA_NAME})` : ''}
                              </div>
                              <div className="font-mono font-semibold text-sm text-[var(--academy-ink)]">
                                {MPESA_PHONE}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleCopy('phone', MPESA_PHONE)}
                              className="px-2.5 py-1.5 rounded-lg bg-[var(--academy-gold)] text-[var(--academy-gold-contrast)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              {copiedKey === 'phone' ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>{copiedKey === 'phone' ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>

                          {(() => {
                            const intlPhone = MPESA_PHONE.startsWith('0')
                              ? `+254 ${MPESA_PHONE.slice(1, 4)} ${MPESA_PHONE.slice(4, 7)} ${MPESA_PHONE.slice(7)}`
                              : MPESA_PHONE;
                            const intlCompact = MPESA_PHONE.startsWith('0')
                              ? `+254${MPESA_PHONE.slice(1)}`
                              : MPESA_PHONE;
                            return (
                              <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--academy-surface)] border border-[var(--academy-border-subtle)]">
                                <div>
                                  <div className="text-[var(--academy-ink-muted)]">
                                    Outside Kenya · International to M-Pesa Wallet
                                  </div>
                                  <div className="font-mono font-semibold text-sm text-[var(--academy-ink)]">
                                    {intlPhone}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => void handleCopy('intl', intlCompact)}
                                  className="px-2.5 py-1.5 rounded-lg bg-[var(--academy-gold)] text-[var(--academy-gold-contrast)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  {copiedKey === 'intl' ? (
                                    <Check className="w-3.5 h-3.5" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                  <span>{copiedKey === 'intl' ? 'Copied' : 'Copy'}</span>
                                </button>
                              </div>
                            );
                          })()}

                          <p className="text-[11px] text-[var(--academy-ink-muted)] leading-relaxed pt-0.5">
                            <strong className="text-[var(--academy-ink)]">
                              From abroad (non-Kenyan supporters):
                            </strong>{' '}
                            Send directly to Kenya Safaricom M-Pesa (
                            <span className="font-mono">+254729229867</span>) using{' '}
                            <strong>Sendwave</strong>, <strong>Remitly</strong>,{' '}
                            <strong>WorldRemit</strong>, <strong>Wise</strong>,{' '}
                            <strong>Western Union</strong>, <strong>MoneyGram</strong>, or{' '}
                            <strong>M-Pesa Global</strong>.
                          </p>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2 text-xs text-[var(--academy-ink-muted)] leading-relaxed">
                      <p className="text-[var(--academy-ink)] font-medium">
                        M-Pesa payment details are ready to be added by the creator:
                      </p>
                      <ul className="space-y-1.5 list-disc pl-4">
                        <li>
                          <strong className="text-[var(--academy-ink)]">
                            Buy Goods Till Number
                          </strong>{' '}
                          (recommended: keeps your personal number private, zero fee for small
                          coffees).
                        </li>
                        <li>
                          <strong className="text-[var(--academy-ink)]">M-Pesa Send Money</strong>{' '}
                          (your Safaricom phone number + recipient display name).
                        </li>
                        <li>
                          <strong className="text-[var(--academy-ink)]">Paybill + Account</strong>{' '}
                          (e.g. Paybill number + Account <span className="font-mono">OldenEra</span>
                          ).
                        </li>
                      </ul>
                    </div>
                  )}
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={closeModal}
                    className="min-h-[40px] px-4 rounded-xl bg-[var(--academy-gold)] hover:bg-[var(--academy-gold-hover)] text-[var(--academy-gold-contrast)] text-xs font-semibold cursor-pointer"
                  >
                    Back to Olden Era
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          playMechanicalClick('on');
          setOpen(true);
        }}
        title="Appreciation token: Buy me a coffee"
        aria-label="Buy me a coffee"
        className="h-[48px] px-5 rounded-[3px] bg-[#FFDD00] hover:bg-[#ffe433] active:brightness-95 border border-[#c7ab00] shadow-[0_1px_2px_rgba(0,0,0,0.2)] text-[#000000] inline-flex items-center justify-center gap-2.5 transition-all cursor-pointer whitespace-nowrap shrink-0"
      >
        <svg
          width="24"
          height="32"
          viewBox="0 0 36 48"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
          className="w-[21px] h-[28px] shrink-0"
        >
          {/* Takeaway cup body */}
          <path
            d="M8.5 16.5L11.2 41.2C11.4 42.9 12.8 44.2 14.5 44.2H22.1C23.8 44.2 25.2 42.9 25.4 41.2L28.1 16.5H8.5Z"
            fill="#FFFFFF"
            stroke="#000000"
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          {/* Subtle lid rim collar */}
          <path
            d="M5.5 12.2C5.3 11.1 6.1 10.2 7.2 10.2H29.4C30.5 10.2 31.3 11.1 31.1 12.2L30.5 15.8C30.4 16.6 29.7 17.1 28.9 17.1H7.7C6.9 17.1 6.2 16.6 6.1 15.8L5.5 12.2Z"
            fill="#FFDD00"
            stroke="#000000"
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          {/* Dome lid top */}
          <path
            d="M9.6 10.2L11.2 5.7C11.6 4.7 12.5 4 13.6 4H23C24.1 4 25 4.7 25.4 5.7L27 10.2H9.6Z"
            fill="#FFFFFF"
            stroke="#000000"
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          {/* Coffee sleeve/inner accent */}
          <path
            d="M9.6 21.8L27 19.6"
            stroke="#000000"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
        <span
          className="text-[28px] leading-none tracking-[0.01em] text-[#000000] translate-y-[1px]"
          style={{ fontFamily: "'Cookie', cursive" }}
        >
          Buy me a coffee
        </span>
      </button>

      {modalContent}
    </>
  );
};
