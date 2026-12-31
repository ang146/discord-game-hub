import { useEffect, useState } from "react";
import { useMessages } from "../shared/i18n/locale";
import { zhHK } from "../shared/i18n/messages";
import type { AccountScore } from "./v2SocketClient";
import styles from "./V2Platform.module.css";
import { ScoreVisibilityPreference } from "./ScoreVisibilityPreference";
import { HelpTooltip } from "./HelpTooltip";

export function LobbyScoreSettings({ getScore, resetScore, disabled, liveAccount, setScoreVisibility }: {
  getScore: () => Promise<AccountScore>;
  resetScore: () => Promise<AccountScore>;
  disabled: boolean;
  liveAccount?: AccountScore | null;
  setScoreVisibility?: (scorePublic:boolean) => Promise<{scorePublic:boolean}>;
}) {
  const t = useMessages();
  const zh = t === zhHK;
  const [loadedAccount, setAccount] = useState<AccountScore | null>(null);
  const account = liveAccount ?? loadedAccount;
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [reset, setReset] = useState(false);
  const [loadVersion, setLoadVersion] = useState(0);

  useEffect(() => {
    if (disabled) return;
    let active = true;
    getScore().then(result => {
      if (active) { setAccount(result); setError(false); }
    }).catch(() => {
      if (active) { setAccount(null); setError(true); }
    });
    return () => { active = false; };
  }, [getScore, disabled, loadVersion]);

  async function performReset() {
    setBusy(true);
    setError(false);
    try {
      setAccount(await resetScore());
      setReset(true);
      setConfirm(false);
    } catch {
      setError(true);
      setConfirm(false);
    } finally {
      setBusy(false);
    }
  }

  return <div className={styles.scoreSettings}>
    <div className={styles.helpRow}>
      <h4>{zh ? "共用積分" : "Shared score"}</h4>
      <HelpTooltip label={zh?"關於共用積分":"About shared score"}
        text={zh?"所有遊戲共用，只屬虛擬分數。":"Virtual points shared across all games."}/>
    </div>
    <p className={styles.scoreValue}>{account ? account.score : "—"}</p>
    {account && setScoreVisibility && <ScoreVisibilityPreference scorePublic={account.scorePublic}
      disabled={disabled || busy} onChange={async value => {
        const result = await setScoreVisibility(value);
        setAccount(before => before ? {...before,...result} : null);
        return result;
      }}/>}
    {error && <p role="alert">{zh ? "無法更新積分，請重試。" : "Could not update your score. Please retry."}
      <button type="button" className={styles.secondaryButton} disabled={disabled || busy}
        onClick={() => setLoadVersion(version => version + 1)}>{t.retry}</button>
    </p>}
    {account && !account.canReset && <p>{zh ? "離開所有房間並完成未結算牌局後，先可以重設。" : "Leave all rooms and finish any outstanding round before resetting."}</p>}
    {!confirm ? <button type="button" className={styles.scoreDangerButton}
      disabled={disabled || busy || !account?.canReset}
      onClick={() => { setConfirm(true); setReset(false); }}>
      {zh ? "重設積分至 0" : "Reset score to 0"}
    </button> : <div className={styles.scoreDanger}>
      <p role="alert">{zh ? "警告：所有遊戲嘅共用積分將永久重設為 0，無法復原。你確定嗎？" : "Warning: your total score across all games will be permanently reset to 0. This cannot be undone."}</p>
      <button type="button" className={styles.scoreDangerButton} disabled={disabled || busy || !account?.canReset}
        onClick={() => void performReset()}>{zh ? "確認重設" : "Confirm reset"}</button>
      <button type="button" className={styles.secondaryButton} disabled={busy}
        onClick={() => setConfirm(false)}>{zh ? "取消" : "Cancel"}</button>
    </div>}
    {reset && <p role="status">{zh ? "已重設積分。" : "Score reset."}</p>}
  </div>;
}
