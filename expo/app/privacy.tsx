import { router } from "expo-router";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SubHeader } from "@/components/navigation/SubHeader";
import { Text } from "@/components/ui/Text";

export default function DataPrivacyScreen() {
  const insets = useSafeAreaInsets();

  return (
    <View className="flex-1 bg-background">
      <SubHeader title="Data & privacy" onBack={() => router.back()} />
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 16,
          paddingBottom: insets.bottom + 28,
        }}
      >
        <Text className="mb-3 text-[22px] font-semibold">Your data stays yours</Text>
        <Text className="text-[16px] leading-6 text-foreground">
          CloudFree-Compute stores conversations and appearance settings on this device. No account
          is needed to chat.
        </Text>

        <Text className="mb-2 mt-7 text-[17px] font-semibold">When you sign in</Text>
        <Text className="text-[16px] leading-6 text-foreground">
          Signing in is optional. If you do, your email address and your conversations are stored in
          your CloudFree-Compute account so they appear on your other devices. Signing out removes
          them from this device. You can delete your account and every synced conversation at any
          time from Settings, under Account.
        </Text>

        <Text className="mb-2 mt-7 text-[17px] font-semibold">When you connect a model</Text>
        <Text className="text-[16px] leading-6 text-foreground">
          The endpoint you choose receives your verification prompt or chat message, the relevant
          conversation context, and your API key in the request. The provider may handle those
          requests under its own terms; review its privacy information before connecting.
        </Text>

        <Text className="mb-2 mt-7 text-[17px] font-semibold">Your provider key</Text>
        <Text className="text-[16px] leading-6 text-foreground">
          On a phone, the key is stored in encrypted device storage. In the browser preview, it is
          held in memory only and cleared when the page closes. Your key is never synced to your
          account. Disconnecting removes the saved key but keeps conversation history.
        </Text>

        <Text className="mb-2 mt-7 text-[17px] font-semibold">When you connect Kaggle</Text>
        <Text className="text-[16px] leading-6 text-foreground">
          Kaggle compute needs you to be signed in to CloudFree-Compute. Your Kaggle API key is
          stored in encrypted device storage on a phone, and in memory only in the browser. It is
          sent to CloudFree-Compute’s server only for the moment a request is passed on to Kaggle,
          and is never saved there or synced to your account. The notebook code you submit runs on
          your own Kaggle account under Kaggle’s terms. Your list of runs, their logs and the files
          you save to Library stay on this device. Disconnecting deletes the key from this device
          and keeps your runs and saved files.
        </Text>
      </ScrollView>
    </View>
  );
}
