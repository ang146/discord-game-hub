import type { DiscordSDK } from "@discord/embedded-app-sdk";

const base = "https://ang146.github.io/discord-game-hub";
export const POLICY_URLS = {
  terms: base + "/terms/",
  privacy: base + "/privacy/",
} as const;

export type OpenExternalLink = DiscordSDK["commands"]["openExternalLink"];

// A rejected RPC (e.g. an older Discord host) enables the normal anchor fallback.
// A resolved RPC, even opened:false, is handled by Discord; never bypass a declined prompt.
export async function requestPolicyLink(
  openExternalLink: OpenExternalLink,
  url: (typeof POLICY_URLS)[keyof typeof POLICY_URLS],
): Promise<boolean> {
  try {
    await openExternalLink({ url });
    return true;
  } catch {
    return false;
  }
}
