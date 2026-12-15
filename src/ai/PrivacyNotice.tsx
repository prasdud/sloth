import { Button } from "../ui/Button";
import { Dialog, DialogActions } from "../ui/Dialog";

export function PrivacyNotice(props: {
  provider: string;
  baseUrl: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog
      title="Send this page to the AI?"
      description={`This page's title and the exact text of its blocks will be sent to ${props.provider} at ${props.baseUrl}. Nothing else leaves your Mac.`}
      onClose={props.onCancel}
    >
      <p class="text-xs leading-relaxed text-ink-muted">
        Only the current page is sent. Your API key stays in the macOS Keychain, and Sloth
        Note has no telemetry. This notice appears once per library.
      </p>
      <DialogActions>
        <Button variant="ghost" onClick={props.onCancel}>
          Cancel
        </Button>
        <Button variant="solid" onClick={props.onConfirm}>
          Send and continue
        </Button>
      </DialogActions>
    </Dialog>
  );
}
