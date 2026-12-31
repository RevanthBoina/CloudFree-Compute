// A short list of choices sliding over the conversation: the composer's chips open one of these instead of a
// full screen. Android Back and Escape close it before anything else, without touching the chat underneath.
// Both directions animate — the sheet slides away and the scrim fades with it before anything unmounts it —
// unless Reduce Motion is on, in which case it simply appears and goes.
import { SymbolView } from "expo-symbols";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  BackHandler,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/ui/Text";
import { useReduceMotion } from "@/lib/motion";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

export interface PickerOption {
  key: string;
  label: string;
  detail?: string;
  selected: boolean;
  onPress(): void;
}

const SLIDE_MS = 180;

export function PickerSheet({
  title,
  options,
  onClose,
  footer,
}: {
  title: string;
  options: PickerOption[];
  onClose(): void;
  footer?: { label: string; onPress(): void };
}) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const slide = useRef(new Animated.Value(1)).current;
  const scrimOpacity = useRef(new Animated.Value(0)).current;
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (reduceMotion) {
      slide.setValue(0);
      scrimOpacity.setValue(1);
      return;
    }
    Animated.parallel([
      Animated.timing(slide, { toValue: 0, duration: SLIDE_MS, useNativeDriver: true }),
      Animated.timing(scrimOpacity, { toValue: 1, duration: SLIDE_MS, useNativeDriver: true }),
    ]).start();
  }, [reduceMotion, slide, scrimOpacity]);

  /** Slides away and fades the scrim first; only then does the caller's action unmount the sheet. */
  const requestClose = useCallback(
    (after: () => void) => {
      if (closingRef.current) return;
      closingRef.current = true;
      setClosing(true);
      if (reduceMotion) {
        slide.setValue(1);
        scrimOpacity.setValue(0);
        after();
        return;
      }
      Animated.parallel([
        Animated.timing(slide, { toValue: 1, duration: SLIDE_MS, useNativeDriver: true }),
        Animated.timing(scrimOpacity, { toValue: 0, duration: SLIDE_MS, useNativeDriver: true }),
      ]).start(({ finished }) => {
        if (finished) after();
      });
    },
    [reduceMotion, slide, scrimOpacity],
  );

  const close = useCallback(() => requestClose(() => onCloseRef.current()), [requestClose]);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => subscription.remove();
  }, [close]);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const target = globalThis as {
      addEventListener?(type: string, listener: (event: { key?: string }) => void): void;
      removeEventListener?(type: string, listener: (event: { key?: string }) => void): void;
    };
    const onKeyDown = (event: { key?: string }) => {
      if (event.key === "Escape") close();
    };
    target.addEventListener?.("keydown", onKeyDown);
    return () => target.removeEventListener?.("keydown", onKeyDown);
  }, [close]);

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 120, elevation: 30 }]}>
      <Animated.View style={{ flex: 1, opacity: scrimOpacity }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Close ${title}`}
          className="flex-1 bg-scrim/40"
          onPress={close}
        />
      </Animated.View>
      <Animated.View
        style={{
          backgroundColor: colors.background,
          paddingBottom: Math.max(insets.bottom, 8),
          transform: [
            {
              translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [0, 240] }),
            },
          ],
        }}
        className="absolute bottom-0 left-0 right-0 rounded-t-[20px] border-t border-border"
      >
        <View className="flex-row items-center gap-2 px-4 pb-2 pt-3">
          <Text accessibilityRole="header" className="flex-1 text-[17px] font-semibold">
            {title}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Close ${title}`}
            className="min-h-[44px] min-w-[44px] items-center justify-center active:opacity-65"
            onPress={close}
          >
            <SymbolView {...symbolProps("xmark")} size={17} tintColor={colors.mutedForeground} />
          </Pressable>
        </View>

        <ScrollView className="max-h-[320px]" showsVerticalScrollIndicator={false}>
          {options.map((option) => (
            <Pressable
              key={option.key}
              accessibilityRole="button"
              accessibilityState={{ selected: option.selected, disabled: closing }}
              disabled={closing}
              className="min-h-[52px] flex-row items-center gap-3 px-4 active:bg-secondary"
              onPress={() => requestClose(() => option.onPress())}
            >
              <View className="flex-1">
                <Text className="text-[15px] text-foreground">{option.label}</Text>
                {option.detail ? (
                  <Text className="mt-0.5 text-[13px] text-muted-foreground">{option.detail}</Text>
                ) : null}
              </View>
              {option.selected ? (
                <SymbolView
                  {...symbolProps("checkmark", { android: "check" })}
                  size={17}
                  tintColor={colors.primary}
                />
              ) : null}
            </Pressable>
          ))}
        </ScrollView>

        {footer ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: closing }}
            disabled={closing}
            className="min-h-[48px] flex-row items-center gap-2 border-t border-border px-4 active:opacity-65"
            onPress={() => requestClose(() => footer.onPress())}
          >
            <Text className="text-[15px] font-medium text-primary">{footer.label}</Text>
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  );
}
