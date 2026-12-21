import React, { useMemo } from 'react';
import { ExternalLink, ShieldOff } from 'lucide-react';
import { LinkClassification, tokenizeMessageLinks } from '../utils/links';

interface RichMessageTextProps {
  text: string;
  mine?: boolean;
  onSelectLink: (link: LinkClassification) => void;
}

export const RichMessageText: React.FC<RichMessageTextProps> = ({
  text,
  mine = false,
  onSelectLink,
}) => {
  const tokens = useMemo(() => tokenizeMessageLinks(text), [text]);

  return (
    <span className="whitespace-pre-wrap break-words">
      {tokens.map((token, idx) => {
        if (token.type === 'text') {
          return <React.Fragment key={idx}>{token.value}</React.Fragment>;
        }

        const cls = token.classification;
        if (cls.kind === 'blocked') {
          return (
            <span
              key={idx}
              title={cls.reason ?? 'Blocked unsafe link'}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-mono line-through opacity-75 ${
                mine
                  ? 'bg-black/20 text-[var(--accent-contrast)]'
                  : 'bg-[var(--danger-soft)] text-[var(--danger-text)] border border-[var(--danger)]/35'
              }`}
            >
              <ShieldOff className="w-3 h-3 shrink-0" />
              <span>[blocked link]</span>
            </span>
          );
        }

        return (
          <button
            key={idx}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectLink(cls);
            }}
            className={`inline underline underline-offset-2 decoration-1 font-medium text-left break-all cursor-pointer ${
              mine
                ? 'text-[var(--accent-contrast)] hover:opacity-80'
                : 'text-[var(--accent-text)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span>{token.value}</span>
            {cls.kind === 'external' && (
              <ExternalLink
                aria-hidden="true"
                className="inline-block w-3 h-3 ml-1 -mt-0.5 opacity-80"
              />
            )}
          </button>
        );
      })}
    </span>
  );
};
