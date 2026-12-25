import { Platform } from "@discord/embedded-app-sdk";
import { useEffect, type ReactNode } from "react";
import { lockBigTwoOrientation, type OrientationClient } from "./bigTwoOrientation";
import styles from "./V2BigTwo.module.css";

export function BigTwoViewport({ sdk, children }: { sdk?: OrientationClient; children: ReactNode }) {
  useEffect(() => lockBigTwoOrientation(sdk), [sdk]);
  const mobile = sdk?.platform === Platform.MOBILE;
  return (
    <div className={mobile ? styles.mobile : styles.desktop}>
      <div className={styles.surface}>{children}</div>
      <div className={styles.guidance} role="status">
        {mobile && <strong className={styles.rotate}>Rotate your device to play Big Two</strong>}
        <strong className={styles.expand}>Expand the Activity to play Big Two</strong>
        <span>The round continues while you adjust the view.</span>
      </div>
    </div>
  );
}
