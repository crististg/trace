// next/jest is published as CommonJS.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextJest = require("next/jest");

const createJestConfig = nextJest({ dir: "./" });

/** @type {import("jest").Config} */
const config = {
  coverageProvider: "v8",
  testEnvironment: "node",
  clearMocks: true,
  restoreMocks: true,
  testMatch: ["<rootDir>/src/**/*.test.ts"],
  collectCoverageFrom: [
    "src/lib/scores.ts",
    "src/lib/test-tasks.ts",
    "src/lib/docs.ts",
    "src/lib/cookie-consent.ts",
    "src/server/site-url.ts",
    "src/server/ci-identity.ts",
  ],
  coverageThreshold: {
    global: {
      branches: 80,
      functions: 80,
      lines: 80,
      statements: 80,
    },
  },
};

module.exports = createJestConfig(config);
