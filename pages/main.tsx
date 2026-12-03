// Entry for the static GitHub Pages build (vite.pages.config.ts).
import { createRoot } from "react-dom/client";
import "../src/styles.css";
import { BosShell } from "@/components/BosShell";
import { InstallGate } from "@/components/InstallGate";

createRoot(document.getElementById("root")!).render(
  <InstallGate>
    <BosShell />
  </InstallGate>,
);
