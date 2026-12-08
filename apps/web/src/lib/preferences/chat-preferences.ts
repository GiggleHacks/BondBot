import type { AccountChatPreferencesPatch, ChatPreferences } from "@rakazo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { composerModelPickerPreference } from "../models/composer-model-picker-preference";
import type { SpaceQueries } from "../query/query";
import { useQueryUserId, useSave, useSpaceQueries } from "../query/query";
import type { RpcClient } from "../query/rpc";
import { responseStreamingPreference } from "./response-streaming";

export const deviceChatPreferences = {
  composerModelPicker: composerModelPickerPreference,
  streamReplies: responseStreamingPreference,
};

export function chatPreferencesQuery(queries: SpaceQueries, userId?: string | null) {
  return {
    ...queries.me.queryOptions(),
    enabled: Boolean(userId),
    refetchOnWindowFocus: "always" as const,
  };
}

/** Reads and saves account-backed chat preferences (`notificationSounds`, `liveUpdates`, etc.). */
export function useAccountChatPreferences() {
  const queries = useSpaceQueries();
  const queryUserId = useQueryUserId();
  const queryClient = useQueryClient();
  const meRead = chatPreferencesQuery(queries, queryUserId);
  const { data: me, isLoading } = useQuery(meRead);
  const chatSave = useSave({
    save: async (chatPreferences: AccountChatPreferencesPatch, client: RpcClient) => {
      const saved = await client.preferences.update({ chatPreferences });
      queryClient.setQueryData(
        meRead.queryKey,
        (current) => current && { ...current, chatPreferences: saved.chatPreferences },
      );
    },
    stale: [meRead.queryKey],
  });
  return { chatPreferences: me?.chatPreferences, isLoading, chatSave };
}

export function useChatPreferences(saved: ChatPreferences | undefined) {
  const composerModelPicker = deviceChatPreferences.composerModelPicker.use();
  const streamReplies = deviceChatPreferences.streamReplies.use();
  return {
    composerModelPicker: saved?.composerModelPicker ?? composerModelPicker,
    streamReplies: saved?.streamReplies ?? streamReplies,
  };
}
