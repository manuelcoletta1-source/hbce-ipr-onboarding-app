import { describe, expect, it } from "vitest";

import {
  IPR_6GATE_CONTRACT,
  IPR_6GATE_DEFINITIONS
} from "../lib/ipr-6gate-contract";

describe("HBCE six-gate certificate continuity", () => {
  it("defines six certificates", () => {
    expect(
      IPR_6GATE_CONTRACT.certificateCount
    ).toBe(6);
  });

  it("starts with a root certificate", () => {
    expect(
      IPR_6GATE_DEFINITIONS[0].requiredCertificate
    ).toBeNull();

    expect(
      IPR_6GATE_DEFINITIONS[0].issuedCertificate
    ).toBe("CERT-01");
  });

  it("connects every certificate to the next gate", () => {
    for (
      let index = 1;
      index < IPR_6GATE_DEFINITIONS.length;
      index++
    ) {
      const current = IPR_6GATE_DEFINITIONS[index];
      const previous = IPR_6GATE_DEFINITIONS[index - 1];

      if (!current || !previous) {
        throw new Error("CERTIFICATE_CHAIN_INCOMPLETE");
      }

      expect(current.requiredCertificate)
        .toBe(previous.issuedCertificate);
    }
  });

  it("assigns a unique certificate to each gate", () => {
    const certificates =
      IPR_6GATE_DEFINITIONS.map(
        gate => gate.issuedCertificate
      );

    expect(new Set(certificates).size).toBe(6);
  });

  it("requires server-side issuance", () => {
    expect(
      IPR_6GATE_CONTRACT.serverSideIssuanceRequired
    ).toBe(true);
  });

  it("requires issuer authentication", () => {
    expect(
      IPR_6GATE_CONTRACT.issuerAuthenticationRequired
    ).toBe(true);
  });

  it("distinguishes operational and access certificates", () => {
    expect(
      IPR_6GATE_CONTRACT.operationalCertificatePhase
    ).toBe(5);

    expect(
      IPR_6GATE_CONTRACT.accessCertificatePhase
    ).toBe(6);
  });

  it("does not activate runtime or release", () => {
    expect(
      IPR_6GATE_CONTRACT.runtimeActivation
    ).toBe(false);

    expect(
      IPR_6GATE_CONTRACT.releaseAuthorized
    ).toBe(false);
  });
});
