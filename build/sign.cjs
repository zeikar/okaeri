/**
 * Signs the app with the certificate named in OKAERI_SIGN_IDENTITY, or ad hoc
 * without one. In place of electron-builder's own signing, which refuses a
 * self-signed certificate because macOS doesn't trust it.
 */
const { execFileSync } = require("node:child_process");

exports.default = ({ app }) => {
  const identity = process.env.OKAERI_SIGN_IDENTITY || "-";
  execFileSync("codesign", ["--force", "--deep", "--sign", identity, app], {
    stdio: "inherit",
  });
};
