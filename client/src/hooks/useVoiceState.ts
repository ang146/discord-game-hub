import { createContext, useEffect, useState } from 'react';
import { RPCErrorCodes, type IDiscordSDK } from '@discord/embedded-app-sdk';

export type VoiceSource = Pick<IDiscordSDK, 'channelId' | 'subscribe' | 'unsubscribe'>;
export type VoiceState = {
  speakers: ReadonlySet<string>;
  status: 'pending' | 'subscribed' | 'started' | 'stopped' | 'noChannel' | 'cleanupFailed' | 'failed';
  detail?: string;
};
type SpeakingEvent = 'SPEAKING_START' | 'SPEAKING_STOP';
type Handler = (data: { user_id: string; channel_id?: string }) => void;

const silent = new Set<string>();
export const SpeakingUsers = createContext<ReadonlySet<string>>(silent);

// SDK 2.4 removes its last listener only after UNSUBSCRIBE succeeds. A new
// listener added too early would skip the real SUBSCRIBE request on re-entry.
const pendingCleanup = new WeakMap<VoiceSource, Promise<boolean>>();

function describeFailure(event: SpeakingEvent, error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  if (typeof code !== 'number') return event;
  return [event, code, RPCErrorCodes[code]].filter(value => value !== undefined).join(' · ');
}

export function watchSpeakers(sdk: VoiceSource, update: (state: VoiceState) => void) {
  const channel = sdk.channelId;
  if (!channel) {
    update({ speakers: silent, status: 'noChannel' });
    return;
  }

  const args = { channel_id: channel };
  const speakers = new Set<string>();
  const attached: [SpeakingEvent, Handler][] = [];
  let active = true;
  let ready = false;

  function cleanup() {
    active = false;
    if (!attached.length) return;
    const removed = attached.splice(0).map(async ([event, listener]) => {
      await sdk.unsubscribe(event, listener, args);
    });
    pendingCleanup.set(sdk, Promise.allSettled(removed).then(results =>
      results.every(result => result.status === 'fulfilled')));
  }

  const handler = (started: boolean): Handler => ({ user_id, channel_id }) => {
    if (!active || !ready || !user_id || (channel_id && channel_id !== channel)) return;
    if (started) speakers.add(user_id);
    else speakers.delete(user_id);
    update({ speakers: new Set(speakers), status: started ? 'started' : 'stopped' });
  };

  async function subscribe() {
    const cleaned = await pendingCleanup.get(sdk);
    if (!active) return;
    if (cleaned === false) {
      update({ speakers: silent, status: 'cleanupFailed' });
      return;
    }
    await Promise.all((['SPEAKING_START', 'SPEAKING_STOP'] as const).map(async event => {
      if (!active) return;
      const listener = handler(event === 'SPEAKING_START');
      // The SDK attaches the callback before waiting for Discord's response.
      attached.push([event, listener]);
      try {
        await sdk.subscribe(event, listener, args);
      } catch (error) {
        if (!active) return;
        cleanup();
        update({ speakers: silent, status: 'failed', detail: describeFailure(event, error) });
      }
    }));
    if (!active) return;
    ready = true;
    update({ speakers: silent, status: 'subscribed' });
  }

  void subscribe();
  return cleanup;
}

export function useRoomVoice(sdk?: VoiceSource): VoiceState {
  const [voice, setVoice] = useState<VoiceState & { source: VoiceSource; channel: string | null }>();
  const channel = sdk?.channelId;
  useEffect(() => {
    if (sdk) return watchSpeakers(sdk, state => setVoice({ ...state, source: sdk, channel: channel ?? null }));
  }, [sdk, channel]);
  return voice && voice.source === sdk && voice.channel === channel
    ? voice : { speakers: silent, status: 'pending' };
}

export function useVoiceState(sdk: VoiceSource | null) {
  return useRoomVoice(sdk ?? undefined).speakers;
}
