import { CatalogGroupPage, catalogGroupMeta } from "@/components/CatalogPages";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  return catalogGroupMeta("civs", (await params).slug);
}

export default async function Page({ params }: Props) {
  return <CatalogGroupPage kind="civs" slug={(await params).slug} />;
}
