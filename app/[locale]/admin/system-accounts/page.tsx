import { verifyAdminPage } from "@/lib/session";
import { getSystemAccounts } from "@/data/account";
import { DataTable } from "@/components/ui/data-table";
import {
  systemAccountsColumns,
  type SystemAccountForTable,
} from "@/components/admin/tables/columns/system-accounts-columns";

export default async function SystemAccountsPage() {
  await verifyAdminPage();

  const accounts = await getSystemAccounts();

  const data: SystemAccountForTable[] = accounts.map((account) => ({
    id: account.id,
    lastName: account.lastName,
    firstName: account.firstName,
    email: account.email,
    userName: account.user.name,
    userEmail: account.user.email,
    status: account.status,
    hasLoginSetup: account.hasLoginSetup,
    createdAt: account.createdAt.toISOString(),
  }));

  return (
    <div>
      <DataTable
        columns={systemAccountsColumns}
        data={data}
        searchKey="name"
        searchPlaceholder="氏名で検索..."
        emptyState={{
          title: "システムアカウントがありません",
          description: "管理者ロールのアカウントが見つかりませんでした",
        }}
      />
    </div>
  );
}
