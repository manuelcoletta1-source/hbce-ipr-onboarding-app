import { redirect } from "next/navigation";

export default function RetiredLegacyPage() {
  redirect("/onboarding/v4");
}
