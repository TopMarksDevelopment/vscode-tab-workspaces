# Gotchas

Durable facts that are easy to get wrong here. Correct an entry in place when it stops being true.

- **The Marketplace takes only `major.minor.patch`.** A pre-release is an odd minor (0.1.x), a
  release an even one (0.2.x); `.github/scripts/release-check.js` enforces it. Semver pre-release
  suffixes (`-rc.1`) are refused.
- **Open VSX cannot take the first version by trusted publishing.** A trusted publisher can only be
  registered for an extension Open VSX already has, so `publish.yml` skips Open VSX while the
  extension is missing there (CONTRIBUTING.md, "The first version on Open VSX").
- **The Marketplace limits how many new extensions a publisher can create in a period.** A refused
  first publish is retried by re-running the publish run later, not by changing anything.
- **Files are checked out with LF on every platform** (`.gitattributes`). A test that reads a file
  line by line still normalises CRLF, for a checkout made before that rule or by another tool.
- **The tests run in the oldest supported VS Code** (`.vscode-test.mjs`, matching `engines.vscode`
  and `@types/vscode`). Raise the three together; Dependabot ignores `@types/vscode` for that reason.
- **Tests that change settings write user settings** in the test profile
  (`ConfigurationTarget.Global`), as the test host opens no folder, and must reset them in
  `teardown`.
- **`Memento.get` hands back the stored object itself.** Never change what it returns in place; the
  state manager's readers return fresh copies.
- **A flaky test is diagnosed with evidence.** Add diagnostics on a throwaway branch and run it
  several times before changing a wait or a timeout; a run that passed proves nothing.
