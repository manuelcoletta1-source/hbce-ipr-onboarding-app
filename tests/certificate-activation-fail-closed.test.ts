import { describe, expect, it } from "vitest";

import {
  GET,
  POST
} from "../app/api/certificate/activate/route";

describe("Certificate activation authority boundary", () => {
  it("advertises activation as unavailable", async () => {
    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data.activation_available).toBe(false);
    expect(body.data.mode).toBe("FAIL_CLOSED");
  });

  it("denies certificate activation", async () => {
    const response = await POST();
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe(
      "CANONICAL_AUTHORITY_REQUIRED"
    );
  });

  it("does not issue an active certificate", async () => {
    const response = await POST();
    const body = await response.json();

    expect(body.data.certificate_status).toBe(
      "not_created"
    );
    expect(body.data).not.toHaveProperty("certificate_id");
    expect(body.data).not.toHaveProperty("hash_reference");
  });

  it("denies runtime access and disables caching", async () => {
    const response = await POST();
    const body = await response.json();

    expect(body.data.joker_c2_access_status).toBe(
      "denied"
    );
    expect(response.headers.get("cache-control")).toBe(
      "no-store"
    );
  });
});
