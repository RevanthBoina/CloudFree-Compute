import { router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useMemo, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SignInNotice } from "@/components/kaggle/SignInNotice";
import { SubHeader } from "@/components/navigation/SubHeader";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { useEmptyFaceState } from "@/lib/app-state";
import { describeKaggleFailure, submitKaggleRun } from "@/lib/kaggle-api";
import { readKaggleCredential, saveChatSessionKey } from "@/lib/kaggle-credential";
import { makeIdempotencyKey, uniquePresetRunTarget, type KaggleRunConfig } from "@/lib/kaggle";
import {
  ASPECT_RATIOS,
  buildManifest,
  chatParams,
  imageParams,
  videoParams,
  type AspectRatio,
} from "@/lib/tasks/manifest";
import { presetNotebook } from "@/lib/tasks/runner";
import {
  CUSTOM_CHAT_PRESET_ID,
  customChatPreset,
  describeModel,
  findModel,
  MODEL_PRESETS,
  parseHfModelInput,
} from "@/lib/models/registry";
import { goBackOrHome, openKaggleConnect, openSignIn } from "@/lib/navigation";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

const COUNTS = [1, 2, 3, 4];
const SECONDS = [2, 3, 4, 5];
const CONTEXT_SIZES = [4096, 8192];

/** Starts one curated preset on the connected account. The raw notebook editor stays a step away. */
export default function KagglePresetScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const params = useLocalSearchParams<{ preset?: string }>();
  const { ready, state, signedIn, saveKaggleJob } = useEmptyFaceState();
  const account = state.kaggle.account;

  const [presetId, setPresetId] = useState(() => {
    if (params.preset === CUSTOM_CHAT_PRESET_ID) return CUSTOM_CHAT_PRESET_ID;
    return findModel(typeof params.preset === "string" ? params.preset : null)?.id ?? MODEL_PRESETS[0]!.id;
  });
  const [customLink, setCustomLink] = useState("");
  const [customQuant, setCustomQuant] = useState("");
  const preset = findModel(presetId) ?? MODEL_PRESETS[0]!;
  const selectedCustom = presetId === CUSTOM_CHAT_PRESET_ID;
  const parsedCustom = useMemo(() => parseHfModelInput(customLink), [customLink]);
  const customPreset = useMemo(
    () => (parsedCustom ? customChatPreset(parsedCustom.repository, customQuant) : null),
    [parsedCustom, customQuant],
  );
  const activePreset = selectedCustom ? customPreset : preset;
  const shownPreset = activePreset ?? preset;
  const showChat = selectedCustom || activePreset?.taskType === "chat";
  const [prompt, setPrompt] = useState("");
  const [aspect, setAspect] = useState<AspectRatio>(preset.taskType === "image" ? "1:1" : "16:9");
  const [count, setCount] = useState(1);
  const [seconds, setSeconds] = useState(5);
  const [contextSize, setContextSize] = useState(4096);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idempotencyKey = useRef(makeIdempotencyKey());
  const chatSessionKey = useRef(`cfk_${makeIdempotencyKey().replace(/[^A-Za-z0-9]/g, "")}`);

  const manifest = useMemo(() => {
    if (!activePreset) return null;
    return buildManifest({
      task: activePreset.taskType,
      preset: activePreset.id,
      repository: activePreset.repository,
      prompt,
      params:
        activePreset.taskType === "image"
          ? imageParams(count, aspect)
          : activePreset.taskType === "video"
            ? videoParams(seconds, aspect)
            : chatParams(
                activePreset.quant ?? "",
                contextSize,
                chatSessionKey.current,
                selectedCustom ? parsedCustom?.file : undefined,
              ),
    });
  }, [activePreset, prompt, count, seconds, aspect, contextSize, selectedCustom, parsedCustom]);

  const choosePreset = (id: string) => {
    if (id === CUSTOM_CHAT_PRESET_ID) {
      setPresetId(id);
      return;
    }
    const next = findModel(id);
    if (!next) return;
    setPresetId(next.id);
    if (next.taskType === "image") setAspect("1:1");
    else if (next.taskType === "video") setAspect("16:9");
  };

  const submit = async () => {
    if (busy) return;
    if (!activePreset || !manifest) {
      if (selectedCustom) {
        setError("Paste a HuggingFace repo or .gguf file link to run your own model.");
      }
      return;
    }
    setError(null);
    if (!signedIn) {
      openSignIn();
      return;
    }
    if (!account) {
      openKaggleConnect();
      return;
    }
    setBusy(true);
    try {
      const credential = await readKaggleCredential();
      if (!credential) {
        openKaggleConnect();
        return;
      }
      const minutes = activePreset.taskType === "image" ? 30 : activePreset.taskType === "video" ? 60 : 120;
      const baseTitle =
        activePreset.taskType === "chat"
          ? `${activePreset.label} chat server`
          : `${activePreset.label} · ${prompt}`;
      const target = uniquePresetRunTarget(account.username, baseTitle);
      const run: KaggleRunConfig = {
        notebookRef: target.notebookRef,
        title: target.title,
        code: presetNotebook(manifest),
        language: "python",
        kernelType: "script",
        accelerator: activePreset.accelerator,
        internet: true,
        sessionTimeoutSeconds: minutes * 60,
        datasetSources: [],
      };
      const result = await submitKaggleRun(credential, run, idempotencyKey.current);
      if (activePreset.taskType === "chat") {
        await saveChatSessionKey(result.jobId, chatSessionKey.current);
        chatSessionKey.current = `cfk_${makeIdempotencyKey().replace(/[^A-Za-z0-9]/g, "")}`;
      }
      idempotencyKey.current = makeIdempotencyKey();
      saveKaggleJob(
        {
          jobId: result.jobId,
          username: result.username,
          notebookRef: result.notebookRef,
          notebookUrl: result.notebookUrl,
          title: result.title,
          versionLabel: result.versionLabel,
          versionNumber: result.versionNumber,
          status: result.status,
          failureMessage: result.failureMessage,
          submittedAt: result.submittedAt,
          completedAt: result.completedAt,
          sessionId: result.sessionId,
          lastCheckedAt: Date.now(),
          task: { kind: activePreset.taskType, preset: activePreset.id, prompt: manifest.prompt },
        },
        run,
      );
      router.replace(`/kaggle-job?jobId=${encodeURIComponent(result.jobId)}`);
    } catch (thrown) {
      setError(describeKaggleFailure(thrown));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      className="bg-background"
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <View className="flex-1 bg-background">
        <SubHeader title="Start a task" onBack={goBackOrHome} />

        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingHorizontal: 20,
            paddingTop: 16,
            paddingBottom: insets.bottom + 32,
          }}
        >
          {!signedIn ? (
            <SignInNotice
              className="mb-5"
              detail="You’re signed out of CloudFree-Compute. Sign in to start this run; what you’ve entered here stays as it is."
            />
          ) : null}

          <Text className="mb-2 text-[15px] font-medium">Model</Text>
          <View className="gap-2">
            {MODEL_PRESETS.map((option) => {
              const selected = option.id === preset.id;
              return (
                <Pressable
                  key={option.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={`${option.label}, ${option.taskType}, ${option.status}`}
                  className={`min-h-[64px] flex-row items-center gap-3 rounded-card px-3 py-2 ${
                    selected ? "bg-primary/15" : "bg-card active:bg-secondary"
                  }`}
                  onPress={() => choosePreset(option.id)}
                >
                  <SymbolView
                    {...symbolProps(
                      option.taskType === "image"
                        ? "photo"
                        : option.taskType === "video"
                          ? "film"
                          : "bubble.left.and.bubble.right",
                      {
                        android:
                          option.taskType === "image"
                            ? "image"
                            : option.taskType === "video"
                              ? "movie"
                              : "chat",
                      },
                    )}
                    size={20}
                    tintColor={selected ? colors.primary : colors.mutedForeground}
                  />
                  <View className="flex-1">
                    <Text className="font-medium">{option.label}</Text>
                    <Text className="mt-0.5 text-[13px] text-muted-foreground">
                      {describeModel(option)} · {option.status}
                    </Text>
                  </View>
                  {selected ? (
                    <SymbolView
                      {...symbolProps("checkmark", { android: "check" })}
                      size={16}
                      tintColor={colors.primary}
                    />
                  ) : null}
                </Pressable>
              );
            })}
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: selectedCustom }}
              accessibilityLabel="Your own GGUF model, chat"
              className={`min-h-[64px] flex-row items-center gap-3 rounded-card px-3 py-2 ${
                selectedCustom ? "bg-primary/15" : "bg-card active:bg-secondary"
              }`}
              onPress={() => choosePreset(CUSTOM_CHAT_PRESET_ID)}
            >
              <SymbolView
                {...symbolProps("bubble.left.and.bubble.right", { android: "chat" })}
                size={20}
                tintColor={selectedCustom ? colors.primary : colors.mutedForeground}
              />
              <View className="flex-1">
                <Text className="font-medium">Your own GGUF model</Text>
                <Text className="mt-0.5 text-[13px] text-muted-foreground">
                  Chat · GPU · paste a HuggingFace link
                </Text>
              </View>
              {selectedCustom ? (
                <SymbolView
                  {...symbolProps("checkmark", { android: "check" })}
                  size={16}
                  tintColor={colors.primary}
                />
              ) : null}
            </Pressable>
          </View>

          {showChat ? (
            <>
              {selectedCustom ? (
                <>
                  <Text className="mb-2 mt-6 text-[15px] font-medium">HuggingFace model link</Text>
                  <TextInput
                    accessibilityLabel="HuggingFace model link"
                    className="min-h-[48px] rounded-control bg-card px-4 text-[16px] text-foreground"
                    value={customLink}
                    onChangeText={setCustomLink}
                    placeholder="https://huggingface.co/owner/model-GGUF"
                    placeholderTextColor={colors.mutedForeground}
                    keyboardType="url"
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="next"
                  />
                  <Text className="mb-2 mt-5 text-[15px] font-medium">Quant folder (optional)</Text>
                  <TextInput
                    accessibilityLabel="Quant folder (optional)"
                    className="min-h-[48px] rounded-control bg-card px-4 text-[16px] text-foreground"
                    value={customQuant}
                    onChangeText={setCustomQuant}
                    placeholder="UD-IQ3_XXS"
                    placeholderTextColor={colors.mutedForeground}
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="next"
                  />
                  <Text
                    accessibilityRole={customLink.trim() && !parsedCustom ? "alert" : undefined}
                    className={`mt-3 text-[13px] leading-5 ${
                      customLink.trim() && !parsedCustom
                        ? "text-destructive"
                        : "text-muted-foreground"
                    }`}
                  >
                    {customLink.trim() && !parsedCustom
                      ? "That does not look like a HuggingFace repo or .gguf file link. Example: https://huggingface.co/owner/model-GGUF"
                      : parsedCustom?.file
                        ? `Will download ${parsedCustom.file} from ${parsedCustom.repository}.`
                        : parsedCustom
                          ? `Will download the GGUF files from ${parsedCustom.repository}${customQuant.trim() ? ` in the ${customQuant.trim()} folder` : " at the repo root"}.`
                          : "Paste a repo link, a .gguf file link, or type owner/repo. It runs the same llama-server way as the chat preset above."}
                  </Text>
                </>
              ) : null}
              <Text className="mb-2 mt-6 text-[15px] font-medium">Context window</Text>
              <View className="flex-row gap-2">
                {CONTEXT_SIZES.map((value) => {
                  const selected = value === contextSize;
                  return (
                    <Pressable
                      key={value}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      className={`min-h-[44px] flex-1 items-center justify-center rounded-control ${
                        selected ? "bg-primary" : "bg-secondary active:opacity-70"
                      }`}
                      onPress={() => setContextSize(value)}
                    >
                      <Text
                        className={`text-sm font-medium ${
                          selected ? "text-primary-foreground" : "text-foreground"
                        }`}
                      >
                        {value} tokens
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              {activePreset ? (
                <Text className="mt-3 text-[13px] leading-5 text-muted-foreground">
                  {`Starts llama-server with ${activePreset.repository}${
                    selectedCustom && parsedCustom?.file
                      ? ` — file ${parsedCustom.file}`
                      : ` (${activePreset.quant || "repo root"})`
                  } on your Kaggle GPU — no Hugging Face token required. Cold start downloads the weights and prints a private HTTPS chat URL into the job log.`}
                </Text>
              ) : null}
            </>
          ) : (
            <>
              <Text className="mb-2 mt-6 text-[15px] font-medium">
                {preset.taskType === "image" ? "What should it show?" : "What should happen?"}
              </Text>
              <TextInput
                accessibilityLabel="Prompt"
                className="min-h-[88px] rounded-card bg-card px-3 py-2.5 text-[16px] text-foreground"
                placeholder={
                  preset.taskType === "image"
                    ? "A neon rooftop at night, rain on the glass"
                    : "Waves breaking at dusk, slow camera push"
                }
                placeholderTextColor={colors.mutedForeground}
                value={prompt}
                onChangeText={setPrompt}
                multiline
                textAlignVertical="top"
                maxLength={2000}
              />
              {!prompt.trim() ? (
                <Text className="mt-2 text-[13px] leading-5 text-muted-foreground">
                  Enter a prompt to start on Kaggle.
                </Text>
              ) : null}

              <Text className="mb-2 mt-6 text-[15px] font-medium">Frame</Text>
              <View className="flex-row gap-2">
                {ASPECT_RATIOS.map((ratio) => {
                  const selected = ratio === aspect;
                  return (
                    <Pressable
                      key={ratio}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      className={`min-h-[44px] flex-1 items-center justify-center rounded-control ${
                        selected ? "bg-primary" : "bg-secondary active:opacity-70"
                      }`}
                      onPress={() => setAspect(ratio)}
                    >
                      <Text
                        className={`text-sm font-medium ${
                          selected ? "text-primary-foreground" : "text-foreground"
                        }`}
                      >
                        {ratio}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text className="mb-2 mt-6 text-[15px] font-medium">
                {preset.taskType === "image" ? "Images" : "Length"}
              </Text>
              <View className="flex-row gap-2">
                {(preset.taskType === "image" ? COUNTS : SECONDS).map((value) => {
                  const selected = preset.taskType === "image" ? value === count : value === seconds;
                  return (
                    <Pressable
                      key={value}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      className={`min-h-[44px] flex-1 items-center justify-center rounded-control ${
                        selected ? "bg-primary" : "bg-secondary active:opacity-70"
                      }`}
                      onPress={() =>
                        preset.taskType === "image" ? setCount(value) : setSeconds(value)
                      }
                    >
                      <Text
                        className={`text-sm font-medium ${
                          selected ? "text-primary-foreground" : "text-foreground"
                        }`}
                      >
                        {preset.taskType === "image" ? value : `${value}s`}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}

          <Text className="mt-4 text-[13px] leading-5 text-muted-foreground">
            {selectedCustom && !activePreset ? (
              "Your own GGUF model: paste a HuggingFace repo or .gguf file link above to enable Start."
            ) : (
              <>
                {shownPreset.label} is {shownPreset.status}: no run of it has been checked end to
                end from this app yet.
                {shownPreset.taskType === "image"
                  ? ` ${count} image(s)`
                  : shownPreset.taskType === "video"
                    ? ` ${seconds} seconds`
                    : ` ${contextSize} ctx`}{" "}
                on one {shownPreset.accelerator.toUpperCase()}, from your own Kaggle quota.
              </>
            )}
          </Text>

          {error ? (
            <Text accessibilityRole="alert" className="mt-4 text-sm text-destructive">
              {error}
            </Text>
          ) : null}

          <Button
            className="mt-6"
            onPress={() => void submit()}
            disabled={!ready || busy || (signedIn && Boolean(account) && !manifest)}
          >
            {busy
              ? "Starting…"
              : !signedIn
                ? "Sign in to continue"
                : account
                  ? "Start on Kaggle"
                  : "Connect Kaggle API"}
          </Button>

          <Pressable
            accessibilityRole="button"
            className="mt-4 min-h-[44px] flex-row items-center justify-center gap-2"
            onPress={() => router.push("/kaggle-run")}
          >
            <Text className="text-[15px] font-medium text-primary">
              Advanced: write the notebook code
            </Text>
          </Pressable>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}
