import { Suspense } from "react";
import { FeaturedMatches } from "@/components/FeaturedMatches";
import { HomeView } from "@/components/HomeView";

// The featured matches come from the database: the rest of the page doesn't wait for them.
export default function Home() {
  return (
    <HomeView
      featured={
        <Suspense fallback={null}>
          <FeaturedMatches />
        </Suspense>
      }
    />
  );
}
