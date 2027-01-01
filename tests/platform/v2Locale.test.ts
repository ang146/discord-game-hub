import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { Platform } from "@discord/embedded-app-sdk";
import { discordLocale, LocaleContext, readDiscordLocale, readPreference, savePreference } from "../../client/src/shared/i18n/locale";
import { en, zhHK } from "../../client/src/shared/i18n/messages";
import { V2LobbyView } from "../../client/src/platform/V2LobbyView";
import { BigTwoViewport } from "../../client/src/games/big-two/BigTwoViewport";
import { getDefaultV2RoomName } from "../../client/src/platform/platformState";
import { V2ClientError, getV2ErrorCode } from "../../client/src/platform/v2SocketClient";
import { validatePlay } from "../../shared/games/big-two/cardLogic";

afterEach(() => vi.unstubAllGlobals());

test("Discord Traditional Chinese variants use HK wording, other locales fall back to English", async () => {
  for (const locale of ["zh-HK", "zh-TW", "zh-Hant", "zh-Hant-TW", "ZH_hk"]) {
    expect(await readDiscordLocale({ userSettingsGetLocale: async () => ({ locale }) })).toBe("zh-HK");
  }
  for (const locale of ["zh-CN", "zh-Hans", "en-US", "fr", "", "zh-HKfoo"]) {
    expect(discordLocale(locale)).toBe("en");
  }
  expect(await readDiscordLocale({ userSettingsGetLocale: async () => { throw Error(); } })).toBe("en");
});

test("manual overrides are local to each user and auto removes just that user's override", () => {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key),
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  savePreference("alice", "zh-HK");
  expect(readPreference("bob")).toBe("auto");
  savePreference("bob", "en");
  expect(readPreference("alice")).toBe("zh-HK");
  savePreference("alice", "auto");
  expect(readPreference("alice")).toBe("auto");
  expect(readPreference("bob")).toBe("en");
  expect(values.size).toBe(1);
});

test("invalid or blocked storage does not prevent using the Discord language", () => {
  vi.stubGlobal("localStorage", { getItem: () => "invalid" });
  expect(readPreference("alice")).toBe("auto");
  vi.stubGlobal("localStorage", undefined);
  savePreference("alice", "en");
  expect(readPreference("alice")).toBe("auto");
});

test("the same lobby renders translated controls without an inline room creation form", () => {
  const render = (t: typeof en) => renderToStaticMarkup(createElement(LocaleContext.Provider,
    { value: { t, preference: "auto", change: vi.fn() } },
    createElement(V2LobbyView, {
      lobby: { guildId: "guild", rooms: [] }, connectionState: "READY", isBusy: false, hasError: false,
      roomName: "Ready · Angus", onRoomNameChange: vi.fn(), onCreateRoom: vi.fn(),
      onJoin: vi.fn(), onSpectate: vi.fn(),
    })));
  expect(render(en)).toContain("No Rooms yet");
  expect(render(en)).toContain("https://ang146.github.io/discord-game-hub/privacy/");
  expect(render(en)).toContain("https://ang146.github.io/discord-game-hub/terms/");
  const hk = render(zhHK);
  expect(hk).toContain("暫時未有房間");
  expect(hk).toContain("房間列表");
  expect(hk).toContain(">設定</button>");
  expect(hk).not.toContain('aria-label="語言"');
  expect(hk).not.toContain('id="v2-room-name"');
  expect(hk).toContain("data-create-room");
  expect(hk).not.toContain("Create Room");
  expect(getDefaultV2RoomName("Angus", zhHK)).toBe("Angus 嘅房間");
});

test("the mobile rotate and resize prompts both use the selected language", () => {
  const sdk = { platform: Platform.MOBILE, commands: { setOrientationLockState: async () => null } };
  const html = renderToStaticMarkup(createElement(LocaleContext.Provider,
    { value: { t: zhHK, preference: "zh-HK", change: vi.fn() } },
    createElement(BigTwoViewport, { sdk, children: "牌枱" })));
  expect(html).toContain("打橫");
  expect(html).toContain("放大活動視窗");
  expect(html).not.toContain("Rotate");
});

test("transport and rule failures can be re-rendered without exposing server text", () => {
  const code = getV2ErrorCode(new V2ClientError("NOT_HOST", "private"));
  expect(en.errors[code]).toContain("host");
  expect(zhHK.errors[code]).toContain("房主");
  expect(zhHK.errors[getV2ErrorCode(Error("private"))]).not.toContain("private");
  const invalid = validatePlay([{ rank: "4", suit: "♦" }], null, true);
  if (invalid.valid) throw Error("Expected opening rejection");
  expect(zhHK.validation(invalid.reason)).toBe("首手要有 3♦");
  expect(en.validation(invalid.reason)).toBe("First play must include 3♦");
  expect(zhHK.combos.straightFlush).toBe("同花順");
  expect(zhHK.cards(1)).toBe("1 張牌");
  expect(en.cards(1)).toBe("1 card");
  expect(en.cards(2)).toBe("2 cards");
});
