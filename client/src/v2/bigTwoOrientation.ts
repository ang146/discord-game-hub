import { Common, Platform, type DiscordSDK } from "@discord/embedded-app-sdk";

export type OrientationClient = {
  platform: Platform;
  commands: Pick<DiscordSDK["commands"], "setOrientationLockState">;
};

const { LANDSCAPE, UNLOCKED } = Common.OrientationLockStateTypeObject;

export function lockBigTwoOrientation(sdk?: OrientationClient) {
  if (sdk?.platform !== Platform.MOBILE) return;
  const { setOrientationLockState } = sdk.commands;
  if (!setOrientationLockState) return;

  async function request(lock_state: typeof LANDSCAPE | typeof UNLOCKED) {
    try {
      await setOrientationLockState({ lock_state });
    } catch {
      // Older mobile hosts may reject the command. CSS still follows the actual viewport.
    }
  }

  void request(LANDSCAPE);
  return () => { void request(UNLOCKED); };
}
