import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { LegalLinks } from "../../client/src/shared/LegalLinks";
import { POLICY_URLS, requestPolicyLink } from "../../client/src/shared/policyLinks";
import { LocaleContext } from "../../client/src/shared/i18n/locale";
import { en, zhHK } from "../../client/src/shared/i18n/messages";

test("both locales expose direct legal URLs with safe external anchor attributes", () => {
  for (const t of [en, zhHK]) {
    const html = renderToStaticMarkup(createElement(LocaleContext.Provider,
      { value: { t, preference: "auto", change: vi.fn() } },
      createElement(LegalLinks, {})));
    expect(html).toContain(t.legalInformation);
    expect(html).toContain(t.termsOfService);
    expect(html).toContain(t.privacyPolicy);
    for (const url of Object.values(POLICY_URLS)) {
      expect(html).toContain(`href="${url}" target="_blank" rel="noopener noreferrer"`);
    }
  }
});

test("Discord receives the approved URL only; declined prompts are not bypassed", async () => {
  for (const opened of [true, false, null]) {
    const sdk = vi.fn(async () => ({ opened }));
    expect(await requestPolicyLink(sdk, POLICY_URLS.privacy)).toBe(true);
    expect(sdk).toHaveBeenCalledExactlyOnceWith({ url: POLICY_URLS.privacy });
  }
  const unsupported = vi.fn(async () => { throw new Error("unsupported command"); });
  expect(await requestPolicyLink(unsupported, POLICY_URLS.terms)).toBe(false);
});

test("static policy pages have resolved public details, working relative links and no scripts", () => {
  const docs = resolve(__dirname, "../../docs");
  for (const name of ["index.html", "terms/index.html", "privacy/index.html"]) {
    const file = resolve(docs, name);
    const text = readFileSync(file, "utf8");
    expect(text).not.toMatch(/\{\{[^}]+\}\}/);
    expect(text).not.toMatch(/<script\b/i);
    if (name !== "index.html") {
      expect(text).toContain("Tam Tsz Wai");
      expect(text).toContain("mailto:privacy@icytalenty.uk");
      expect(text).toContain("2026-12-29");
      expect(text).toContain('lang="en"');
    }
    const localLinks = [...text.matchAll(/href="(\.{1,2}\/[^"]*)"/g)].map(match => match[1]);
    expect(localLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of localLinks) {
      expect(existsSync(resolve(dirname(file), link, "index.html"))).toBe(true);
    }
  }
  const privacy = readFileSync(resolve(docs, "privacy/index.html"), "utf8");
  expect(privacy).toContain("AES-256-GCM");
  expect(privacy).toContain("Cloudflare Email Routing");
  expect(privacy).toContain("Microsoft Outlook");
  expect(privacy).toContain("up to three 10 MB files");
  expect(privacy).toContain("account ID in local browser storage");
});
