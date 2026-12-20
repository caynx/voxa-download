import type { CSSProperties, ReactNode } from 'react';
import { resolveMediaUrl } from '../api';
import { useI18n } from '../lib/i18n';

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toLocaleUpperCase('tr-TR');
  return (parts[0][0] + parts[parts.length - 1][0]).toLocaleUpperCase('tr-TR');
}

type AvatarUser = {
  displayName: string;
  avatarUrl: string | null;
  accent?: string;
};

type AvatarProps = {
  user: AvatarUser | null | undefined;
  size?: number;
  online?: boolean;
  showStatus?: boolean;
  className?: string;
  style?: CSSProperties;
};

export function Avatar({ user, size = 40, online, showStatus = false, className = '', style }: AvatarProps) {
  const { t } = useI18n();
  const name = user?.displayName ?? t('Bilinmeyen', 'Unknown');
  const accent = user?.accent ?? '#ef4444';
  const resolvedAvatar = resolveMediaUrl(user?.avatarUrl);
  const dimension = `${size}px`;
  const fontSize = Math.max(10, Math.round(size * 0.34));
  const statusSize = Math.max(10, Math.round(size * 0.3));

  return (
    <span
      className={`avatar ${className}`.trim()}
      style={{
        width: dimension,
        height: dimension,
        minWidth: dimension,
        fontSize,
        background: resolvedAvatar ? undefined : `linear-gradient(140deg, ${accent}, #2a1218 120%)`,
        ...style,
      }}
      aria-label={name}
    >
      {resolvedAvatar ? (
        <img src={resolvedAvatar} alt="" draggable={false} />
      ) : (
        <span className="avatar-initials">{initials(name)}</span>
      )}
      {showStatus && (
        <span
          className={`status-dot ${online ? 'online' : 'offline'}`}
          style={{ width: statusSize, height: statusSize, right: -1, bottom: -1 }}
        />
      )}
    </span>
  );
}

type ServerIconProps = {
  name: string;
  iconUrl: string | null;
  size?: number;
  className?: string;
  children?: ReactNode;
};

export function ServerIcon({ name, iconUrl, size = 48, className = '', children }: ServerIconProps) {
  const resolvedIcon = resolveMediaUrl(iconUrl);
  return (
    <span
      className={`server-icon ${className}`.trim()}
      style={{ width: size, height: size, fontSize: Math.max(12, Math.round(size * 0.3)) }}
      aria-label={name}
    >
      {resolvedIcon ? <img src={resolvedIcon} alt="" draggable={false} /> : <span>{initials(name)}</span>}
      {children}
    </span>
  );
}
