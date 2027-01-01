import { useState } from "react";
import { useMessages } from "../../shared/i18n/locale";
import { zhHK } from "../../shared/i18n/messages";
import type { V2JsonValue } from "../../platform/types";
import { RadioGroup } from "../../platform/GameDialogs";
import styles from "../../platform/V2Platform.module.css";

import { normalizeMahjongConfiguration } from "./mahjongRoomConfig";

type Config = Record<string,V2JsonValue>;

export function MahjongConfigFields({config,change,disabled}:{config:Config;change:(config:Config)=>void;disabled:boolean}) {
  const hk=useMessages()===zhHK;
  const scoring=config.scoring as Config, payment=config.payment as Config;
  return <>
    <RadioGroup title={hk?"圈數":"Circles"} value={Number(config.circles)} options={[[1,"1"],[2,"2"],[4,"4"]]} onChange={circles=>change({...config,circles})} disabled={disabled}/>
    <RadioGroup title={hk?"起糊":"Minimum fan"} value={Number(scoring.minimum)} options={[[0,hk?"雞":"0"],[1,"1"],[3,"3"],[5,"5"]]} onChange={minimum=>change({...config,scoring:{...scoring,minimum}})} disabled={disabled}/>
    <RadioGroup<number|string> title={hk?"爆棚":"Fan cap"} value={scoring.cap as number|string} options={[[8,"8"],[13,"13"],[18,"18"],["unlimited",hk?"無上限":"Unlimited"]]} onChange={cap=>change({...config,scoring:{...scoring,cap}})} disabled={disabled}/>
    <RadioGroup title={hk?"花牌":"Flowers"} value={config.flowers!==false} options={[[true,hk?"有花":"On"],[false,hk?"無花":"Off"]]} onChange={flowers=>change({...config,flowers:flowers?{sevenBypassesMinimum:true}:false})} disabled={disabled}/>
    <RadioGroup title={hk?"辣上":"Ladder"} value={String(payment.ladder)} options={[["half",hk?"半辣":"Half"],["full",hk?"全辣":"Full"]]} onChange={ladder=>change({...config,payment:{...payment,ladder}})} disabled={disabled}/>
    <RadioGroup title={hk?"銃":"Discard payment"} value={String(payment.discard)} options={[["half",hk?"半銃":"Half"],["full",hk?"全銃":"Full"]]} onChange={discard=>change({...config,payment:{...payment,discard}})} disabled={disabled}/>
  </>;
}

export function MahjongSettings({config,save,disabled,cancel}:{
  config:Readonly<Record<string,unknown>>;save:(value:Config)=>Promise<unknown>;disabled:boolean;cancel:()=>void;
}) {
  const hk=useMessages()===zhHK;
  const [draft,setDraft]=useState(()=>normalizeMahjongConfiguration(config));
  const [pending,setPending]=useState(false),[error,setError]=useState(false);
  return <form onSubmit={async event=>{
    event.preventDefault();if(pending||disabled)return;setPending(true);setError(false);
    try {await save(draft);cancel();} catch {setError(true);} finally {setPending(false);}
  }}>
    <MahjongConfigFields config={draft} change={setDraft} disabled={pending||disabled}/>
    {error&&<p role="alert">{hk?"未能儲存設定":"Could not save settings"}</p>}
    <div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={cancel}>{disabled?(hk?"關閉":"Close"):(hk?"取消":"Cancel")}</button>
      {!disabled&&<button className={styles.primaryButton} disabled={pending}>{hk?"儲存設定":"Save settings"}</button>}</div>
  </form>;
}
