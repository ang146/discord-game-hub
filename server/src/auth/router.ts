import { Router } from 'express';
import type { V2SessionStore } from './session';

const DISCORD_API = 'https://discord.com/api';
const GUILD_PAGE_SIZE = 200;
const MAX_GUILD_PAGES = 50;

type DiscordFetch = typeof fetch;

type DiscordOAuthUser = Readonly<{
  id: string;
  username: string;
  avatar?: string;
  global_name?: string | null;
}>;

type TokenResponse = Readonly<{ access_token?: unknown }>;

export type AuthRouterOptions = Readonly<{
  fetch?: DiscordFetch;
}>;

class DiscordAuthError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
    this.name = 'DiscordAuthError';
  }
}

export function createAuthRouter(
  clientId: string,
  clientSecret: string,
  sessions: V2SessionStore,
  options: AuthRouterOptions = {},
): Router {
  const router = Router();
  const discordFetch = options.fetch ?? fetch;

  router.post('/api/token', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const code = req.body?.code;
    const guildId = req.body?.guildId;
    if (typeof code !== 'string' || !code.trim()) {
      return res.status(400).json({ error: 'missing_code' });
    }
    if (!isDiscordId(guildId)) {
      return res.status(400).json({ error: 'guild_context_required' });
    }

    try {
      const verified = await exchangeAndVerifyDiscordIdentity(
        code,
        guildId,
        clientId,
        clientSecret,
        discordFetch,
      );
      const sessionToken = sessions.create(verified.context);

      // The access token is returned only for DiscordSDK.authenticate(). The
      // V2 socket receives a separate opaque, server-resolved session token.
      return res.json({
        access_token: verified.accessToken,
        v2_session_token: sessionToken,
      });
    } catch (error) {
      if (error instanceof DiscordAuthError) {
        return res.status(error.status).json({ error: error.code });
      }
      return res.status(502).json({ error: 'discord_verification_unavailable' });
    }
  });

  // Keep images on the Activity's mapped origin. Never forward user credentials to the CDN.
  router.get('/api/avatars/:id/:hash.png', async (req, res) => {
    const { id, hash } = req.params;
    if (!isDiscordId(id) || !/^(?:a_)?[a-f0-9]{32}$/.test(hash)) return res.sendStatus(404);
    try {
      const image = await discordFetch(`https://cdn.discordapp.com/avatars/${id}/${hash}.png?size=128`, {
        redirect: 'error', signal: AbortSignal.timeout(5000),
      });
      if (!image.ok || image.headers.get('content-type') !== 'image/png') return res.sendStatus(404);
      return res.type('png').set('Cache-Control', 'private, no-store')
        .send(Buffer.from(await image.arrayBuffer()));
    } catch {
      return res.sendStatus(502);
    }
  });

  router.get('/health', (_req, res) => res.json({ ok: true }));

  return router;
}

async function exchangeAndVerifyDiscordIdentity(
  code: string,
  candidateGuildId: string,
  clientId: string,
  clientSecret: string,
  discordFetch: DiscordFetch,
): Promise<Readonly<{
  accessToken: string;
  context: Readonly<{ userId: string; guildId: string; displayName: string; avatarUrl?: string }>;
}>> {
  const tokenResponse = await discordFetch(`${DISCORD_API}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'authorization_code',
      code,
    }),
  });

  if (!tokenResponse.ok) {
    throw new DiscordAuthError(401, 'discord_authorization_invalid');
  }
  const tokenData = (await tokenResponse.json()) as TokenResponse;
  if (typeof tokenData.access_token !== 'string' || !tokenData.access_token) {
    throw new DiscordAuthError(401, 'discord_authorization_invalid');
  }
  const accessToken = tokenData.access_token;

  const userResponse = await discordFetch(`${DISCORD_API}/users/@me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!userResponse.ok) {
    throw new DiscordAuthError(401, 'discord_identity_verification_failed');
  }
  const user = parseDiscordUser(await userResponse.json());

  const isMember = await verifyGuildMembership(
    accessToken,
    candidateGuildId,
    discordFetch,
  );
  if (!isMember) {
    throw new DiscordAuthError(403, 'discord_guild_membership_required');
  }

  return {
    accessToken,
    context: {
      userId: user.id,
      // This candidate comes from discordSdk.guildId and is checked against
      // Discord's guild list for the verified user. Discord exposes no
      // server-verifiable claim here that proves it is the Activity's launch guild.
      guildId: candidateGuildId,
      displayName: user.global_name?.trim() || user.username,
      ...(user.avatar && { avatarUrl: `/api/avatars/${user.id}/${user.avatar}.png` }),
    },
  };
}

async function verifyGuildMembership(
  accessToken: string,
  candidateGuildId: string,
  discordFetch: DiscordFetch,
): Promise<boolean> {
  let after: string | undefined;

  for (let pageIndex = 0; pageIndex < MAX_GUILD_PAGES; pageIndex += 1) {
    const url = new URL(`${DISCORD_API}/users/@me/guilds`);
    url.searchParams.set('limit', String(GUILD_PAGE_SIZE));
    if (after) url.searchParams.set('after', after);

    const response = await discordFetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) {
      throw new DiscordAuthError(502, 'discord_guild_verification_unavailable');
    }

    const page = await response.json() as unknown;
    if (!Array.isArray(page)) {
      throw new DiscordAuthError(502, 'discord_guild_verification_unavailable');
    }

    if (page.some((entry) => isRecord(entry) && entry.id === candidateGuildId)) {
      return true;
    }
    if (page.length < GUILD_PAGE_SIZE) return false;

    const lastGuildId = page[page.length - 1];
    if (!isRecord(lastGuildId) || !isDiscordId(lastGuildId.id) || lastGuildId.id === after) {
      throw new DiscordAuthError(502, 'discord_guild_verification_unavailable');
    }
    after = lastGuildId.id;
  }

  // Fail closed if the guild list is unusually large rather than issuing an
  // unbounded number of Discord API requests for one OAuth authorization.
  throw new DiscordAuthError(502, 'discord_guild_verification_unavailable');
}

function parseDiscordUser(value: unknown): DiscordOAuthUser {
  if (
    !isRecord(value) ||
    !isDiscordId(value.id) ||
    typeof value.username !== 'string' ||
    !value.username.trim() ||
    (value.global_name !== undefined &&
      value.global_name !== null &&
      typeof value.global_name !== 'string')
  ) {
    throw new DiscordAuthError(401, 'discord_identity_verification_failed');
  }

  return {
    id: value.id,
    username: value.username,
    ...(typeof value.avatar === 'string' && /^[\w-]+$/.test(value.avatar) && { avatar: value.avatar }),
    ...(typeof value.global_name === 'string' ? { global_name: value.global_name } : {}),
  };
}

function isDiscordId(value: unknown): value is string {
  return typeof value === 'string' && /^\d{17,20}$/.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
