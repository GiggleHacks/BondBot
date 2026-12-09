import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { MobileFleetSheet } from "../components/fleet/MobileFleetSheet";
import { cancelHeaderOptions } from "../components/native/sheet-header";
import { useMobileTokens } from "../lib/native/native";

export default function FleetScreen() {
  const tokens = useMobileTokens();
  const router = useRouter();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const initialTab = tab === "overview" || tab === "vpn" ? tab : "inbox";

  function close() {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }

  return (
    <SafeAreaView edges={["bottom"]} style={{ flex: 1, backgroundColor: tokens.background }}>
      <Stack.Screen
        options={{
          title: "Fleet",
          ...cancelHeaderOptions("Close", close),
        }}
      />
      <MobileFleetSheet initialTab={initialTab} onClose={close} />
    </SafeAreaView>
  );
}
