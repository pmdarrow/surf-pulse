import { Toaster as Sonner, type ToasterProps } from "sonner";

/** Short messages that appear over the page and go away on their own, as pills coloured by the theme. */
function Toaster(props: ToasterProps) {
  return (
    <Sonner
      theme="light"
      className="toaster group"
      style={
        {
          "--normal-bg": "var(--toast-bg)",
          "--normal-text": "var(--toast-fg)",
          "--normal-border": "var(--toast-edge)",
          "--border-radius": "9999px",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast:
            "py-1.5! pr-1.5! pl-4! text-sm! [font-weight:var(--toast-weight)]! shadow-(--toast-shadow)!",
          actionButton:
            "h-8! rounded-full! bg-(--toast-action-bg)! px-3.5! text-sm! font-semibold! text-(--toast-action-fg)! hover:brightness-95!",
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
