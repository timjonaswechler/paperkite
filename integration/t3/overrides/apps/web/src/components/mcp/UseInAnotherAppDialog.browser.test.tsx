import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { act, render } from "../../../test/render";
import { AppAtomRegistryProvider } from "../../rpc/atomRegistry";
import { openUseInAnotherApp, UseInAnotherAppDialogHost } from "./UseInAnotherAppDialog";

it("shows the access warning separately from the read-only MCP link", async () => {
  await using _screen = await render(
    <AppAtomRegistryProvider>
      <UseInAnotherAppDialogHost />
    </AppAtomRegistryProvider>,
  );
  await act(openUseInAnotherApp);
  const dialog = page.getByRole("dialog");
  const warning = dialog.getByText(/without signing in/);
  const endpoint = dialog.getByRole("textbox", { name: "URL" });
  await expect.element(warning).toBeVisible();
  await expect.element(endpoint).toHaveValue(new URL("/mcp", window.location.href).href);
  await expect.element(endpoint).toHaveAttribute("readonly");
  expect(endpoint.element().getBoundingClientRect().top).toBeGreaterThan(
    warning.element().getBoundingClientRect().bottom,
  );
  await userEvent.click(dialog.getByRole("button", { name: "Close", exact: true }).last());
  await expect.element(dialog).not.toBeInTheDocument();
});
