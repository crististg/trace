export type McpTool = {
  name: string;
  description: string;
  fingerprint: string;
};

export type McpSelection = {
  url: string;
  token: string;
  tools: string[];
};

export const maxSelectedTools = 16;
