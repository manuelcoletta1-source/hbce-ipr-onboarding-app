import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';

// Node 24 harness. No connection to Neon. Use the actual authority, token and cookie modules.
const repo = new URL('../../lib/server/neon-onboarding-session-repository.ts',import.meta.url);
const idle = readFileSync(repo,'utf8').match(/ONBOARDING_SESSION_IDLE_TTL_SECONDS\s*=\s*([0-9_]+)/)[1];
const hooks=registerHooks({
  resolve(name,ctx,next) {
    if(name==='server-only') return {shortCircuit:true,url:'data:text/javascript,export {}'};
    if(name.startsWith('@/lib/server/')) return {shortCircuit:true,url:new URL('../../'+name.slice(2)+'.ts',import.meta.url).href};
    return next(name,ctx);
  },
  load(url,ctx,next) {
    if(url===repo.href) return {shortCircuit:true,format:'module',source:
      'export const ONBOARDING_SESSION_IDLE_TTL_SECONDS='+idle+'; export function createNeonOnboardingSessionRepository(){throw Error("offline")}'}; 
    return next(url,ctx);
  }
});
const {inspectRegistration}=await import('../../lib/server/inspect-registration.ts');
hooks.deregister();
const token=randomBytes(32).toString('base64url');
const hash=createHash('sha256').update(token).digest('hex');
const now=()=>new Date(3600000).toISOString();
const valid={session:{subjectId:'s',onboardingId:'o',sessionId:'i',tokenSha256:hash,
  issuedState:'STARTED',issuedAt:new Date(0).toISOString(),absoluteExpiresAt:new Date(7200000).toISOString()},
  rotated:false,revoked:false,expiredEvent:false,lastActivityAt:now(),contactVerified:false};
const run=state=>inspectRegistration(token,{async getByTokenSha256(key){assert.equal(key,hash);return state}},now);
test('first visit',async()=>assert.equal(await inspectRegistration(undefined),'NEW'));
test('unusable cookie',async()=>assert.equal(await inspectRegistration('bad'),'RESTART'));
test('offline',async()=>assert.equal(await inspectRegistration(token),'HOLD'));
test('unknown',async()=>assert.equal(await run(null),'RESTART'));
test('resume',async()=>assert.equal(await run(valid),'RESUME'));
for(const flag of ['rotated','revoked','expiredEvent'])
  test(flag,async()=>assert.equal(await run({...valid,[flag]:true}),'RESTART'));
test('idle',async()=>assert.equal(await run({...valid,lastActivityAt:new Date(0).toISOString()}),'RESTART'));
for(const [field,value,out] of [['tokenSha256','mismatch','HOLD'],['issuedState','CONTACT_VERIFIED','HOLD'],
 ['issuedState','unknown','HOLD'],['absoluteExpiresAt',now(),'RESTART'],['issuedAt','bad','HOLD']]){
  test(field+' '+out,async()=>assert.equal(await run({...valid,session:{...valid.session,[field]:value}}),out));
}
