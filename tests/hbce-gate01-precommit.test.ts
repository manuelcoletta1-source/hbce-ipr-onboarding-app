import {
  describe,it,expect,vi
} from "vitest";

import {generateKeyPairSync} from "node:crypto";

import {
  issueGate01Certificate,
  type Gate01IssuanceDependencies
} from "../lib/server/ipr-gate01-issuance";

import {
  signGateCertificate,
  verifyGateCertificate,
  CERTIFICATE_PROFILE
} from "../lib/server/ipr-6gate-certificate-crypto";

import type {
  OnboardingSessionAuthority
} from "../lib/server/onboarding-session-authority";

const authority:OnboardingSessionAuthority={
  sessionId:"session_SYNTHETIC",
  subjectId:"subject_SYNTHETIC",
  onboardingId:"onboarding_SYNTHETIC",
  issuedState:"CONTACT_VERIFIED"
};

const input={
  firstName:"Synthetic",
  lastName:"Tester"
};

const keys=generateKeyPairSync("ed25519");
const other=generateKeyPairSync("ed25519");

const issuer={
  keyId:"TEST-ISSUER",
  ...keys
};

const evidence="a".repeat(64);

function dependencies():Gate01IssuanceDependencies {
  return {
    async resolveIssuer(){return issuer;},
    async commitRegistrationAndCertificate({buildCertificate}){
      return {
        committed:true,
        certificate:buildCertificate(evidence)
      };
    }
  };
}

describe("Gate 01 precommit cryptographic boundary",()=>{

  it("verifies the certificate before persistence",async()=>{
    const result=await issueGate01Certificate(
      authority,input,{
        ...dependencies(),
        async commitRegistrationAndCertificate({buildCertificate}){
          const certificate=buildCertificate(evidence);

          expect(verifyGateCertificate(
            certificate,keys.publicKey,{
              subjectId:authority.subjectId,
              onboardingId:authority.onboardingId,
              issuerKeyId:issuer.keyId,
              gate:1,
              previousPayloadSha256:null
            }
          )).toBe(true);

          expect(Object.isFrozen(certificate)).toBe(true);
          expect(Object.isFrozen(certificate.payload)).toBe(true);

          return {committed:true,certificate};
        }
      }
    );

    expect(result.payload.protocol).toBe(CERTIFICATE_PROFILE);
    expect(result.payload.evidenceSha256).toBe(evidence);
  });

  it("denies mismatched issuer keys before persistence",async()=>{
    const commit=vi.fn();

    await expect(issueGate01Certificate(
      authority,input,{
        async resolveIssuer(){
          return {...issuer,publicKey:other.publicKey};
        },
        commitRegistrationAndCertificate:commit
      }
    )).rejects.toThrow("ISSUER_KEY_PAIR_MISMATCH");

    expect(commit).not.toHaveBeenCalled();
  });

  it("denies missing issuer authority",async()=>{
    const commit=vi.fn();

    await expect(issueGate01Certificate(
      authority,input,{
        async resolveIssuer(){return null;},
        commitRegistrationAndCertificate:commit
      }
    )).rejects.toThrow("TRUSTED_ISSUER_UNAVAILABLE");

    expect(commit).not.toHaveBeenCalled();
  });

  it("denies STARTED authority",async()=>{
    await expect(issueGate01Certificate(
      {...authority,issuedState:"STARTED"},
      input,dependencies()
    )).rejects.toThrow("CONTACT_AUTHORITY_REQUIRED");
  });

  it("denies malformed evidence digest",async()=>{
    await expect(issueGate01Certificate(
      authority,input,{
        ...dependencies(),
        async commitRegistrationAndCertificate({buildCertificate}){
          return {
            committed:true,
            certificate:buildCertificate("invalid")
          };
        }
      }
    )).rejects.toThrow();
  });

  it("denies a second certificate preparation",async()=>{
    await expect(issueGate01Certificate(
      authority,input,{
        ...dependencies(),
        async commitRegistrationAndCertificate({buildCertificate}){
          buildCertificate(evidence);
          return {
            committed:true,
            certificate:buildCertificate(evidence)
          };
        }
      }
    )).rejects.toThrow("CERTIFICATE_ALREADY_PREPARED");
  });

  it("denies substitution by another valid signed certificate",async()=>{
    await expect(issueGate01Certificate(
      authority,input,{
        ...dependencies(),
        async commitRegistrationAndCertificate({buildCertificate}){
          const prepared=buildCertificate(evidence);
          const certificate=signGateCertificate(
            {...prepared.payload,evidenceSha256:"b".repeat(64)},
            keys.privateKey
          );
          return {committed:true,certificate};
        }
      }
    )).rejects.toThrow("CERTIFICATE_PERSISTENCE_MISMATCH");
  });

  it("denies a certificate without persistence confirmation",async()=>{
    await expect(issueGate01Certificate(
      authority,input,{
        ...dependencies(),
        async commitRegistrationAndCertificate(){
          return null;
        }
      }
    )).rejects.toThrow("CERTIFICATE_PERSISTENCE_UNCONFIRMED");
  });
});
