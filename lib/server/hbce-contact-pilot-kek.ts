import "server-only";
import {createHash,hkdfSync} from "node:crypto";
import type {ContactObjectKek} from "./hbce-contact-object-custody";

// Derive a distinct key per onboarding scope from the pilot root.
// This is not a tenant KMS or a generational key registry.
export function withPilotContactKek<T>(scopeId:string,run:(kek:ContactObjectKek)=>T):T {
  const rootHex=process.env.HBCE_CONTACT_CUSTODY_KEY;
  const rootId=process.env.HBCE_CONTACT_CUSTODY_KEY_ID;
  if(!/^[A-Za-z0-9._:-]{1,160}$/.test(scopeId)||!rootId||
    !/^[A-Za-z0-9._:-]{1,160}$/.test(rootId)||!rootHex||!/^[0-9a-f]{64}$/.test(rootHex))throw Error("PILOT_OBJECT_KEY_UNAVAILABLE");
  const root=Buffer.from(rootHex,"hex");
  let key:Buffer|undefined;
  try {
    const info=Buffer.from(JSON.stringify(["HBCE-PILOT-CONTACT-KEK-v1",rootId,scopeId]),"utf8");
    key=Buffer.from(hkdfSync("sha256",root,Buffer.alloc(0),info,32));
    const keyId="PILOT-KEK-"+createHash("sha256").update(info).digest("hex");
    return run({scopeId,keyId,key});
  }finally{root.fill(0);key?.fill(0);}
}
