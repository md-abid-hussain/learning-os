import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface Props {
  open: boolean;
  onOpenChange(open: boolean): void;
  onCreateAccount(): void;
  onSignOut(): void;
}

/**
 * A guest's work lives only on this device, under a guest identity that cannot be signed back in to. Signing out
 * deletes it for good, so the person is asked first and offered the way to keep it.
 */
export function GuestSignOutDialog({ open, onOpenChange, onCreateAccount, onSignOut }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-title-s">Sign out and lose your work?</DialogTitle>
          <DialogDescription>
            You're using a guest account, so your packs and progress exist only on this device. If you sign out they are deleted and can't be brought back. Create an account first to keep them.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:flex-row-reverse sm:justify-start">
          <Button autoFocus className="pointer-coarse:h-11" onClick={onCreateAccount}>
            Create account to keep my work
          </Button>
          <Button variant="destructive" className="pointer-coarse:h-11" onClick={onSignOut}>
            Sign out and delete
          </Button>
          <Button variant="ghost" className="pointer-coarse:h-11" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
