import { useState } from "react";
import { useMessages } from "../../shared/i18n/locale";
import { zhHK } from "../../shared/i18n/messages";
import type { V2JsonValue } from "../../platform/types";
import { RadioGroup } from "../../platform/GameDialogs";
import styles from "../../platform/V2Platform.module.css";

type Config = Record<string,V2JsonValue>;
export function MahjongSettings({ config, save, disabled, cancel }: {
  config: Readonly<Record<string,unknown>>; save: (value: Config) => Promise<unknown>; disabled:boolean; cancel:()=>void;
}) {
  const hk = useMessages() === zhHK;
  const scoring = config.scoring as Config | undefined, payment = config.payment as Config | undefined;
  const [circles,setCircles] = useState(Number(config.circles ?? 1));
  const [minimum,setMinimum] = useState(Number(scoring?.minimum ?? 0));
  const [cap,setCap] = useState<number|string>(typeof scoring?.cap === "number" ? scoring.cap : scoring?.cap === "unlimited" ? "unlimited" : 13);
  const [flowers,setFlowers] = useState(config.flowers !== false);
  const [ladder,setLadder] = useState(payment?.ladder === "full" ? "full" : "half");
  const [discard,setDiscard] = useState(payment?.discard === "half" ? "half" : "full");
  const [pending,setPending] = useState(false), [error,setError] = useState(false);
  const locked = pending || disabled;
  return <form onSubmit={async event=>{
    event.preventDefault(); if(locked) return;
    setPending(true);setError(false);
    try {
      await save({ circles, flowers:flowers?{sevenBypassesMinimum:true}:false, passedWin:"sameTile",
        scoring:{minimum,cap,profile:"house",pairs:"distinctPairs",smallWinds:"ordinary6",fourConcealed:true,fullFlowerSet:2},
        payment:{ladder,discard} });
      cancel();
    } catch {setError(true);} finally {setPending(false);}
  }}>
    <RadioGroup title={hk?"圈數":"Circles"} value={circles} options={[[1,"1"],[2,"2"],[4,"4"]]} onChange={setCircles} disabled={locked}/>
    <RadioGroup title={hk?"起糊":"Minimum fan"} value={minimum} options={[[0,hk?"雞":"0"],[1,"1"],[3,"3"],[5,"5"]]} onChange={setMinimum} disabled={locked}/>
    <RadioGroup<number|string> title={hk?"爆棚":"Fan cap"} value={cap} options={[[8,"8"],[13,"13"],[18,"18"],["unlimited",hk?"無上限":"Unlimited"]]} onChange={setCap} disabled={locked}/>
    <RadioGroup title={hk?"花牌":"Flowers"} value={flowers} options={[[true,hk?"有花":"On"],[false,hk?"無花":"Off"]]} onChange={setFlowers} disabled={locked}/>
    <RadioGroup title={hk?"辣上":"Ladder"} value={ladder} options={[["half",hk?"半辣":"Half"],["full",hk?"全辣":"Full"]]} onChange={setLadder} disabled={locked}/>
    <RadioGroup title={hk?"銃":"Discard payment"} value={discard} options={[["half",hk?"半銃":"Half"],["full",hk?"全銃":"Full"]]} onChange={setDiscard} disabled={locked}/>
    {error && <p role="alert">{hk?"未能儲存設定":"Could not save settings"}</p>}
    <div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={cancel}>{disabled?(hk?"關閉":"Close"):(hk?"取消":"Cancel")}</button>
      {!disabled && <button className={styles.primaryButton} disabled={pending}>{hk?"儲存設定":"Save settings"}</button>}</div>
  </form>;
}
