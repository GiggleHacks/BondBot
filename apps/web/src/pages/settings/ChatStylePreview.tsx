import { useLingui } from "@lingui/react/macro";
import { ChatMarkdown } from "@rakazo/chat-ui/web";
import type { ChatPalette } from "../../lib/preferences/chat-style-prefs";

/**
 * A short chat under the font and colour rows. It takes the palette it is given, not the saved
 * one, so hovering a swatch shows that palette here. The font needs no prop: it inherits the page's.
 */
export function ChatStylePreview({ palette }: { palette: ChatPalette }) {
  const { t } = useLingui();
  const question = t`Can you check this week's notes?`;
  const reply = t`### Open items

**Release checklist** is due Friday. See \`notes/week.md\` for the rest.`;
  return (
    <div
      data-testid="chat-style-preview"
      data-chat-colors={palette}
      className="space-y-3 px-4 py-3"
    >
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-2xl bg-chat-user px-4 py-2.5 text-body-lg text-chat-user-foreground">
          {question}
        </div>
      </div>
      <div data-chat-part="reasoning">
        <span data-chat-part-toggle className="text-body-sm font-medium text-muted-foreground">
          {t`Reasoning`}
        </span>
      </div>
      <div
        data-chat-sample="bot"
        className="max-w-[90%] rounded-2xl bg-muted px-4 py-2.5 text-body-lg text-foreground"
      >
        <ChatMarkdown>{reply}</ChatMarkdown>
      </div>
    </div>
  );
}
