import type { NextConfig } from "next";

const config: NextConfig = {
  // The repository owns its collaboration rules.
  agentRules: false,
  output: "standalone",
};

export default config;
