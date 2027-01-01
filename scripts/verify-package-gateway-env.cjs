const fs = require("node:fs/promises");
const path = require("node:path");
const publicKeys = require("./packaged-gateway-env-keys.cjs");

exports.default = async function verifyPackageGatewayEnv({ packager }) {
  const configs = [
    "build/packaged-gateway-env.json",
    "src/resources/packaged-gateway-env.defaults.json",
    "dist/resources/packaged-gateway-env.defaults.json",
  ];
  for (const config of configs) {
    const filename = path.join(packager.projectDir, config);
    const text = await fs.readFile(filename, "utf8").catch((error) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    if (text === undefined) continue;
    const values = JSON.parse(text);
    const unexpected = Object.keys(values).filter((key) => !publicKeys.includes(key));
    if (unexpected.length) {
      throw new Error(`${config} contains non-public configuration fields: ${unexpected.join(", ")}`);
    }
  }
};
