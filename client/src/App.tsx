import { useState } from 'react';
import { useDiscord } from './hooks/useDiscord';
import { LobbyPage } from './pages/Lobby';
import { V2PlatformPage } from './v2/V2PlatformPage';
import styles from './styles/App.module.css';

export default function App() {
  const discord = useDiscord();
  const [workspace, setWorkspace] = useState<'v2' | 'classic'>('v2');

  if (discord.status === 'loading') {
    return (
      <div className={styles.centred}>
        <div className={styles.suits}>♠ ♥ ♦ ♣</div>
        <p className={styles.loadingText}>Connecting to Discord…</p>
      </div>
    );
  }

  if (discord.status === 'error') {
    return (
      <div className={styles.centred}>
        <span className={styles.errorIcon}>⚠</span>
        <p className={styles.errorTitle}>Failed to connect</p>
        <p className={styles.errorMessage}>{discord.message}</p>
      </div>
    );
  }

  return (
    <div className={styles.activityShell}>
      <nav className={styles.workspaceNav} aria-label="Activity view">
        <button
          type="button"
          className={workspace === 'v2' ? styles.workspaceActive : styles.workspaceButton}
          onClick={() => setWorkspace('v2')}
        >
          V2 Lobby
        </button>
        <button
          type="button"
          className={workspace === 'classic' ? styles.workspaceActive : styles.workspaceButton}
          onClick={() => setWorkspace('classic')}
        >
          Classic Big Two
        </button>
      </nav>
      <div className={styles.workspaceContent}>
        {workspace === 'v2' ? (
          <V2PlatformPage userId={discord.userId} displayName={discord.displayName} />
        ) : (
          <LobbyPage
            sdk={discord.sdk}
            userId={discord.userId}
            displayName={discord.displayName}
            avatarUrl={discord.avatarUrl}
            instanceId={discord.instanceId}
          />
        )}
      </div>
    </div>
  );
}
