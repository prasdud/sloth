# Homebrew cask for Sloth Note.
#
# This file is the source of truth for the cask, but Homebrew installs from a
# tap repository, not from this repo. To publish:
#
#   1. Build and notarize the universal DMG (see .github/workflows/release.yml).
#   2. Attach it to the GitHub release for the version.
#   3. Copy this file to the tap repo (homebrew-sloth) at Casks/sloth-note.rb.
#   4. Fill in `version` and `sha256` (`shasum -a 256 <dmg>`).
#
# `sloth` is already taken by another cask, hence `sloth-note`.
cask "sloth-note" do
  version "1.0.0"
  sha256 "REPLACE_WITH_DMG_SHA256"

  url "https://github.com/prasdud/sloth/releases/download/v#{version}/Sloth%20Note_#{version}_universal.dmg",
      verified: "github.com/prasdud/sloth/"
  name "Sloth Note"
  desc "Local-first prose linter and refactoring tool that never rewrites your words"
  homepage "https://github.com/prasdud/sloth"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on macos: ">= :ventura"

  app "Sloth Note.app"

  zap trash: [
    "~/Library/Application Support/app.slothnote.desktop",
    "~/Library/Preferences/app.slothnote.desktop.plist",
    "~/Library/Caches/app.slothnote.desktop",
  ]
end
