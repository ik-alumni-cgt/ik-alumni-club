import { verifyAdminPage } from "@/lib/session";
import { Button } from "@/components/ui/button";
import { getAllInformations } from "@/data/information";

import Link from "next/link";
import { ContentDataTable } from "@/components/admin/tables/content-data-table";
import type { ContentForTable } from "@/components/admin/tables/columns/content-columns";

export default async function AdminInformationsPage() {
  await verifyAdminPage();

  const informations = await getAllInformations();

  const data: ContentForTable[] = informations.map((information) => ({
    id: information.id,
    title: information.title,
    published: information.published,
    isMemberOnly: information.isMemberOnly,
    updatedAt: information.updatedAt.toISOString(),
    imageUrl: information.imageUrl,
    categories: information.informationCategories.map((ic) => ({
      id: ic.category.id,
      name: ic.category.name,
    })),
  }));

  return (
    <div>
      <ContentDataTable
        data={data}
        editBasePath="/admin/informations"
        toolbar={
          <Button asChild>
            <Link href="/admin/informations/new">
              新規作成
            </Link>
          </Button>
        }
        emptyState={{
          title: "お知らせがありません",
          description: "新しいお知らせを作成してください",
          action: (
            <Button asChild className="mt-2">
              <Link href="/admin/informations/new">
                新規作成
              </Link>
            </Button>
          ),
        }}
      />
    </div>
  );
}
