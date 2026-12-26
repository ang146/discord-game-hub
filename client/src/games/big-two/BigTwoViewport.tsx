import { Platform } from "@discord/embedded-app-sdk";
import { useEffect, type ReactNode } from "react";
import { lockBigTwoOrientation, type OrientationClient } from "./bigTwoOrientation";
import { useMessages } from "../../shared/i18n/locale";
import styles from "./V2BigTwo.module.css";

export function BigTwoViewport({ sdk, children }: { sdk?: OrientationClient; children: ReactNode }) {
  const t = useMessages();
  useEffect(() => lockBigTwoOrientation(sdk), [sdk]);
  const mobile = sdk?.platform === Platform.MOBILE;
  return (
    <div className={mobile ? styles.mobile : styles.desktop}>
      <div className={styles.surface}>{children}</div>
      <div className={styles.guidance} role="status">
        {mobile && <strong className={styles.rotate}>{t.rotate}</strong>}
        <strong className={styles.expand}>{t.expand}</strong>
        <span>{t.continues}</span>
      </div>
    </div>
  );
}
