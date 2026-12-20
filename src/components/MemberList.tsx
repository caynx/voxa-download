import { Crown, Shield } from 'lucide-react';
import type { ServerDetail, User } from '../types';
import { useI18n } from '../lib/i18n';
import { Avatar } from './Avatar';


type MemberListProps = {
  server: ServerDetail;
  onlineIds: Set<number>;
  onOpenProfile: (user: User) => void;
};

export function MemberList({ server, onlineIds, onOpenProfile }: MemberListProps) {
  const { lang, t } = useI18n();
  const online = server.members.filter((member) => onlineIds.has(member.user.id));
  const offline = server.members.filter((member) => !onlineIds.has(member.user.id));

  const sortMembers = (list: typeof online) =>
    [...list].sort((a, b) => {
      const rank = { owner: 0, admin: 1, member: 2 } as const;
      return rank[a.role] - rank[b.role] || a.user.displayName.localeCompare(b.user.displayName, lang === 'en' ? 'en' : 'tr');
    });

  const renderMember = (member: ServerDetail['members'][number], isOnline: boolean) => (
    <button
      type="button"
      className={`member-row ${isOnline ? '' : 'offline'}`.trim()}
      key={member.user.id}
      onClick={() => onOpenProfile(member.user)}
      title={`${member.user.displayName} · @${member.user.username}`}
    >
      <Avatar user={member.user} size={32} showStatus online={isOnline} />
      <span className="member-text">
        <span className="member-name-line">
          <strong>{member.user.displayName}</strong>
          {member.role === 'owner' && <Crown size={13} className="role-icon owner" aria-label={t('Kurucu', 'Owner')} />}
          {member.role === 'admin' && <Shield size={13} className="role-icon admin" aria-label={t('Yönetici', 'Admin')} />}
        </span>
        <span className="member-sub">{member.user.bio || `@${member.user.username}`}</span>
      </span>
    </button>
  );

  return (
    <aside className="member-list" aria-label={t('Sunucu üyeleri', 'Server members')}>
      <div className="member-list-scroll">
        <div className="member-list-title">
          {t('Üyeler', 'Members')} <span>— {server.members.length}</span>
        </div>
        {online.length > 0 && (
          <section className="member-group">
            <h3>
              {t('Çevrimiçi', 'Online')} <span>— {online.length}</span>
            </h3>
            {sortMembers(online).map((member) => renderMember(member, true))}
          </section>
        )}
        {offline.length > 0 && (
          <section className="member-group">
            <h3>
              {t('Çevrimdışı', 'Offline')} <span>— {offline.length}</span>
            </h3>
            {sortMembers(offline).map((member) => renderMember(member, false))}
          </section>
        )}
      </div>
    </aside>
  );
}
