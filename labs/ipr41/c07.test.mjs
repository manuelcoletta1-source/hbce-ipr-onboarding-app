import {spawnSync} from 'node:child_process';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gates,labIdentity,openLab,signLab,issueLab,verifyLab} from './c07.mjs';

function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'hbce-c07-'));
  const f={file:join(dir,'registry.sqlite')};
  f.db=openLab(f.file);
  t.after(()=>{if(f.db.isOpen) f.db.close();rmSync(dir,{recursive:true,force:true})});
  const ctx=f.ctx={subject:'LAB-person',tenant:'LAB-studio',enrollment:'LAB-cycle',
    ipr:'LAB-ipr',policy:'LAB-p1',credential:'LAB-credential',now:100,
    labApproved:true,trust:new Map(),status:new Map([['LAB-credential','ACTIVE']])};
  const keys=f.keys={};
  for(const g of [...gates,'C07']){
    const pair=generateKeyPairSync('ed25519');
    ctx.trust.set('LAB-'+g,pair.publicKey);
    keys[g]=pair.privateKey;
  }
  f.e=gates.map(gate=>{
    const id='LAB-E-'+gate;
    ctx.status.set(id,'ACTIVE');
    return signLab({...labIdentity(ctx),gate,id,issuedAt:90,expiresAt:200,
      sourceDigest:createHash('sha256').update('synthetic-'+gate).digest('hex'),
      issuer:'LAB-'+gate,result:'PASS'},keys[gate]);
  });
  f.issue=()=>issueLab(f.db,f.e,ctx,keys.C07);
  f.check=cert=>{
    const status=new Map(ctx.status);
    const state=f.db.prepare('SELECT state FROM lab_status WHERE id=?').get(cert.body.id)?.state;
    status.set(cert.body.id,state);
    return verifyLab(cert,f.e,{...ctx,status});
  };
  return f;
}
test('signed composite survives reopen, one audit and one certificate',t=>{
  const f=fixture(t),cert=f.issue();
  f.db.close();f.db=openLab(f.file);
  assert.deepEqual(f.issue(),cert);
  assert.equal(f.check(JSON.parse(JSON.stringify(cert))),'LAB_VERIFIED_NO_GRANT');
  for(const name of ['lab_cert','lab_status','lab_audit'])
    assert.equal(f.db.prepare('SELECT count(*) n FROM '+name).get().n,1);
});
for(const [name,change] of Object.entries({
  missing:f=>f.e.pop(), duplicate:f=>f.e[2]=f.e[1], order:f=>f.e.reverse(),
  tamper:f=>f.e[0].body.expiresAt++, wrongSigner:f=>f.ctx.trust.set('LAB-C02',f.ctx.trust.get('LAB-C01')),
  revoked:f=>f.ctx.status.set(f.e[0].body.id,'REVOKED'),
  unknown:f=>f.ctx.status.delete(f.e[1].body.id),
  expired:f=>f.ctx.now=200, future:f=>f.ctx.now=89,
  credential:f=>f.ctx.status.delete(f.ctx.credential),
  approval:f=>f.ctx.labApproved=false,
  incorrectKey:f=>f.keys.C07=f.keys.C01,
  auditFailure:f=>f.db.exec("CREATE TRIGGER stop BEFORE INSERT ON lab_audit BEGIN SELECT RAISE(ABORT,'STOP'); END"),
  ...Object.fromEntries(['subject','tenant','enrollment','policy','ipr','credential','result'].map(field=>
    [field,f=>f.e[0]=signLab({...f.e[0].body,[field]:'LAB-other'},f.keys.C01)]))
})){
  test('no issue on '+name,t=>{
    const f=fixture(t);change(f);
    assert.throws(f.issue);
    for(const table of ['lab_cert','lab_audit','lab_status'])
      assert.equal(f.db.prepare('SELECT count(*) n FROM '+table).get().n,0);
  });
}
test('post-issue tampering and validly re-signed evidence replacement',t=>{
  const f=fixture(t),cert=f.issue(),copy=structuredClone(cert);
  copy.body.version++;
  assert.throws(()=>f.check(copy));
  f.e[0]=signLab({...f.e[0].body,issuedAt:89},f.keys.C01);
  assert.throws(()=>f.check(cert));assert.throws(f.issue);
});
test('revocation blocks verification and retry',t=>{
  const f=fixture(t),cert=f.issue();
  f.db.exec("UPDATE lab_status SET state='REVOKED'");
  assert.throws(()=>f.check(cert));assert.throws(f.issue);
});

test('second process verifies public evidence offline, no signing keys', t=>{
  const f=fixture(t),cert=f.issue();
  const status=new Map(f.ctx.status);
  status.set(cert.body.id,f.db.prepare('SELECT state FROM lab_status WHERE id=?').get(cert.body.id).state);
  const external={...f.ctx,status:[...status],trust:[...f.ctx.trust].map(([id,k])=>
    [id,k.export({type:'spki',format:'pem'})])};
  const source=`
    import {createPublicKey} from 'node:crypto';
    import {readFileSync} from 'node:fs';
    import {verifyLab} from './c07.mjs';
    const {cert,evidence,context}=JSON.parse(readFileSync(0,'utf8'));
    context.status=new Map(context.status);
    context.trust=new Map(context.trust.map(([id,pem])=>[id,createPublicKey(pem)]));
    console.log(verifyLab(cert,evidence,context));
  `;
  const run=()=>spawnSync(process.execPath,['--input-type=module','-e',source],{
    cwd:new URL('.',import.meta.url),encoding:'utf8',env:{},
    input:JSON.stringify({cert,evidence:f.e,context:external})});
  const result=run();
  assert.equal(result.status,0,result.stderr);
  assert.equal(result.stdout.trim(),'LAB_VERIFIED_NO_GRANT');
  external.trust=[];
  assert.equal(run().status,1);
});
