import { createFileRoute } from "@tanstack/react-router";
import { BosShell } from "@/components/BosShell";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "The BOS — Business Operating System" },
      { name: "description", content: "Projekty, zadania, finanse, zespół i procesy firmy w jednym systemie." },
      { property: "og:title", content: "The BOS — Business Operating System" },
      { property: "og:description", content: "Projekty, zadania, finanse, zespół i procesy firmy w jednym systemie." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: BosShell,
});

