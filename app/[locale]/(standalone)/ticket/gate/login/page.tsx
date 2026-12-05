import { redirect } from "next/navigation"
import { getGateViewer } from "@/lib/ticket/gate-auth"
import { GateLoginForm } from "./GateLoginForm"

export default async function GateLoginPage() {
  if (await getGateViewer()) redirect("/ticket/gate")
  return (
    <div className="mx-auto max-w-sm">
      <GateLoginForm />
    </div>
  )
}
