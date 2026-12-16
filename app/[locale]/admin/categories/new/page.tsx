import { verifyAdminPage } from "@/lib/session";
import { CategoryForm } from "@/components/admin/category-form";
import { Button } from "@/components/ui/button";
import { getParentCategories } from "@/data/category";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";

export default async function NewCategoryPage() {
  await verifyAdminPage();

  const parentCategories = await getParentCategories();

  return (
    <div className="max-w-3xl">
      <div className="mb-6">
        <Button asChild variant="ghost" size="sm" className="mb-4">
          <Link href="/admin/categories">
            <ArrowLeft className="mr-2 h-4 w-4" />
            一覧に戻る
          </Link>
        </Button>
        <h1 className="text-3xl font-bold">カテゴリー作成</h1>
        <p className="text-muted-foreground">新しいカテゴリーを作成します</p>
      </div>

      <CategoryForm mode="create" parentCategories={parentCategories} />
    </div>
  );
}
