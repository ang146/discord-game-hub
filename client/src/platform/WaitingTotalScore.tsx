import { useMessages } from "../shared/i18n/locale";
import { zhHK } from "../shared/i18n/messages";
import styles from "./V2Platform.module.css";

export function WaitingTotalScore({ score }: { score?: string }) {
  const zh = useMessages() === zhHK;
  if (score === undefined) return null;
  return <small className={styles.waitingTotalScore}>{zh ? "總積分" : "Total score"}: <strong>{score}</strong></small>;
}
