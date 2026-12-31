import { useState } from "react";
import { useMessages } from "../shared/i18n/locale";
import { zhHK } from "../shared/i18n/messages";
import styles from "./V2Platform.module.css";
import { HelpTooltip } from "./HelpTooltip";

export function ScoreVisibilityPreference({ scorePublic, disabled, onChange }: {
  scorePublic: boolean;
  disabled: boolean;
  onChange: (scorePublic: boolean) => Promise<{scorePublic: boolean}>;
}) {
  const zh = useMessages() === zhHK;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function change(value: boolean) {
    setBusy(true);
    setFailed(false);
    try { await onChange(value); }
    catch { setFailed(true); }
    finally { setBusy(false); }
  }
  return <div>
    <div className={styles.helpRow}>
      <label className={styles.sharing}>
        <input type="checkbox" checked={scorePublic} disabled={disabled || busy}
          onChange={event => void change(event.target.checked)} />
        {zh ? "公開總積分" : "Show my total score"}
      </label>
      <HelpTooltip label={zh?"關於公開總積分":"About score visibility"}
        text={zh?"只有同一等候房間嘅成員先會睇到你嘅總積分。":"Only members of your waiting room can see your total score."}/>
    </div>
    {failed && <p role="alert">{zh ? "無法更新積分私隱設定，請再試。" : "Unable to update score visibility. Please retry."}</p>}
  </div>;
}
