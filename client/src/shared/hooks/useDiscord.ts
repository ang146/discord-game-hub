import { useEffect, useRef, useState } from 'react';
import { DiscordSDK } from '@discord/embedded-app-sdk';
import { setV2SocketSessionToken } from '../lib/socket';

export type DiscordAuthState =
  | { status: 'loading' }
  | { status: 'error'; reason: 'authGuild' | 'authMember' | 'authUnavailable' | 'authRetry' }
  | {
      status: 'ready';
      sdk: DiscordSDK;
      userId: string;
      displayName: string;
      avatarUrl: string | undefined;
      instanceId: string;
    };

export function useDiscord(): DiscordAuthState {
  const [state, setState] = useState<DiscordAuthState>({ status: 'loading' });
  const didInit = useRef(false);

  useEffect(() => {
    if (didInit.current) return;
    didInit.current = true;

    async function init() {
      try {
        const config = await fetch('/api/config', { cache: 'no-store' });
        if (!config.ok) {
          setState({ status: 'error', reason: 'authUnavailable' });
          return;
        }
        const { clientId } = (await config.json()) as { clientId?: unknown };
        if (typeof clientId !== 'string' || !clientId) throw new Error('Missing Discord application ID');
        const discordSdk = new DiscordSDK(clientId);
        await discordSdk.ready();

        const { code } = await discordSdk.commands.authorize({
          client_id: clientId,
          response_type: 'code',
          state: '',
          prompt: 'none',
          scope: ['identify', 'guilds', 'applications.commands'],
        });

        const res = await fetch('/api/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, guildId: discordSdk.guildId }),
        });

        if (!res.ok) {
          const body = await res.json().catch(() => null);
          const reason = body?.error === 'guild_context_required' ? 'authGuild'
            : body?.error === 'discord_guild_membership_required' ? 'authMember'
            : res.status >= 500 ? 'authUnavailable' : 'authRetry';
          setState({ status: 'error', reason });
          return;
        }

        const { access_token, v2_session_token } = (await res.json()) as {
          access_token: string;
          v2_session_token: string;
        };
        if (!access_token || !v2_session_token) {
          throw new Error('Discord authentication did not return a server session');
        }

        const auth = await discordSdk.commands.authenticate({ access_token });
        if (!auth) throw new Error('Authentication returned null');

        setV2SocketSessionToken(v2_session_token);

        const userId = auth.user.id;
        const displayName = auth.user.global_name ?? auth.user.username;
        const avatar = auth.user.avatar;
        const avatarUrl = avatar
          ? `https://cdn.discordapp.com/avatars/${userId}/${avatar}.png?size=128`
          : undefined;

        setState({
          status: 'ready',
          sdk: discordSdk,
          userId,
          displayName,
          avatarUrl,
          instanceId: discordSdk.instanceId,
        });
      } catch {
        setState({ status: 'error', reason: 'authRetry' });
      }
    }

    init();
  }, []);

  return state;
}
