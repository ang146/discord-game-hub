import { useState } from "react";

type Props = {
  className: string;
  displayName: string;
  src?: string;
};

export function V2Avatar({ className, displayName, src }: Props) {
  const [failed, setFailed] = useState<string>();
  return (
    <span className={className} aria-hidden="true">
      {src && src !== failed
        ? <img src={src} alt="" onError={() => setFailed(src)} />
        : Array.from(displayName)[0]?.toUpperCase()}
    </span>
  );
}
