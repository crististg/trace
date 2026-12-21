# Agent runner: claims queued agent_run rows and drives Chromium with the configured model.
# Build from the repository root:  docker build -f runner/Dockerfile -t trace-runner .
# The Playwright image tag must match the exact "playwright" version in package.json.
FROM mcr.microsoft.com/playwright:v1.66.1-noble

WORKDIR /app
ENV NODE_ENV=production \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

COPY package.json package-lock.json tsconfig.json ./
COPY packages/sdk packages/sdk
# tsx and the SDK build tooling are dev dependencies, so include them.
RUN npm ci --include=dev --ignore-scripts && npm run build:sdk

COPY src/server src/server
COPY src/lib src/lib
COPY runner runner

# Chromium runs unprivileged; the image ships a non-root user for this.
USER pwuser
CMD ["node", "--import", "tsx", "runner/index.ts"]
