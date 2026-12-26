import { useContext, useState } from "react";
import { SpeakingUsers } from "./useVoiceState";
import { useMessages } from "../shared/i18n/locale";
import { EggTargets } from "./eggThrows";

type Props = {
  userId?: string;
  className: string;
  displayName: string;
  src?: string;
};

export function V2Avatar({ userId, className, displayName, src }: Props) {
  const speakers = useContext(SpeakingUsers);
  const eggs = useContext(EggTargets);
  const t = useMessages();
  const [failed, setFailed] = useState<string>();
  const avatar = src && src !== failed
    ? <img src={src} alt="" onError={() => setFailed(src)} />
    : Array.from(displayName)[0]?.toUpperCase();
  const props = { className, "data-avatar": userId, "data-speaking": userId && speakers.has(userId) };
  if (userId && eggs?.canTarget(userId)) {
    const label = t.throwEgg(displayName);
    return <button {...props} type="button" title={label} aria-label={label}
      onClick={() => eggs.send(userId)}>{avatar}</button>;
  }
  return <span {...props} aria-hidden="true">{avatar}</span>;
}
