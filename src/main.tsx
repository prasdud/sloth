/* @refresh reload */
import { render } from "solid-js/web";

import App from "./app/App";
import "./editor/editor.css";
import "./app/app.css";

const root = document.getElementById("root");
if (!root) {
  throw new Error("Missing #root element");
}

render(() => <App />, root);
