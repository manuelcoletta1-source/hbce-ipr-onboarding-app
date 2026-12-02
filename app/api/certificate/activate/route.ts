import { NextResponse } from "next/server";

const activationPolicy = {
  endpoint: "/api/certificate/activate",
  mode: "FAIL_CLOSED",
  activation_available: false,
  required_conditions: [
    "TRUSTED_SESSION",
    "CANONICAL_SUBJECT_BINDING",
    "INDEPENDENT_IDENTITY_VERIFICATION",
    "VERIFIED_IPR",
    "ISSUED_IPR_CARD",
    "CLEAR_REVOCATION_STATE",
    "OPERATIONAL_CERTIFICATE_INTEGRITY",
    "AUTHORIZED_ISSUANCE"
  ]
};

export async function GET() {
  return NextResponse.json(
    {
      ok: true,
      status: "hold",
      message: "Certificate activation is temporarily disabled.",
      data: activationPolicy,
      error: null
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}

export async function POST() {
  return NextResponse.json(
    {
      ok: false,
      status: "error",
      message:
        "Certificate activation requires canonical server-side authority.",
      data: {
        certificate_status: "not_created",
        joker_c2_access_status: "denied"
      },
      error: {
        code: "CANONICAL_AUTHORITY_REQUIRED",
        details:
          "Client-declared identity and certificate states cannot authorize issuance."
      }
    },
    {
      status: 403,
      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}
