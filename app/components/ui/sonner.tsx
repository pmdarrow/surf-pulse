import { Toaster as Sonner, type ToasterProps } from "sonner";

/** Short messages that appear over the page and go away on their own, as dark pills. */
function Toaster(props: ToasterProps) {
  return (
    <Sonner
      theme="light"
      className="toaster group"
      style={
        {
          "--normal-bg": "var(--color-slate-900)",
          "--normal-text": "var(--color-white)",
          "--normal-border": "transparent",
          "--border-radius": "9999px",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "py-1.5! pr-1.5! pl-4! text-sm! shadow-lg!",
          actionButton:
            "h-8! rounded-full! bg-white/15! px-3.5! text-sm! font-semibold! text-white! hover:bg-white/25!",
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
