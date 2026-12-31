// Web twin of Toggle.tsx. React Native Web colours the checked thumb from `activeThumbColor`, but this
// React Native version's SwitchProps does not declare that prop (the native check rejects it), so on web
// alone it rides in through a cast. Without it the checked knob keeps the platform default instead of
// matching the blue track. Native builds keep using Toggle.tsx / Toggle.ios.tsx / Toggle.android.tsx.
import { Switch, Text, View, type SwitchProps } from "react-native";

import { useThemeColors } from "@/lib/theme";

import type { ToggleProps } from "./types";

export function Toggle({ label, detail, value, onChange, disabled, tint }: ToggleProps) {
  const c = useThemeColors();
  const knob = value ? c.primaryForeground : c.card;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 17, color: c.foreground }}>{label}</Text>
        {detail ? <Text style={{ fontSize: 15, color: c.mutedForeground }}>{detail}</Text> : null}
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ true: tint ?? c.primary }}
        thumbColor={knob}
        {...({ activeThumbColor: knob } as unknown as Partial<SwitchProps>)}
      />
    </View>
  );
}
