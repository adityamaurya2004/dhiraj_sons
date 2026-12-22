import type { ToolMetadata } from "@/types/portal";

export interface ToolQuickAction {
  label: string;
  href: string;
  description: string;
}

export interface ClientToolConfig {
  slug: string;
  badge: string;
  quickActions: ToolQuickAction[];
}

export const TOOL_CLIENT_REGISTRY: Record<string, ClientToolConfig> = {
  "offer-card-printing": {
    slug: "offer-card-printing",
    badge: "Retail Tool",
    quickActions: [
      {
        label: "Open Offer Card Printing",
        href: "/tools/offer-card-printing",
        description: "Import Excel or add products and preview A4 monochrome offer cards.",
      },
      {
        label: "Start With Sample Products",
        href: "/tools/offer-card-printing?action=sample",
        description: "Load sample retail items to inspect discount and per-unit calculations.",
      },
    ],
  },
};

export function getToolConfig(tool: ToolMetadata): ClientToolConfig {
  return (
    TOOL_CLIENT_REGISTRY[tool.slug] ?? {
      slug: tool.slug,
      badge: "Module",
      quickActions: [
        {
          label: `Open ${tool.name}`,
          href: tool.route_path,
          description: tool.description,
        },
      ],
    }
  );
}
