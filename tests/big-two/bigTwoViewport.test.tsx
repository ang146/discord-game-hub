import { Common, Platform } from "@discord/embedded-app-sdk";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { BigTwoViewport } from "../../client/src/games/big-two/BigTwoViewport";
import { lockBigTwoOrientation } from "../../client/src/games/big-two/bigTwoOrientation";

const { LANDSCAPE, UNLOCKED } = Common.OrientationLockStateTypeObject;

test("mobile requests landscape only for the table and unlocks when it closes", () => {
  const setOrientationLockState = vi.fn(async () => null);
  const release = lockBigTwoOrientation({ platform: Platform.MOBILE, commands: { setOrientationLockState } });
  expect(setOrientationLockState).toHaveBeenCalledExactlyOnceWith({ lock_state: LANDSCAPE });
  release?.();
  expect(setOrientationLockState).toHaveBeenLastCalledWith({ lock_state: UNLOCKED });
});

test("desktop never requests orientation changes or asks the user to rotate", () => {
  const setOrientationLockState = vi.fn(async () => null);
  const sdk = { platform: Platform.DESKTOP, commands: { setOrientationLockState } };
  expect(lockBigTwoOrientation(sdk)).toBeUndefined();
  expect(setOrientationLockState).not.toHaveBeenCalled();
  const markup = renderToStaticMarkup(createElement(BigTwoViewport, { sdk, children: "table" }));
  expect(markup).toContain("Expand the Activity");
  expect(markup).not.toContain("Rotate");
});

test("a rejected mobile command leaves rotate guidance available", () => {
  const sdk = { platform: Platform.MOBILE, commands: {
    setOrientationLockState: vi.fn(async () => { throw new Error("Unsupported"); }),
  } };
  const release = lockBigTwoOrientation(sdk);
  expect(renderToStaticMarkup(createElement(BigTwoViewport, { sdk, children: "table" })))
    .toContain("Rotate your device");
  release?.();
});
