import {
  credentialReleaseHold
} from "@/lib/server/ipr-credential-release-hold";

export const dynamic = "force-dynamic";

export async function GET() {
  return credentialReleaseHold();
}

export async function POST() {
  return credentialReleaseHold();
}
