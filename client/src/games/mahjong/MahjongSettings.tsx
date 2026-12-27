import { useState } from "react";
import { useMessages } from "../../shared/i18n/locale";
import { zhHK } from "../../shared/i18n/messages";
import type { V2JsonValue } from "../../platform/types";
import styles from "../../platform/V2Platform.module.css";

type Config = Record<string,V2JsonValue>;

// Each unresolved house variant must be selected explicitly in the internal room.
const fields: [string,string,string, ...[V2JsonValue,string,string][]][] = [
  ["initialDealer","起莊座位","First dealer",...[0,1,2,3].map((n):[number,string,string]=>[n,String(n+1),String(n+1)])],
  ["circles","圈數","Circles",...[1,2,4].map((n):[number,string,string]=>[n,String(n),String(n)])],
  ["scoring.minimum","起糊","Minimum fan",[0,"雞糊","0"],[1,"1","1"],[3,"3","3"],[5,"5","5"]],
  ["scoring.cap","爆棚","Fan cap",...[4,8,10,13,18,30].map((n):[number,string,string]=>[n,String(n),String(n)]),["unlimited","無上限","Unlimited"]],
  ["flowers","花牌","Flowers",[false,"無花牌","Off"],[{sevenBypassesMinimum:false},"七花要夠番","Seven requires minimum"],[{sevenBypassesMinimum:true},"七花免起糊限制","Seven ignores minimum"]],
  ["payment.ladder","辣上","Ladder",["half","半辣上","Half"],["full","全辣上","Full"]],
  ["payment.discard","出銃","Discard payment",["half","半銃","Half"],["full","全銃","Full"]],
  ["passedWin","過水","Passed win",["sameTile","同一隻","Same tile"],["allDiscards","全部棄牌","All discards"]],
  ["scoring.profile","番表","Fan profile",["house","自訂","House"],["research","參考","Reference"]],
  ["scoring.pairs","七對子","Seven pairs",["distinctPairs","七款","Distinct"],["twoPairs","四隻當兩對","Quad counts twice"]],
  ["scoring.smallWinds","小四喜","Little four winds",["off","不計","Off"],["ordinary6","6 番","6 fan"],["fixed10","固定 10 番","Fixed 10"]],
  ["scoring.fourConcealed","四暗刻","Four concealed", [false,"不計","Off"],[true,"計","On"]],
  ["scoring.fullFlowerSet","一台花","Flower set",[null,"不計","Off"],[1,"1","1"],[2,"2","2"]],
];

export function MahjongSettings({ config, save, disabled }: {
  config: Readonly<Record<string,unknown>>;
  save: (value: Config) => Promise<unknown>;
  disabled: boolean;
}) {
  const hk = useMessages() === zhHK;
  const [pending,setPending] = useState(false);
  const [error,setError] = useState(false);
  return <form onSubmit={async event => {
    event.preventDefault();
    if (pending || disabled) return;
    const data = new FormData(event.currentTarget);
    const scoring: Config = {}, payment: Config = {};
    const result: Config = {scoring,payment};
    for (const [path] of fields) {
      const raw = data.get(path);
      if (!raw || typeof raw !== "string") return;
      const [group,key] = path.split(".");
      const target = group === "scoring" ? scoring : group === "payment" ? payment : result;
      if (raw !== "null") target[key ?? group] = JSON.parse(raw);
    }
    setPending(true);
    setError(false);
    try { await save(result); } catch { setError(true); } finally { setPending(false); }
  }}>
    {fields.map(([path,zh,en,...options]) => {
      const [group,key] = path.split(".");
      const obj = config[group];
      const value = !key ? obj : obj && typeof obj === "object" ? Reflect.get(obj,key) : undefined;
      const empty = path === "scoring.fullFlowerSet" && obj ? "null" : "";
      return <label className={styles.fieldLabel} key={path}>{hk ? zh : en}
        <select name={path} required disabled={pending || disabled} defaultValue={JSON.stringify(value) ?? empty}>
          <option value="">—</option>
          {options.map(([v,h,e]) => <option key={JSON.stringify(v)} value={JSON.stringify(v)}>{hk ? h : e}</option>)}
        </select>
      </label>;
    })}
    {error && <span role="alert">{hk ? "未能儲存設定" : "Could not save settings"}</span>}
    {!disabled && <button className={styles.primaryButton} disabled={pending}>{hk ? "儲存設定" : "Save settings"}</button>}
  </form>;
}
