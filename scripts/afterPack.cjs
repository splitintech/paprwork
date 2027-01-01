// Clear macOS metadata before signing. Use the Apple binaries since a Python
// xattr installed earlier on PATH can lack recursive support.
const { execFileSync } = require("node:child_process");

exports.default = async function afterPack(context) {
  if (process.platform !== "darwin") return;
  const { appOutDir } = context;

  console.log(`  • running dot_clean on ${appOutDir}`);
  try {
    execFileSync("/usr/bin/dot_clean", [appOutDir], { stdio: "inherit" });
  } catch (error) {
    console.warn(`  • dot_clean warning: ${error.message}`);
  }

  console.log(`  • stripping extended attributes from ${appOutDir}`);
  execFileSync("/usr/bin/xattr", ["-cr", appOutDir], { stdio: "inherit" });
};
