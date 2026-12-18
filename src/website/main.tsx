import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../styles/tokens.css";
import { OfficialWebsite } from "./OfficialWebsite.tsx";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <OfficialWebsite />
  </StrictMode>,
);
