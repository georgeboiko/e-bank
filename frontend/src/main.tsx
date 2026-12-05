import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./app";
import { initializeSession } from "./auth";
import { Notice } from "./ui";
import "./styles.css";
import "./workspace.css";

const container = document.getElementById("root");
if (!container) throw new Error("Missing root element");
const root = createRoot(container);

root.render(<main className="page"><Notice>Проверяем сессию…</Notice></main>);
void initializeSession().then(
  (session) => root.render(<BrowserRouter><App session={session} /></BrowserRouter>),
  () => root.render(<BrowserRouter><App session={null} failed /></BrowserRouter>),
);
