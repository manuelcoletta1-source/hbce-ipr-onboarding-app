import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/percorso-ipr/route";
import { OnboardingNextHttpTrustAdapter, OnboardingNextHttpTrustAdapterError } from "@/lib/server/onboarding-next-http-trust-adapter";

for (const state of ["CONTACT_VERIFIED", "STARTED", "missing", "unavailable"]) {
  it("contact progress never grants runtime: " + state, async () => {
    const authorize = vi.spyOn(OnboardingNextHttpTrustAdapter.prototype, "authorize");
    try {
      if (state === "missing") authorize.mockRejectedValue(new OnboardingNextHttpTrustAdapterError(401, "missing"));
      else if (state === "unavailable") authorize.mockRejectedValue(new Error("offline"));
      else authorize.mockResolvedValue({issuedState:state as "STARTED" | "CONTACT_VERIFIED", sessionId:"test", onboardingId:"test", subjectId:"test"});
      const request = new NextRequest("https://example.test/api/percorso-ipr?mode=approved&profile=B2G");
      const response = await GET(request);
      expect(authorize).toHaveBeenCalledWith({request,requestPolicy:"SAFE_READ",requiredState:"CONTACT_VERIFIED"});
      expect(response.status).toBe(state==="CONTACT_VERIFIED"?200:state==="missing"?401:503);
      expect(response.headers.get("cache-control")).toContain("no-store");
      expect(await response.json()).toEqual({contact:state==="CONTACT_VERIFIED",certificate:"NOT_EVALUATED",runtime:"DENIED"});
    } finally { authorize.mockRestore(); }
  });
}
