import {
  identityIntakeHold
} from "@/lib/server/ipr-identity-intake-hold";

export const dynamic = "force-dynamic";

export async function GET() {
  return identityIntakeHold("ADMINISTRATIVE_REVIEW");
}

export async function POST() {
  return identityIntakeHold("ADMINISTRATIVE_REVIEW");
}
