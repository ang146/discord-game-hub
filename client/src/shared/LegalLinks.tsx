import { useState, type MouseEvent } from "react";
import { POLICY_URLS, requestPolicyLink, type OpenExternalLink } from "./policyLinks";
import { useMessages } from "./i18n/locale";
import styles from "./styles/LegalLinks.module.css";

export function LegalLinks({ openExternalLink }: { openExternalLink?: OpenExternalLink }) {
  const t = useMessages();
  const [useNativeAnchor, setUseNativeAnchor] = useState(false);

  function follow(event: MouseEvent<HTMLAnchorElement>, url: (typeof POLICY_URLS)[keyof typeof POLICY_URLS]) {
    if (useNativeAnchor || typeof openExternalLink !== "function" ||
        event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    void requestPolicyLink(openExternalLink, url).then(handled => {
      if (!handled) setUseNativeAnchor(true);
    });
  }

  return (
    <nav className={styles.links} aria-label={t.legalInformation}>
      <a href={POLICY_URLS.terms} target="_blank" rel="noopener noreferrer"
        onClick={event => follow(event, POLICY_URLS.terms)}>{t.termsOfService}</a>
      <a href={POLICY_URLS.privacy} target="_blank" rel="noopener noreferrer"
        onClick={event => follow(event, POLICY_URLS.privacy)}>{t.privacyPolicy}</a>
      {useNativeAnchor && <span role="status" className={styles.notice}>{t.legalLinkFallback}</span>}
    </nav>
  );
}
