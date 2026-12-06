import { ORPCError } from "@orpc/server";
import { validateBotModelChange } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";

/** Validates a bot's model and thinking selection against the Space's credentials and catalog. */
export async function assertBotModelChange(
  validation: Parameters<typeof validateBotModelChange>[0],
  actor: Pick<Actor, "userId" | "spaceId">,
  input: Omit<Parameters<typeof validateBotModelChange>[1], "userId" | "spaceId">,
): Promise<void> {
  const result = await validateBotModelChange(validation, {
    userId: actor.userId,
    spaceId: actor.spaceId,
    ...input,
  });
  if (!result.ok) throw new ORPCError("BAD_REQUEST", { message: result.error });
}
