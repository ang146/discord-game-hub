import { LanguageProvider, LanguageSelect } from './i18n/Language';
import { useMessages } from './i18n/locale';
import { zhHK } from './i18n/messages';
import { useDiscord, type DiscordAuthState } from './hooks/useDiscord';
import { V2PlatformPage } from './v2/V2PlatformPage';
import styles from './styles/App.module.css';

export default function App() {
  const discord = useDiscord();
  const session = discord.status === 'ready' ? discord : undefined;
  return (
    <LanguageProvider key={session?.userId} userId={session?.userId} sdk={session?.sdk}>
      <Activity discord={discord} />
    </LanguageProvider>
  );
}

function Activity({ discord }: { discord: DiscordAuthState }) {
  const t = useMessages();

  if (discord.status === 'loading') {
    return (
      <div className={styles.centred}>
        <div className={styles.suits}>♠ ♥ ♦ ♣</div>
        <p className={styles.loadingText}>{t.connectingDiscord} <span lang="zh-HK">{zhHK.connectingDiscord}</span></p>
      </div>
    );
  }

  if (discord.status === 'error') {
    return (
      <div className={styles.centred}>
        <span className={styles.errorIcon}>⚠</span>
        <p className={styles.errorTitle}>{t.connectFailed}</p>
        <p className={styles.errorMessage}>{t[discord.reason]}</p>
        <LanguageSelect className={styles.language} />
      </div>
    );
  }

  return (
    <div className={styles.activityShell}>
      <div className={styles.workspaceContent}>
        <V2PlatformPage userId={discord.userId} displayName={discord.displayName} sdk={discord.sdk} />
      </div>
    </div>
  );
}
