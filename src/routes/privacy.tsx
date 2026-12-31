import { createFileRoute, Link } from "@tanstack/react-router";

// Public privacy policy for the stores. The phone app has its own in-app
// privacy screen (expo/app/privacy.tsx); this page is the web address the
// store listings point at, and it carries the account-deletion steps.
export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy policy — CloudFree-Compute" },
      {
        name: "description",
        content:
          "How CloudFree-Compute handles your conversations, provider keys and Kaggle token: device-first storage, keys stay on the device, and account deletion steps included.",
      },
    ],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <main className="bg-background min-h-screen px-4 py-12">
      <article className="mx-auto max-w-2xl">
        <h1 className="text-foreground text-2xl font-semibold tracking-tight">Privacy policy</h1>
        <p className="text-muted-foreground mt-2 text-sm">Last updated 31 December 2026.</p>

        <p className="text-muted-foreground mt-6 text-sm leading-6">
          CloudFree-Compute is a local-first AI studio for your phone: chat with your own model
          provider, and run image and video presets on your own Kaggle compute. This page says what
          is stored where, what leaves the device, and how to delete your data.
        </p>

        <h2 className="text-foreground mt-10 text-lg font-semibold">Your conversations</h2>
        <p className="text-muted-foreground mt-3 text-sm leading-6">
          Conversations, projects and drafts are stored on your device first. Signing in is
          optional; if you sign in, your conversations also mirror to your account on the backend
          so they follow you between devices, and the newest copy wins when the two sides merge.
          Signing out removes the mirrored conversations from the device. No data is sold and the
          app contains no advertising.
        </p>

        <h2 className="text-foreground mt-10 text-lg font-semibold">Your keys stay on your device</h2>
        <p className="text-muted-foreground mt-3 text-sm leading-6">
          Your chat provider key and your Kaggle API token are entered by you and kept in your
          device encrypted storage (SecureStore; memory only in web previews). A key is sent only
          with the single request that needs it, to the provider or backend route you intended. It
          is never stored on the server, never written to the database, and never shown in a chat,
          a card or a log line. When the web backend itself crashes, the error is reported to its
          host so the failure can be diagnosed; error reports must not contain your keys.
        </p>

        <h2 className="text-foreground mt-10 text-lg font-semibold">
          Chat providers and Kaggle runs
        </h2>
        <p className="text-muted-foreground mt-3 text-sm leading-6">
          Chat messages go to the provider endpoint configured in Profile, using your key; that
          provider privacy policy applies to that leg of the trip. Preset runs are notebooks sent
          to your own Kaggle account; their stage lines and output files come back to the app, and
          files you save from a run land on your device.
        </p>

        <h2 className="text-foreground mt-10 text-lg font-semibold">Deleting your data</h2>
        <p className="text-muted-foreground mt-3 text-sm leading-6">
          To remove the copies on a device, sign out in the app or clear the app storage. To delete
          your account and the conversations synced to it, open a private security advisory on the{" "}
          <a
            className="underline"
            href="https://github.com/RevanthBoina/CloudFree-Compute/security/advisories/new"
          >
            project security page
          </a>{" "}
          (or a private message to the maintainer on GitHub, @RevanthBoina) asking for deletion;
          the account and its synced data will be deleted and the deletion confirmed back to you.
        </p>

        <h2 className="text-foreground mt-10 text-lg font-semibold">Contact</h2>
        <p className="text-muted-foreground mt-3 text-sm leading-6">
          Questions about this policy: open an issue or a private security advisory on the{" "}
          <a className="underline" href="https://github.com/RevanthBoina/CloudFree-Compute">
            CloudFree-Compute repository
          </a>
          .
        </p>

        <p className="text-muted-foreground mt-10 text-sm">
          <Link to="/" className="underline">
            Back to CloudFree-Compute
          </Link>
        </p>
      </article>
    </main>
  );
}
