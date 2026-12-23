import test from 'node:test';
import assert from 'node:assert/strict';
import {planService} from '../lib/server/ipr-service-choice.mjs';

const common = { session:'PASS', holderBinding:'PASS', c07Signature:'PASS', c07Validity:'PASS',
  c07NotRevoked:'PASS', c07CycleAndEvidence:'PASS', workspaceMembership:'PASS',
  serviceEntitlement:'PASS' };
const ai = {...common,explicitAiChoice:'PASS',runtimePermission:'PASS'};
for(const service of ['decision-proof','joker-c2']){
  const input = service === 'joker-c2' ? ai : common;
  test(service+' routing only',()=>assert.deepEqual(planService(service,input),
    {route:service,reason:'ELIGIBLE_FOR_SERVICE_REVIEW'}));
  for(const key of Object.keys(input)){
    test(service+' requires '+key,()=>{
      for(const value of ['DENY','UNKNOWN',true,undefined]){
        const data = {...input,role:'president',[key]:value};
        if(value===undefined) delete data[key];
        assert.equal(planService(service,data).route,null);
      }
    });
  }
}
test('AI disabled preserves manual route',()=>assert.equal(
  planService('decision-proof',{...common,runtimePermission:'DENY'}).route,'decision-proof'));
test('unknown service',()=>assert.equal(planService('other',ai).route,null));
test('no evidence',()=>assert.equal(planService('decision-proof',null).route,null));
