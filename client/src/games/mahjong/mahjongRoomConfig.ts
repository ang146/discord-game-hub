import type { V2JsonValue } from "../../platform/types";

type Config = Record<string,V2JsonValue>;
export function normalizeMahjongConfiguration(config: Readonly<Record<string,unknown>>): Config {
  const scoring = config.scoring as Config | undefined, payment = config.payment as Config | undefined;
  return {
    circles:Number(config.circles ?? 1), flowers:config.flowers!==false?{sevenBypassesMinimum:true}:false, passedWin:"sameTile",
    scoring:{minimum:Number(scoring?.minimum ?? 0),cap:typeof scoring?.cap === "number" ? scoring.cap : scoring?.cap === "unlimited" ? "unlimited" : 13,profile:"house",pairs:"distinctPairs",smallWinds:"ordinary6",fourConcealed:true,fullFlowerSet:2},
    payment:{ladder:payment?.ladder==="full"?"full":"half",discard:payment?.discard==="half"?"half":"full"},
  };
}
