import { Redirect } from "expo-router";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CloudFreeMark } from "@/components/CloudFreeMark";
import { Text } from "@/components/ui/Text";
import { useEmptyFaceState } from "@/lib/app-state";

export default function IntroductionScreen() {
  const insets = useSafeAreaInsets();
  const { ready, state, completeIntroduction } = useEmptyFaceState();

  if (ready && state.introductionComplete) return <Redirect href="/(shell)" />;

  return (
    <View
      className="flex-1 items-center justify-center bg-background px-6"
      style={{
        paddingTop: Math.max(insets.top, 16),
        paddingBottom: Math.max(insets.bottom, 16),
      }}
    >
      <View className="w-full max-w-[440px] items-start">
        <View className="flex-row items-center gap-3">
          <CloudFreeMark size={56} />
          <Text className="text-[19px] font-semibold tracking-tight">CloudFree-Compute</Text>
        </View>
        <Text
          accessibilityRole="header"
          className="mb-2 mt-8 text-[30px] font-semibold tracking-tight"
        >
          Your AI workspace
        </Text>
        <Text className="text-[17px] leading-6 text-muted-foreground">
          Chat with a text model you trust, run notebooks, and make images or video on your own
          Kaggle compute. Conversations and files stay on this device — no account is needed.
        </Text>
        <Pressable
          accessibilityRole="button"
          className="mt-8 min-h-[52px] w-full items-center justify-center rounded-control bg-primary active:opacity-85 disabled:opacity-50"
          onPress={completeIntroduction}
          disabled={!ready}
        >
          <Text className="font-semibold text-primary-foreground">
            {ready ? "Continue" : "Opening…"}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}
