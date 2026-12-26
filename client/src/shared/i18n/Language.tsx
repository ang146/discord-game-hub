import { useContext, useEffect, useState, type ReactNode } from "react";
import type { DiscordSDK } from "@discord/embedded-app-sdk";
import { messages, type Locale } from "./messages";
import { LocaleContext, readDiscordLocale, readPreference, savePreference, type Preference } from "./locale";

type Props = {
  userId?: string;
  sdk?: Pick<DiscordSDK, "commands">;
  children: ReactNode;
};

export function LanguageProvider({ userId, sdk, children }: Props) {
  const [preference, setPreference] = useState<Preference>(() => userId ? readPreference(userId) : "auto");
  const [automatic, setAutomatic] = useState<Locale>("en");
  const locale = preference === "auto" ? automatic : preference;
  const t = messages[locale];

  useEffect(() => {
    if (!sdk || preference !== "auto") return;
    let active = true;
    void readDiscordLocale(sdk.commands).then(value => {
      if (active) setAutomatic(value);
    });
    return () => { active = false; };
  }, [sdk, preference]);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = t.game;
  }, [locale, t]);

  function change(value: Preference) {
    setPreference(value);
    if (userId) savePreference(userId, value);
  }

  return <LocaleContext.Provider value={{ t, preference, change }}>{children}</LocaleContext.Provider>;
}

export function LanguageSelect({ className }: { className?: string }) {
  const { t, preference, change } = useContext(LocaleContext);
  return (
    <select className={className} aria-label={t.language} value={preference}
      onChange={event => {
        const value = event.target.value;
        if (value === "auto" || value === "en" || value === "zh-HK") change(value);
      }}>
      <option value="auto">{t.automatic}</option>
      <option value="zh-HK" lang="zh-HK">繁體中文</option>
      <option value="en" lang="en">English</option>
    </select>
  );
}
