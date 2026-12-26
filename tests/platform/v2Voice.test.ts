import { DiscordSDKMock, RPCErrorCodes } from "@discord/embedded-app-sdk";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { SpeakingUsers, watchSpeakers, type VoiceState } from "../../client/src/platform/useVoiceState";
import { en, zhHK } from "../../client/src/shared/i18n/messages";
import { V2Avatar } from "../../client/src/platform/V2Avatar";

function voice(channel: string | null = "vc") {
  const sdk = new DiscordSDKMock("app", "guild", channel, null);
  const subscribe = vi.spyOn(sdk, "subscribe");
  const unsubscribe = vi.spyOn(sdk, "unsubscribe");
  const update = vi.fn<(state: VoiceState) => void>();
  return { sdk, subscribe, unsubscribe, update };
}

test("direct channel subscriptions track simultaneous speakers independently of mute state", async () => {
  const { sdk, subscribe, unsubscribe, update } = voice();
  const stop = watchSpeakers(sdk, update);
  await vi.waitFor(() => expect(update).toHaveBeenCalledOnce());
  expect(subscribe.mock.calls.map(([event, , args]) => [event, args])).toEqual([
    ["SPEAKING_START", { channel_id: "vc" }], ["SPEAKING_STOP", { channel_id: "vc" }],
  ]);
  sdk.emitEvent("VOICE_STATE_UPDATE", { user: { id: "alice" }, voice_state: { mute: false } });
  sdk.emitEvent("SPEAKING_START", { channel_id: "elsewhere", user_id: "alice" });
  sdk.emitEvent("SPEAKING_START", { channel_id: "vc" });
  sdk.emitEvent("SPEAKING_START", { channel_id: "vc", user_id: "alice" });
  sdk.emitEvent("SPEAKING_START", { user_id: "bob" });
  sdk.emitEvent("SPEAKING_STOP", { user_id: "alice" });
  sdk.emitEvent("SPEAKING_STOP", { channel_id: "vc", user_id: "bob" });
  stop?.();
  sdk.emitEvent("SPEAKING_START", { user_id: "alice" });
  expect(update.mock.calls.map(([state]) => [...state.speakers])).toEqual([
    [], ["alice"], ["alice", "bob"], ["bob"], [],
  ]);
  expect(unsubscribe.mock.calls).toEqual(subscribe.mock.calls);
});

test("speaking diagnostics translate the same subscription and event states", async () => {
  const { sdk, update } = voice();
  const stop = watchSpeakers(sdk, update);
  await vi.waitFor(() => expect(update).toHaveBeenCalledOnce());
  sdk.emitEvent("SPEAKING_START", { user_id: "alice" });
  sdk.emitEvent("SPEAKING_STOP", { user_id: "alice" });
  stop?.();
  const statuses = update.mock.calls.map(([state]) => state.status);
  expect(statuses.map(key => en.voice[key])).toEqual(["Subscribed", "Received START", "Received STOP"]);
  expect(statuses.map(key => zhHK.voice[key])).toEqual(["已訂閱", "收到開始發言通知", "收到停止發言通知"]);
});

test("missing voice channel and immediate Strict Mode cleanup skip both requests", async () => {
  const missing = voice(null);
  watchSpeakers(missing.sdk, missing.update);
  expect(missing.update).toHaveBeenCalledWith({ speakers: new Set(), status: "noChannel" });
  expect(missing.subscribe).not.toHaveBeenCalled();
  const { sdk, subscribe } = voice();
  watchSpeakers(sdk, vi.fn())?.();
  await Promise.resolve();
  expect(subscribe).not.toHaveBeenCalled();
});

test("a partial rejection clears listeners and exposes only the SDK event and safe error code", async () => {
  const { sdk, subscribe, unsubscribe, update } = voice();
  subscribe.mockImplementationOnce(DiscordSDKMock.prototype.subscribe.bind(sdk))
    .mockRejectedValueOnce({ code: RPCErrorCodes.INVALID_PERMISSIONS, message: "private details" });
  const stop = watchSpeakers(sdk, update);
  await vi.waitFor(() => expect(unsubscribe).toHaveBeenCalledTimes(2));
  stop?.();
  expect(unsubscribe.mock.calls).toEqual(subscribe.mock.calls);
  expect(update.mock.calls).toEqual([[{
    speakers: new Set(), status: "failed", detail: "SPEAKING_STOP · 4006 · INVALID_PERMISSIONS",
  }]]);
});

test("no green ring before both subscriptions succeed or after leaving during setup", async () => {
  const { sdk, subscribe, unsubscribe, update } = voice();
  let resolve!: () => void;
  const pending = new Promise<void>(done => { resolve = done; });
  subscribe.mockImplementationOnce(async (...args) => {
    const emitter = await DiscordSDKMock.prototype.subscribe.call(sdk, ...args);
    await pending;
    return emitter;
  });
  const stop = watchSpeakers(sdk, update);
  await Promise.resolve();
  sdk.emitEvent("SPEAKING_START", { user_id: "alice" });
  stop?.();
  resolve();
  await Promise.all(subscribe.mock.results.map(result => result.value));
  expect(unsubscribe.mock.calls).toEqual(subscribe.mock.calls);
  expect(update).not.toHaveBeenCalled();
});

test("rejoining waits for the previous SDK unsubscribe before registering again", async () => {
  const { sdk, subscribe, unsubscribe, update } = voice();
  const stop = watchSpeakers(sdk, update);
  await vi.waitFor(() => expect(update).toHaveBeenCalledOnce());
  let finish!: () => void;
  unsubscribe.mockImplementationOnce(async (...args) => {
    await new Promise<void>(done => { finish = done; });
    return DiscordSDKMock.prototype.unsubscribe.call(sdk, ...args);
  });
  stop?.();
  const leave = watchSpeakers(sdk, update);
  await Promise.resolve();
  expect(subscribe).toHaveBeenCalledTimes(2);
  finish();
  await vi.waitFor(() => expect(subscribe).toHaveBeenCalledTimes(4));
  leave?.();
});

test("failed cleanup cannot masquerade as a successful subscription on re-entry", async () => {
  const { sdk, subscribe, unsubscribe, update } = voice();
  const stop = watchSpeakers(sdk, update);
  await vi.waitFor(() => expect(update).toHaveBeenCalledOnce());
  unsubscribe.mockRejectedValueOnce(new Error());
  stop?.();
  watchSpeakers(sdk, update);
  await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(2));
  expect(update.mock.lastCall?.[0].status).toBe("cleanupFailed");
  expect(subscribe).toHaveBeenCalledTimes(2);
});

test("only a matching Discord identity gets the ring, including initials and avatar images", () => {
  const avatar = (userId?: string, src?: string) => renderToStaticMarkup(
    createElement(SpeakingUsers.Provider, { value: new Set(["alice"]) },
      createElement(V2Avatar, { userId, src, className: "avatar", displayName: "Alice" })));
  expect(avatar("alice")).toContain('data-speaking="true"');
  expect(avatar("alice", "/avatar.png")).toContain('data-speaking="true"');
  expect(avatar("bob")).not.toContain('data-speaking="true"');
  expect(avatar(undefined, "/bot.png")).not.toContain('data-speaking="true"');
});
