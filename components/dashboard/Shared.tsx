'use client';

import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { FileText, Link2, Mail } from 'lucide-react';

export function SectionHeader({
  title,
  action,
}: {
  title: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between mb-6">
      <h2 className="text-2xl font-bold text-slate-800">{title}</h2>
      {action && <div>{action}</div>}
    </div>
  );
}

/**
 * Displays a user avatar image with a loading skeleton while the image
 * fetches, cleanly falling back to initials if no photo exists or loading fails.
 */
export function Avatar({
  name,
  src,
  size = 'md',
}: {
  name: string;
  src?: string | null;
  size?: 'sm' | 'md' | 'lg';
}) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
    if (src && imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
      setImgLoaded(true);
    } else {
      setImgLoaded(false);
    }
  }, [src]);

  const initials =
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .join('')
      .toUpperCase()
      .slice(0, 2) || 'U';

  const sizeClasses = {
    sm: 'w-8 h-8 text-xs',
    md: 'w-12 h-12 text-base',
    lg: 'w-16 h-16 text-xl',
  };

  if (src && !imgError) {
    return (
      <span
        className={`relative inline-block rounded-full overflow-hidden flex-shrink-0 ${sizeClasses[size]}`}
      >
        {!imgLoaded && (
          <span
            className="absolute inset-0 rounded-full bg-stone-200 animate-pulse"
            aria-hidden
          />
        )}
        <img
          ref={imgRef}
          src={src}
          alt={name}
          onLoad={() => setImgLoaded(true)}
          onError={() => setImgError(true)}
          className={`w-full h-full object-cover transition-opacity duration-150 ${
            imgLoaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </span>
    );
  }

  return (
    <div
      className={`${sizeClasses[size]} rounded-full bg-[#EAF0FE] text-[#2F5BE0] flex items-center justify-center font-semibold flex-shrink-0`}
    >
      {initials}
    </div>
  );
}

export function StatCard({ label, value, icon: Icon, accent }: any) {
  return (
    <div className="bg-white rounded-xl shadow-[0_2px_10px_-3px_rgba(6,81,237,0.1)] p-5 border border-slate-100">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <div
          className={`w-8 h-8 rounded-lg flex items-center justify-center ${accent}`}
        >
          <Icon className="w-4 h-4" />
        </div>
      </div>
      <p className="text-2xl font-bold text-slate-800 mt-2">{value}</p>
    </div>
  );
}

export function getTypeIcon(type: string) {
  if (type === 'Email') return <Mail className="w-4 h-4" />;
  if (type === 'URL') return <Link2 className="w-4 h-4" />;
  return <FileText className="w-4 h-4" />;
}

export function getRiskColor(risk: string) {
  if (risk === 'High') return 'bg-red-100 text-red-600';
  if (risk === 'Medium') return 'bg-amber-100 text-amber-600';
  return 'bg-green-100 text-green-600';
}

export function getRiskTextColor(risk: string) {
  if (risk === 'High') return 'text-red-600';
  if (risk === 'Medium') return 'text-amber-600';
  return 'text-green-600';
}