import { redirect } from "next/navigation"
import { requireEntry } from "@/app/[locale]/(standalone)/ticket/guard"
import { WaitingRoom } from "./WaitingRoom"

export default async function WaitPage() {
  const { view } = await requireEntry({ allowNoCategory: true })
  if (view.admitted) redirect("/ticket/select")
  return <WaitingRoom title={view.type.heading} />
}
