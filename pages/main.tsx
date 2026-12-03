// Entry for the static GitHub Pages build (vite.pages.config.ts).
import { createRoot } from "react-dom/client";
import "../src/styles.css";
import { BosShell } from "@/components/BosShell";

createRoot(document.getElementById("root")!).render(<BosShell />);
