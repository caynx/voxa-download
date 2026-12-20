import { Plus } from 'lucide-react';
import type { ServerSummary } from '../types';
import { useI18n } from '../lib/i18n';
import { ServerIcon } from './Avatar';
import { VoxaLogo } from './VoxaLogo';


type ServerRailProps = {
  servers: ServerSummary[];
  homeActive: boolean;
  activeServerId: number | null;
  onHome: () => void;
  onSelectServer: (serverId: number) => void;
  onAddServer: () => void;
};

export function ServerRail({ servers, homeActive, activeServerId, onHome, onSelectServer, onAddServer }: ServerRailProps) {
  const { t } = useI18n();
  return (
    <nav className="server-rail" aria-label={t('Sunucular ve ana sayfa', 'Servers and home')}>
      <div className="rail-item">
        <span className={`rail-pill ${homeActive ? 'active' : ''}`} />
        <button
          type="button"
          className={`rail-btn rail-home ${homeActive ? 'active' : ''}`.trim()}
          onClick={onHome}
          title={t('Ana sayfa · Arkadaşlar', 'Home · Friends')}
          aria-label={t('Ana sayfa', 'Home')}
          aria-current={homeActive ? 'page' : undefined}
        >
          <VoxaLogo size={32} />
        </button>
      </div>

      <div className="rail-separator" />

      <div className="rail-servers">
        {servers.map((server) => {
          const active = activeServerId === server.id;
          return (
            <div className="rail-item" key={server.id}>
              <span className={`rail-pill ${active ? 'active' : ''}`} />
              <button
                type="button"
                className={`rail-btn rail-server ${active ? 'active' : ''}`.trim()}
                onClick={() => onSelectServer(server.id)}
                title={server.name}
                aria-label={server.name}
                aria-current={active ? 'page' : undefined}
              >
                <ServerIcon name={server.name} iconUrl={server.iconUrl} size={48} />
              </button>
            </div>
          );
        })}
      </div>

      <div className="rail-item rail-add-wrap">
        <button
          type="button"
          className="rail-btn rail-add"
          onClick={onAddServer}
          title={t('Sunucu oluştur veya davetle katıl', 'Create a server or join with an invite')}
          aria-label={t('Sunucu ekle', 'Add server')}
        >
          <Plus size={23} />
        </button>
      </div>
    </nav>
  );
}
