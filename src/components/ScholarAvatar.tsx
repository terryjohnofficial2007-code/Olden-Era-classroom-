import React, { useEffect, useState } from 'react';
import { sanitizeAvatarDataUrl } from '../utils/avatar';

interface ScholarAvatarProps {
  src?: string | null;
  initials: string;
  alt?: string;
  className?: string;
}

export const ScholarAvatar: React.FC<ScholarAvatarProps> = ({
  src,
  initials,
  alt = '',
  className = 'w-12 h-12 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-strong)] flex items-center justify-center font-semibold text-[var(--text-primary)]',
}) => {
  const safeSrc = sanitizeAvatarDataUrl(src);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [safeSrc]);

  const showImage = Boolean(safeSrc && !imgFailed);

  return (
    <div className={`${className} overflow-hidden relative select-none`}>
      {showImage ? (
        <img
          src={safeSrc!}
          alt={alt}
          draggable={false}
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover block"
        />
      ) : (
        <span>{initials}</span>
      )}
    </div>
  );
};
