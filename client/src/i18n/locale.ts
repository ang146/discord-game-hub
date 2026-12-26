import { createContext, useContext } from "react";
import { en, type Locale, type Messages } from "./messages";

export type Preference = Locale | "auto";

export function discordLocale(tag: string): Locale {
  return /^zh-(hk|tw|hant)(-|$)/i.test(tag.replaceAll("_", "-")) ? "zh-HK" : "en";
}

export async function readDiscordLocale(commands: { userSettingsGetLocale(): Promise<{ locale: string }> }) {
  try {
    return discordLocale((await commands.userSettingsGetLocale()).locale);
  } catch {
    return "en";
  }
}

function storageKey(userId: string) {
  return "v2.locale." + userId;
}

export function readPreference(userId: string): Preference {
  try {
    const saved = localStorage.getItem(storageKey(userId));
    if (saved === "zh-HK" || saved === "en") return saved;
  } catch {
    // Embedded storage can be unavailable.
  }
  return "auto";
}

export function savePreference(userId: string, preference: Preference) {
  try {
    if (preference === "auto") localStorage.removeItem(storageKey(userId));
    else localStorage.setItem(storageKey(userId), preference);
  } catch {
    // The current Activity can still switch languages in memory.
  }
}

export const LocaleContext = createContext<{
  t: Messages;
  preference: Preference;
  change: (value: Preference) => void;
}>({ t: en, preference: "auto", change: () => {} });

export function useMessages() {
  return useContext(LocaleContext).t;
}
