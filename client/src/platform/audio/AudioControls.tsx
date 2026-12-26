import { useContext } from "react";
import { useMessages } from "../../shared/i18n/locale";
import { PlatformAudio } from "./audio";
import styles from "../V2Platform.module.css";

export function AudioControls() {
  const audio = useContext(PlatformAudio);
  const t = useMessages();
  if (!audio) return null;
  const { settings, change } = audio;
  return (
    <div className={styles.audioControls} role="group" aria-label={t.audio}>
      {(["music", "effects"] as const).map(channel => {
        const muted = channel === "music" ? "musicMuted" : "effectsMuted";
        return (
          <div key={channel}>
            <label>
              {t[channel]} · {settings[channel]}%
              <input type="range" min="0" max="100" aria-label={t[channel]} value={settings[channel]}
                onChange={event => change({ ...settings, [channel]: event.target.valueAsNumber })} />
            </label>
            <label>
              <input type="checkbox" aria-label={`${t[channel]} · ${t.mute}`} checked={settings[muted]}
                onChange={event => change({ ...settings, [muted]: event.target.checked })} />
              {t.mute}
            </label>
          </div>
        );
      })}
    </div>
  );
}
