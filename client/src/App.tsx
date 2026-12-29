import { LanguageProvider, LanguageSelect } from './shared/i18n/Language';
import { useMessages } from './shared/i18n/locale';
import { zhHK } from './shared/i18n/messages';
import { useDiscord, type DiscordAuthState } from './shared/hooks/useDiscord';
import { V2PlatformPage } from './platform/V2PlatformPage';
import { LegalLinks } from './shared/LegalLinks';
import styles from './shared/styles/App.module.css';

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
        <LegalLinks />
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
        <LegalLinks />
      </div>
    );
  }

  return (
    <div className={styles.activityShell}>
      <div className={styles.workspaceContent}>
        <V2PlatformPage userId={discord.userId} displayName={discord.displayName} sdk={discord.sdk}
          openExternalLink={discord.sdk.commands.openExternalLink} />
      </div>
    </div>
  );
}
