import toast from "react-hot-toast";

export function runCommand(command: () => void, extraInfo?: string): void {
  try {
    command();
  } catch (err) {
    console.error(err);
    const message = err instanceof Error ? err.message : "Unexpected error";
    toast.error(extraInfo ? `${message} (${extraInfo})` : message);
  }
}