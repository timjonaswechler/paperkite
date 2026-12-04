import { commands } from "vite-plus/test/browser";
import { render } from "./render";

export async function renderWithNetwork(...args: Parameters<typeof render>) {
  await using stack = new AsyncDisposableStack();
  await commands.startW02NetworkFixture();
  stack.defer(() => commands.stopW02NetworkFixture());
  const screen = stack.use(await render(...args));
  const resources = stack.move();
  return Object.assign({}, screen, { [Symbol.asyncDispose]: () => resources.disposeAsync() });
}
