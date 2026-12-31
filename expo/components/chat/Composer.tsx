// The ChatBAR: one line of message, one row of choices, and a send arrow. Compact by design — the conversation
// above it is the screen, not the input box.
import { SymbolView } from "expo-symbols";
import type { ComponentProps, ReactNode } from "react";
import { Pressable, TextInput, View } from "react-native";

import { Text } from "@/components/ui/Text";
import { modeLabel, modelLabel, type ComposerSettings } from "@/lib/composer";
import { findModel } from "@/lib/models/registry";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

export function Composer({
  draft,
  onChangeDraft,
  settings,
  providerModelId,
  providerConnected,
  sending,
  canSend,
  onSend,
  onStop,
  onToggleThinking,
  onOpenModelPicker,
  onOpenModePicker,
  hint,
  issue,
  working,
}: {
  draft: string;
  onChangeDraft(text: string): void;
  settings: ComposerSettings;
  providerModelId: string | null;
  providerConnected: boolean;
  sending: boolean;
  canSend: boolean;
  onSend(): void;
  onStop(): void;
  onToggleThinking(): void;
  onOpenModelPicker(): void;
  onOpenModePicker(): void;
  hint: string | null;
  issue: string | null;
  working: string | null;
}) {
  const colors = useThemeColors();

  return (
    <View className="gap-1">
      {working ? (
        <Text accessibilityLiveRegion="polite" className="px-1 text-[13px] text-muted-foreground">
          {working}…
        </Text>
      ) : null}
      {issue ? (
        <Text accessibilityRole="alert" className="px-1 pb-1 text-sm text-destructive">
          {issue}
        </Text>
      ) : null}

      <View className="rounded-card border border-border bg-card px-2 pb-1 pt-1.5 shadow-sm dark:shadow-none">
        <View className="flex-row items-end gap-1">
          <TextInput
            accessibilityLabel="Message CloudFree-Compute"
            className="max-h-[88px] min-h-[36px] flex-1 px-2 py-1.5 text-[16px] text-foreground"
            placeholder={hint ?? "Message CloudFree-Compute…"}
            placeholderTextColor={colors.mutedForeground}
            value={draft}
            onChangeText={onChangeDraft}
            editable={providerConnected && !sending}
            multiline
            textAlignVertical="center"
            returnKeyType="send"
            blurOnSubmit={false}
            onSubmitEditing={onSend}
            autoCorrect
          />
          {sending ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Stop generating"
              className="min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-foreground active:opacity-80"
              onPress={onStop}
            >
              <SymbolView
                {...symbolProps("stop.fill", { android: "stop" })}
                size={14}
                tintColor={colors.background}
              />
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send message"
              accessibilityState={{ disabled: !canSend }}
              disabled={!canSend}
              className={`min-h-[44px] min-w-[44px] items-center justify-center rounded-full ${
                canSend ? "bg-primary active:opacity-80" : "bg-secondary"
              }`}
              onPress={onSend}
            >
              <SymbolView
                {...symbolProps("arrow.up", { android: "arrow_upward" })}
                size={18}
                tintColor={canSend ? colors.primaryForeground : colors.mutedForeground}
              />
            </Pressable>
          )}
        </View>

        <View className="flex-row flex-wrap items-center gap-x-0.5 pb-0.5 pl-0.5">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Choose model"
            accessibilityHint="Pick a model to run or chat with"
            className="min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-secondary active:opacity-70"
            onPress={onOpenModelPicker}
          >
            <SymbolView
              {...symbolProps("plus", { android: "add" })}
              size={18}
              tintColor={colors.foreground}
            />
          </Pressable>
          <Chip
            label={modeLabel(settings.mode)}
            accessibilityLabel={`Mode, ${modeLabel(settings.mode)}`}
            accessibilityHint="Choose what this message should make"
            onPress={onOpenModePicker}
          >
            <SymbolView
              {...symbolProps("chevron.down", { android: "expand_more" })}
              size={10}
              tintColor={colors.mutedForeground}
            />
          </Chip>
          {providerConnected ? (
            <>
              <Chip
                label={
                  settings.mode === "chat"
                    ? `Model: ${findModel(settings.modelId)?.label ?? modelLabel(settings, providerModelId)}`
                    : settings.presetId
                      ? (findModel(settings.presetId)?.label ?? settings.presetId)
                      : "Preset: Auto"
                }
                accessibilityLabel={`Model, ${modelLabel(settings, providerModelId)}`}
                accessibilityHint="Choose the model for your next message"
                onPress={onOpenModelPicker}
              >
                <SymbolView
                  {...symbolProps("chevron.down", { android: "expand_more" })}
                  size={10}
                  tintColor={colors.mutedForeground}
                />
              </Chip>
              {settings.mode === "chat" ? (
                <Chip
                  label="Thinking"
                  accessibilityLabel={settings.thinking ? "Thinking on" : "Thinking off"}
                  accessibilityState={{ checked: settings.thinking }}
                  highlighted={settings.thinking}
                  onPress={onToggleThinking}
                >
                  <SymbolView
                    {...symbolProps("sparkles", { android: "auto_awesome" })}
                    size={11}
                    tintColor={settings.thinking ? colors.primary : colors.mutedForeground}
                  />
                </Chip>
              ) : null}
            </>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/** A 44pt hit area wrapping a compact visible pill. */
function Chip({
  label,
  children,
  highlighted = false,
  onPress,
  ...accessibility
}: {
  label: string;
  children?: ReactNode;
  highlighted?: boolean;
  onPress(): void;
} & Pick<
  ComponentProps<typeof Pressable>,
  "accessibilityLabel" | "accessibilityHint" | "accessibilityState"
>) {
  return (
    <Pressable
      accessibilityRole="button"
      className="min-h-[44px] items-center justify-center active:opacity-70"
      onPress={onPress}
      {...accessibility}
    >
      <View
        className={`flex-row items-center gap-1 rounded-full px-2.5 py-1 ${
          highlighted ? "bg-primary/15" : "bg-secondary"
        }`}
      >
        <Text
          className={`text-[12px] ${
            highlighted ? "font-medium text-primary" : "text-foreground"
          }`}
          numberOfLines={1}
        >
          {label}
        </Text>
        {children}
      </View>
    </Pressable>
  );
}
