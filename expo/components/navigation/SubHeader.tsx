// The header for pushed screens: the same 52pt height, title scale and hairline divider as AppBar,
// with a Back action and an optional right-hand action instead of the global menu.
import { SymbolView } from "expo-symbols";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/ui/Text";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

import type { AppBarAction } from "./AppBar";

export function SubHeader({
  title,
  onBack,
  backLabel = "Back",
  action,
}: {
  title: string;
  onBack(): void;
  backLabel?: string;
  action?: AppBarAction;
}) {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();

  return (
    <View style={{ paddingTop: insets.top }} className="border-b-hairline border-border/60">
      <View className="h-[52px] flex-row items-center gap-1 px-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={backLabel}
          className="min-h-[44px] min-w-[44px] items-center justify-center rounded-control active:bg-secondary"
          onPress={onBack}
        >
          <SymbolView
            name={{ ios: "chevron.left", android: "arrow_back", web: "arrow_back" }}
            size={21}
            tintColor={colors.foreground}
          />
        </Pressable>
        <Text
          accessibilityRole="header"
          accessibilityLabel={title}
          className="flex-1 text-[19px] font-semibold tracking-tight"
          numberOfLines={1}
        >
          {title}
        </Text>
        {action ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={action.label}
            className="min-h-[44px] min-w-[44px] items-center justify-center rounded-control active:bg-secondary"
            onPress={action.onPress}
          >
            <SymbolView
              {...symbolProps(action.icon, { android: action.android })}
              size={20}
              tintColor={colors.primary}
            />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
