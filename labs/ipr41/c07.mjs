import {createHash, randomUUID, sign, verify} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';

// LAB only. No HTTP entry point, production credentials or operational grants.
// Closed JSON subset: ASCII identifiers, safe integers, arrays and records.
export const gates = Object.freeze(['C01','C02','C03','C04','C05','C06']);
const profile = 'HBCE-IPR41-LAB-ONLY-1';
export function canonical(x) {
  if (typeof x === 'string') {
    assert(/^[A-Za-z0-9._:/+=-]{1,512}$/.test(x));
    return JSON.stringify(x);
  }
  if (Number.isSafeInteger(x)) return String(x);
  if (Array.isArray(x)) return '[' + Array.from(x,canonical).join(',') + ']';
  assert(x && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype);
  return '{' + Object.keys(x).sort().map(k=>canonical(k)+':'+canonical(x[k])).join(',') + '}';
}
const digest = x => ({algorithm:'SHA-256',value:createHash('sha256').update(canonical(x)).digest('hex')});
const input = body => Buffer.from(profile+'\0'+body.gate+'\0'+canonical(body));
function signatureOK(envelope,key) {
  assert.equal(key?.type,'public');
  assert.equal(key.asymmetricKeyType,'ed25519');
  const bytes = Buffer.from(envelope.signature,'base64');
  assert.equal(bytes.toString('base64'),envelope.signature);
  assert(verify(null,input(envelope.body),key,bytes),'INVALID_SIGNATURE');
}
export function signLab(body,key) {
  assert.equal(body.profile,profile);
  assert.equal(key.asymmetricKeyType,'ed25519');
  return {body,signature:sign(null,input(body),key).toString('base64')};
}
export function labIdentity(context) {
  const {subject,tenant,enrollment,ipr,policy,credential} = context;
  for(const id of [subject,tenant,enrollment,ipr,policy,credential])
    assert(typeof id==='string' && /^LAB-[A-Za-z0-9-]+$/.test(id),'LAB_ONLY');
  return {subject,tenant,enrollment,ipr,policy,credential,profile,algorithm:'Ed25519'};
}
function validateTime(body, now) {
  assert(Number.isSafeInteger(now) && Number.isSafeInteger(body.issuedAt)
    && Number.isSafeInteger(body.expiresAt) && body.issuedAt<=now && now<body.expiresAt,'TIME');
}
// Authority, time and status must come from the separate LAB harness.
function collect(evidence,ctx) {
  const identity=labIdentity(ctx);
  assert.equal(evidence.length,6);
  assert.equal(ctx.status.get(identity.credential),'ACTIVE','CREDENTIAL');
  const seen=new Set();
  return gates.map((gate,i)=>{
    const envelope=evidence[i], b=envelope.body;
    const {id,issuedAt,expiresAt,sourceDigest}=b;
    assert(typeof id==='string' && /^LAB-E-[A-Za-z0-9-]+$/.test(id) && !seen.has(id));
    seen.add(id);
    assert(typeof sourceDigest==='string' && /^[a-f0-9]{64}$/.test(sourceDigest));
    assert.deepEqual(b,{...identity,gate,id,issuedAt,expiresAt,sourceDigest,
      issuer:'LAB-'+gate,result:'PASS'});
    signatureOK(envelope,ctx.trust.get(b.issuer));
    validateTime(b,ctx.now);
    assert.equal(ctx.status.get(id),'ACTIVE','GATE_STATUS');
    return {gate,id,digest:digest(envelope)};
  });
}
function manifest(evidence,ctx,id,issuedAt) {
  const refs=collect(evidence,ctx);
  assert(evidence.every(e=>e.body.issuedAt<=issuedAt));
  assert(typeof id==='string' && /^LAB-C07-[a-f0-9-]{36}$/.test(id));
  return {...labIdentity(ctx),gate:'C07',issuer:'LAB-C07',version:1,id,
    issuedAt,expiresAt:Math.min(...evidence.map(e=>e.body.expiresAt)),
    statusRef:id,scope:'TEST_ONLY',refs};
}
function verifyStructure(cert,evidence,ctx) {
  signatureOK(cert,ctx.trust.get('LAB-C07'));
  assert.deepEqual(cert.body,manifest(evidence,ctx,cert.body.id,cert.body.issuedAt));
  validateTime(cert.body,ctx.now);
}
export function verifyLab(cert,evidence,ctx) {
  verifyStructure(cert,evidence,ctx);
  assert.equal(ctx.status.get(cert.body.id),'ACTIVE','C07_STATUS');
  return 'LAB_VERIFIED_NO_GRANT';
}
export function openLab(file) {
  const db=new DatabaseSync(file);
  db.exec(`PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS lab_cert(cycle TEXT PRIMARY KEY,id TEXT UNIQUE, payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS lab_audit(id TEXT PRIMARY KEY, digest TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS lab_status(id TEXT PRIMARY KEY,state TEXT NOT NULL);`);
  return db;
}
export function issueLab(db,evidence,ctx,signingKey) {
  assert.equal(ctx.labApproved,true,'LAB_APPROVAL');
  const cycle=canonical([ctx.tenant,ctx.subject,ctx.enrollment]);
  db.exec('BEGIN IMMEDIATE');
  try {
    const row=db.prepare('SELECT payload FROM lab_cert WHERE cycle=?').get(cycle);
    const cert=row ? JSON.parse(row.payload) :
      signLab(manifest(evidence,ctx,'LAB-C07-'+randomUUID(),ctx.now),signingKey);
    verifyStructure(cert,evidence,ctx);
    const id=cert.body.id, hash=digest(cert).value;
    if(!row) {
      db.prepare('INSERT INTO lab_cert VALUES(?,?,?)').run(cycle,id,canonical(cert));
      db.prepare('INSERT INTO lab_status VALUES(?,?)').run(id,'ACTIVE');
      db.prepare('INSERT INTO lab_audit VALUES(?,?)').run(id,hash);
    }
    assert.equal(db.prepare('SELECT digest FROM lab_audit WHERE id=?').get(id)?.digest,hash);
    assert.equal(db.prepare('SELECT state FROM lab_status WHERE id=?').get(id)?.state,'ACTIVE');
    db.exec('COMMIT');
    return cert;
  } catch(e) { db.exec('ROLLBACK'); throw e; }
}
