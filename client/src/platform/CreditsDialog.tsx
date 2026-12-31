import { useState, type MouseEvent } from "react";
import { useMessages } from "../shared/i18n/locale";
import { zhHK } from "../shared/i18n/messages";
import type { OpenExternalLink } from "../shared/policyLinks";
import { Modal } from "./GameDialogs";
import styles from "./V2Platform.module.css";

const cc0 = "https://creativecommons.org/publicdomain/zero/1.0/";
const sections = [
  { en: "Game artwork", hk: "遊戲美術", items: [
    { en: "Big Two", hk: "鋤大Dee", author: "Gaspar Zaldo", source: "https://unsplash.com/photos/a-person-holding-four-playing-cards-in-their-hands-c4zxHt2pu_o", licence: "Unsplash License", licenceUrl: "https://unsplash.com/license" },
    { en: "Hong Kong Mahjong", hk: "香港麻雀", author: "Lian Jiayuan", source: "https://commons.wikimedia.org/wiki/File:Mahjong_Tiles_(195606345).jpeg", licence: "CC0 1.0", licenceUrl: cc0 },
    { en: "Blackjack", hk: "Blackjack", author: "Michał Parzuchowski", source: "https://commons.wikimedia.org/wiki/File:Gda%C5%84sk,_Poland_(Unsplash_GikVY_KS9vQ).jpg", licence: "CC0 1.0", licenceUrl: cc0 },
    { en: "Fried egg", hk: "荷包蛋", author: "gnokii / OpenClipart", source: "https://commons.wikimedia.org/wiki/File:Fried-egg.svg", licence: "CC0 1.0", licenceUrl: cc0 },
  ] },
  { en: "Audio", hk: "音效與音樂", items: [
    { en: "Casino Audio 1.1", hk: "Casino Audio 1.1", author: "Kenney Vleugels", source: "https://kenney.nl/assets/casino-audio", licence: "CC0 1.0", licenceUrl: cc0 },
    { en: "Puzzle & Casual Game Music", hk: "Puzzle & Casual Game Music", author: "SounovaMusic", source: "https://pixabay.com/music/happy-childrens-tunes-puzzle-amp-casual-game-music-460543/", licence: "Pixabay Content License", licenceUrl: "https://pixabay.com/service/license-summary/" },
  ] },
  { en: "Bot projects", hk: "電腦玩家項目", items: [
    { en: "Big Two professional model", hk: "鋤大Dee 專業模型", author: "Xavion Mirchandani", source: "https://github.com/XavionM/Big_Two", licence: "MIT", licenceUrl: "https://github.com/XavionM/Big_Two/blob/4907fa21f3db0ee6e9b55240ddd446d70e287a80/LICENSE" },
    { en: "Mahjong Bot runtime", hk: "麻雀 Bot runtime", author: "Eugene Cheung", source: "https://github.com/eugene-cheung/mahjong-bot", licence: "MIT (runtime)", licenceUrl: "https://github.com/eugene-cheung/mahjong-bot/blob/26eb49f35b748e5cc2aa3cd6e496b947120a9239/LICENSE" },
  ] },
] as const;

export function CreditsLink({ open }: { open: () => void }) {
  const hk = useMessages() === zhHK;
  return <button type="button" className={styles.creditsLink} onClick={open}>{hk ? "素材鳴謝" : "Credits"}</button>;
}

export function CreditsDialog({ close, openExternalLink }: { close: () => void; openExternalLink?: OpenExternalLink }) {
  const t = useMessages(), hk = t === zhHK;
  const [nativeLinks, setNativeLinks] = useState(false);
  function follow(event: MouseEvent<HTMLAnchorElement>, url: string) {
    if (nativeLinks || !openExternalLink || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    // Do not bypass a declined Discord confirmation; only fall back on unsupported RPC.
    void openExternalLink({ url }).catch(()=>setNativeLinks(true));
  }
  function link(url: string, label: string) {
    return <a href={url} target="_blank" rel="noopener noreferrer" onClick={event=>follow(event,url)}>{label}</a>;
  }
  return <Modal title={hk ? "素材鳴謝" : "Credits"} close={close}>
    <div className={styles.creditsList}>
      {sections.map(section=><section key={section.en}><h3>{hk ? section.hk : section.en}</h3>
        <ul>{section.items.map(item=><li key={item.source}>
          <strong>{hk ? item.hk : item.en}</strong>
          <small>{item.author} · {link(item.source,hk ? "來源" : "Source")} · {link(item.licenceUrl,item.licence)}</small>
        </li>)}</ul>
      </section>)}
      {nativeLinks && <span role="status">{t.legalLinkFallback}</span>}
    </div>
  </Modal>;
}
