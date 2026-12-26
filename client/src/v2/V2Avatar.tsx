import { useContext, useState } from "react";
import { SpeakingUsers } from "../hooks/useVoiceState";

type Props = {
  userId?: string;
  className: string;
  displayName: string;
  src?: string;
};

export function V2Avatar({ userId, className, displayName, src }: Props) {
  const speakers = useContext(SpeakingUsers);
  const [failed, setFailed] = useState<string>();
  return (
    <span className={className} data-speaking={userId && speakers.has(userId)} aria-hidden="true">
      {src && src !== failed
        ? <img src={src} alt="" onError={() => setFailed(src)} />
        : Array.from(displayName)[0]?.toUpperCase()}
    </span>
  );
}
