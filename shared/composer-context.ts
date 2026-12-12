export type ComposerContext = "agent" | "draft" | "new-workspace";

export function isAgentChatComposer(context: ComposerContext): boolean {
  return context === "agent" || context === "draft";
}
