import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { RouteLabels } from "@/components/owner/RouteLabels";
import { isLabelOwner } from "@/lib/route-choice/owner-labels";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Route labels", robots: { index: false } };

/** Owner-only (ROUTE_OWNER_LABELS + LLM_OWNER_USER_IDS): label his own shadow builds. Everyone else gets 404. */
export default async function OwnerLabelsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!isLabelOwner(user?.id)) notFound();
  return <RouteLabels />;
}
