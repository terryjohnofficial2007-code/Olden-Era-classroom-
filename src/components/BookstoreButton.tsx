import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, ExternalLink, Library, X } from 'lucide-react';
import { classifyLink, LinkClassification } from '../utils/links';
import { playMechanicalClick } from '../utils/sound';
import { ExternalLinkModal } from './ExternalLinkModal';

interface BookstoreEntry {
  name: string;
  url: string;
  description: string;
}

const BOOKSTORE_ENTRIES: BookstoreEntry[] = [
  {
    name: 'OceanofPDF',
    url: 'https://oceanofpdf.com/',
    description: 'Browse and read downloadable books and study resources online.',
  },
  {
    name: "Anna's Archive",
    url: 'https://annas-archive.gl/',
    description: 'Search across open online book collections, papers, and archives.',
  },
];

interface BookstoreModalProps {
  open: boolean;
  onClose: () => void;
}

export const BookstoreModal: React.FC<BookstoreModalProps> = ({ open, onClose }) => {
  const [confirmLink, setConfirmLink] = useState<LinkClassification | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmLink(null);
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (confirmLink) {
        setConfirmLink(null);
      } else {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, confirmLink, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const handleOpenExternal = (url: string) => {
    playMechanicalClick('on');
    const classified = classifyLink(url);
    if (classified.kind === 'external' && classified.safeHref) {
      setConfirmLink(classified);
    }
  };

  const handleClose = () => {
    playMechanicalClick('off');
    setConfirmLink(null);
    onClose();
  };

  return createPortal(
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="bookstore-modal-title"
        onClick={(e) => {
          if (e.target === e.currentTarget && !confirmLink) {
            handleClose();
          }
        }}
        className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      >
        <div className="w-full max-w-[440px] rounded-2xl border border-[#223e5c] bg-gradient-to-b from-[#0e2033] to-[#0a1826] shadow-2xl overflow-hidden text-white">
          {/* Header */}
          <div className="px-5 py-4 border-b border-[#1c334c] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#12304b] border border-[#23547d] flex items-center justify-center text-[#38bdf8] shrink-0">
                <Library className="w-5 h-5" />
              </div>
              <h2
                id="bookstore-modal-title"
                className="text-[19px] font-semibold tracking-tight text-white truncate"
              >
                Bookstore
              </h2>
            </div>

            <button
              type="button"
              onClick={handleClose}
              aria-label="Close bookstore"
              className="w-9 h-9 rounded-lg text-[#9cb3c9] hover:text-white hover:bg-white/10 inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body */}
          <div className="p-5 space-y-4">
            <p className="text-[13.5px] leading-relaxed text-[#d4e0ec]">
              To assist those who may require to read online books, consider clicking the links
              below. These are external online libraries:
            </p>

            <div className="space-y-3.5">
              {BOOKSTORE_ENTRIES.map((entry) => (
                <div
                  key={entry.name}
                  className="rounded-xl border border-[#214c70] bg-[#0b1c2d]/90 p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <BookOpen className="w-4 h-4 text-[#38bdf8] shrink-0" />
                      <span className="text-[15px] font-semibold text-white truncate">
                        {entry.name}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleOpenExternal(entry.url)}
                      className="px-3.5 py-1.5 rounded-lg bg-[#1d8fcb] hover:bg-[#23a0df] border border-[#4db8ef]/40 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer shrink-0"
                    >
                      <span>Visit</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleOpenExternal(entry.url)}
                    className="block text-left font-mono text-[13.5px] text-[#5ec7f2] hover:text-[#8fd9f8] hover:underline break-all cursor-pointer"
                  >
                    {entry.url}
                  </button>

                  <p className="text-[12.5px] leading-snug text-[#a5b9cd]">{entry.description}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Footer */}
          <div className="px-5 py-3.5 border-t border-[#1c334c] bg-[#091522]/85 flex justify-end">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-1.5 rounded-lg bg-[#1e3145] hover:bg-[#283f57] border border-[#324a63] text-white text-[13px] font-medium transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>

      {confirmLink && (
        <div className="relative z-[70]">
          <ExternalLinkModal
            link={confirmLink}
            onCancel={() => setConfirmLink(null)}
          />
        </div>
      )}
    </>,
    document.body,
  );
};

export type BookstoreButtonVariant = 'academy' | 'lobby' | 'classroom' | 'mobile-tool';

interface BookstoreButtonProps {
  variant?: BookstoreButtonVariant;
  onOpen?: () => void;
}

export const BookstoreButton: React.FC<BookstoreButtonProps> = ({
  variant = 'academy',
  onOpen,
}) => {
  const [open, setOpen] = useState(false);

  const handleClick = () => {
    playMechanicalClick('on');
    if (onOpen) {
      onOpen();
    } else {
      setOpen(true);
    }
  };

  let buttonClass: string;
  let iconClass: string;
  let labelClass: string;

  switch (variant) {
    case 'lobby':
      buttonClass =
        'min-h-[38px] px-2.5 sm:px-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors';
      iconClass = 'w-3.5 h-3.5 text-[var(--accent-text)] shrink-0';
      labelClass = 'hidden sm:inline';
      break;
    case 'classroom':
      buttonClass =
        'min-h-[40px] px-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors';
      iconClass = 'w-3.5 h-3.5 text-[var(--accent-text)] shrink-0';
      labelClass = 'hidden md:inline';
      break;
    case 'mobile-tool':
      buttonClass =
        'min-h-[42px] px-2.5 rounded-xl bg-[var(--bg-recessed)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer';
      iconClass = 'w-4 h-4 text-[var(--accent-text)] shrink-0';
      labelClass = 'truncate';
      break;
    case 'academy':
    default:
      buttonClass =
        'min-h-[38px] px-2.5 sm:px-3 rounded-xl bg-[var(--academy-surface)] border border-[var(--academy-border)] hover:border-[var(--academy-gold)] text-xs font-medium text-[var(--academy-ink)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors';
      iconClass = 'w-3.5 h-3.5 text-[var(--academy-gold)] shrink-0';
      labelClass = 'hidden sm:inline';
      break;
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title="Open Bookstore (external online libraries)"
        aria-label="Open Bookstore"
        className={buttonClass}
      >
        <Library className={iconClass} />
        <span className={labelClass}>Bookstore</span>
      </button>

      {!onOpen && <BookstoreModal open={open} onClose={() => setOpen(false)} />}
    </>
  );
};
