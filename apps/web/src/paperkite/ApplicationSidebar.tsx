import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

// The native sidebar moves into a sheet on narrow screens. Keep selection and
// unsaved edits in the workspace while the navigation host mounts and unmounts.
const Host = createContext<HTMLDivElement | null>(null);
const Register = createContext<((node: HTMLDivElement | null) => void) | null>(null);

export function ApplicationSidebarProvider({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  return (
    <Register value={setHost}>
      <Host value={host}>{children}</Host>
    </Register>
  );
}

export function ApplicationSidebarSlot() {
  const register = useContext(Register);
  return register ? <div ref={register} className="empty:hidden" /> : null;
}

export function ApplicationSidebar({ children }: { children: ReactNode }) {
  const host = useContext(Host);
  return host ? createPortal(children, host) : null;
}
