import { defineCommand } from "@bunli/core";
import { Session } from "../../session/session-store";
import { isStoredKeyPasswordProtected } from "../../key-ring/keychain";
import { outputOption, resolveOutputFormat } from "../inputs";
import { createCommandOutput } from "../../output";

export default defineCommand({
  name: "reset",
  description: "Wipe all accounts from the current session",
  options: {
    output: outputOption,
  },
  handler: async ({ flags }) => {
    const out = createCommandOutput(resolveOutputFormat(flags.output), {
      command: "session reset",
      network: "all",
    });

    await out.run(async () => {
      let session: Session;
      try {
        // Preserves ring state even from a corrupt file, so resetting accounts never orphans the key.
        session = await Session.readForReset();
      } catch (err) {
        // A real read failure (e.g. EACCES) carries an fs `code` — rethrow it rather than masking it
        // by overwriting with a fresh session. Invalid YAML can start clean only when doing so will
        // not discard the salt required to unlock a stored credential.
        if (err && typeof err === "object" && "code" in err && typeof err.code === "string") {
          throw err;
        }
        if (isStoredKeyPasswordProtected()) {
          throw new Error(
            "Cannot reset an invalid session while its member credential is password-protected. Restore the original session file to recover its password salt, or remove the credential from the OS keychain before retrying.",
            { cause: err },
          );
        }
        session = Session.from([]);
      }
      const count = session.clear();
      session.write(); // always write: fixes corrupt files too
      out.sessionReset(count);
    });
  },
});
