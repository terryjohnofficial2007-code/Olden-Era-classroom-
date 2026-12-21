import React from 'react';

export const OLDEN_ERA_BADGE_SRC =
  '/assets/aistudio/6ffc27b238266ca00b817d2ed09c0728_5bb7d2df.jpg';

interface OldenEraEmblemProps {
  size?: number;
  className?: string;
}

export const OldenEraEmblem: React.FC<OldenEraEmblemProps> = ({
  size = 64,
  className = '',
}) => {
  return (
    <img
      src={OLDEN_ERA_BADGE_SRC}
      alt="Olden Era badge"
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className={`rounded-full object-cover object-[50%_42%] border border-[var(--academy-gold)]/60 shadow-sm ${className}`}
    />
  );
};
