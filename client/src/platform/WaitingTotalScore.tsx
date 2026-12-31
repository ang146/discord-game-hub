import { useMessages } from "../shared/i18n/locale";
import { zhHK } from "../shared/i18n/messages";
import styles from "./V2Platform.module.css";

export function WaitingTotalScore({ score, compact = false }: { score?: string; compact?: boolean }) {
  const zh = useMessages() === zhHK;
  if (score === undefined) return null;
  if (compact) return <small className={styles.waitingTotalScore} title={(zh ? "總積分" : "Total score") + ": " + score}>({score})</small>;
  return <small className={styles.waitingTotalScore}>{zh ? "總積分" : "Total score"}: <strong>{score}</strong></small>;
}
