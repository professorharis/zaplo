import React from 'react';
import Image from 'next/image';

// Brand logo: uses /public/logo.png everywhere.
const LOGO_SRC = '/logo.png';

export function ZaploLogo({
  className = 'w-14 h-14',
  variant = 'blue',
}: {
  className?: string;
  variant?: 'blue' | 'white';
}) {
  const white = variant === 'white';

  return (
    <span
      className={`${className} relative inline-block flex-shrink-0 select-none pointer-events-none ${
        white ? 'rounded-[28%] bg-white p-[8%]' : ''
      }`}
    >
      <Image
        src={LOGO_SRC}
        alt="Zaplo"
        fill
        sizes="(max-width: 640px) 56px, 72px"
        className="object-contain"
        draggable={false}
      />
    </span>
  );
}

// Hero logo with a soft aura and a gentle floating pulse.
export function ZaploHeroIcon({
  className = 'w-12 h-12 sm:w-14 sm:h-14',
}: {
  className?: string;
}) {
  return (
    <div
      className={`relative inline-flex items-center justify-center flex-shrink-0 select-none pointer-events-none ${className}`}
    >
      <style>{`
        @keyframes zaploLogoFloat {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.035); }
        }
        @keyframes zaploLogoHalo {
          0%, 100% { opacity: 0.45; transform: scale(0.98); }
          50% { opacity: 0.8; transform: scale(1.06); }
        }
        .zaplo-logo-core { animation: zaploLogoFloat 3.6s ease-in-out infinite; }
        .zaplo-logo-halo { animation: zaploLogoHalo 3.6s ease-in-out infinite; }
      `}</style>

      <span
        aria-hidden
        className="zaplo-logo-halo absolute inset-[-14%] rounded-full bg-[radial-gradient(circle,rgba(148,168,255,0.35)_0%,rgba(184,200,255,0.16)_55%,rgba(220,230,255,0)_100%)]"
      />

      <span className="zaplo-logo-core relative block w-full h-full">
        <Image
          src={LOGO_SRC}
          alt="Zaplo AI"
          fill
          sizes="(max-width: 640px) 48px, 56px"
          className="object-contain"
          draggable={false}
        />
      </span>
    </div>
  );
}

export default ZaploLogo;