import React from 'react';

interface OldenEraEmblemProps {
  size?: number;
  className?: string;
}

export const OldenEraEmblem: React.FC<OldenEraEmblemProps> = ({
  size = 64,
  className = '',
}) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Olden Era Academy Crest"
      className={className}
    >
      {/* Outer Octagonal Arch Seal */}
      <polygon
        points="60,6 98,22 114,60 98,98 60,114 22,98 6,60 22,22"
        fill="var(--academy-burgundy-soft)"
        stroke="var(--academy-gold)"
        strokeWidth="2"
      />
      <polygon
        points="60,13 93,27 107,60 93,93 60,107 27,93 13,60 27,27"
        stroke="var(--academy-gold)"
        strokeOpacity="0.45"
        strokeWidth="1"
      />

      {/* Classical University Archway */}
      <path
        d="M36 86V52C36 38.745 46.745 28 60 28C73.255 28 84 38.745 84 52V86"
        stroke="var(--academy-gold)"
        strokeWidth="1.75"
        strokeLinecap="round"
      />

      {/* Constellation / AI Neural Filaments inside the Arch */}
      <line x1="60" y1="36" x2="46" y2="50" stroke="var(--academy-gold)" strokeWidth="1.2" strokeOpacity="0.7" />
      <line x1="60" y1="36" x2="74" y2="50" stroke="var(--academy-gold)" strokeWidth="1.2" strokeOpacity="0.7" />
      <line x1="46" y1="50" x2="60" y2="58" stroke="var(--academy-gold)" strokeWidth="1.2" strokeOpacity="0.7" />
      <line x1="74" y1="50" x2="60" y2="58" stroke="var(--academy-gold)" strokeWidth="1.2" strokeOpacity="0.7" />
      <line x1="60" y1="36" x2="60" y2="58" stroke="var(--academy-gold)" strokeWidth="1.2" strokeOpacity="0.85" />

      <circle cx="60" cy="36" r="3.2" fill="var(--academy-gold)" />
      <circle cx="46" cy="50" r="2.6" fill="var(--academy-gold)" />
      <circle cx="74" cy="50" r="2.6" fill="var(--academy-gold)" />
      <circle cx="60" cy="58" r="3" fill="var(--academy-ink)" stroke="var(--academy-gold)" strokeWidth="1.5" />

      {/* Open Academic Folio */}
      <path
        d="M34 78C42 74 51 74 60 79C69 74 78 74 86 78V90C77 86 68 86 60 91C52 86 43 86 34 90V78Z"
        fill="var(--academy-surface)"
        stroke="var(--academy-gold)"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <line x1="60" y1="79" x2="60" y2="91" stroke="var(--academy-gold)" strokeWidth="1.4" />

      {/* Laurel Sprigs Left & Right */}
      <path
        d="M25 83C21 73 21 60 26 48"
        stroke="var(--academy-gold)"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeOpacity="0.75"
      />
      <path
        d="M95 83C99 73 99 60 94 48"
        stroke="var(--academy-gold)"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeOpacity="0.75"
      />
    </svg>
  );
};
