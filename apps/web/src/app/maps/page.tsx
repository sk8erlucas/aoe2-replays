import { CatalogListPage, catalogListMeta } from "@/components/CatalogPages";

export const generateMetadata = () => catalogListMeta("maps");

export default function Page() {
  return <CatalogListPage kind="maps" />;
}
