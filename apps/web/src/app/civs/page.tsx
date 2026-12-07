import { CatalogListPage, catalogListMeta } from "@/components/CatalogPages";

export const generateMetadata = () => catalogListMeta("civs");

export default function Page() {
  return <CatalogListPage kind="civs" />;
}
