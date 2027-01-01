import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  View,
  type ListRenderItemInfo,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CloudFreeMark } from "@/components/CloudFreeMark";
import { Composer } from "@/components/chat/Composer";
import { copyPlainText, MarkdownMessage } from "@/components/chat/MarkdownMessage";
import { PickerSheet } from "@/components/chat/PickerSheet";
import { QueueStrip } from "@/components/chat/QueueStrip";
import { AppBar } from "@/components/navigation/AppBar";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { buildComposedPrompt, kaggleSnapshotOf } from "@/lib/agent/prompt";
import { createKaggleAgentRuntime } from "@/lib/agent/runtime";
import { runAgentTurn } from "@/lib/agent/turn";
import type { AgentEvent } from "@/lib/agent/tools";
import { ApiError } from "@/lib/api.gen";
import { useEmptyFaceState } from "@/lib/app-state";
import { useComposerClearance } from "@/lib/layout";
import { ChatConnectionError, streamCompletion } from "@/lib/chat-api";
import {
  describeForAgent,
  draftFor,
  modeLabel,
  NEW_CHAT_DRAFT_KEY,
  type ComposerMode,
} from "@/lib/composer";
import {
  canDismissLocally,
  isActiveStatus,
  isUnconfirmedLocalStop,
  KAGGLE_ACTIVE_EVENTS_URL,
  makeIdempotencyKey,
  queueWaitState,
  uniquePresetRunTarget,
  type KaggleRunConfig,
} from "@/lib/kaggle";
import {
  describeKaggleFailure,
  fetchKaggleLogs,
  fetchKaggleStatus,
  stopKaggleRun,
  submitKaggleRun,
} from "@/lib/kaggle-api";
import {
  readChatSessionKey,
  readKaggleCredential,
  saveChatSessionKey,
} from "@/lib/kaggle-credential";
import { findModel, modelsForTask } from "@/lib/models/registry";
import { openKaggleConnect } from "@/lib/navigation";
import { buildManifest, chatParams } from "@/lib/tasks/manifest";
import { latestEndpoint, latestProgress } from "@/lib/tasks/progress";
import { presetNotebook } from "@/lib/tasks/runner";
import { makeChatEvent, type ChatEvent, type ChatMessage } from "@/lib/conversation";
import { summarizeCompute } from "@/lib/compute-summary";
import { readProviderKey, removeProviderKey, saveProviderKey } from "@/lib/secure-provider-key";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

const PROMPT_IDEAS = [
  {
    label: "Run a notebook on Kaggle",
    prompt:
      "Write a small Python notebook, run it on Kaggle, then show me the log and save any output files to my Library.",
  },
  {
    label: "Check my runs",
    prompt: "Check my Kaggle runs and summarise where each one stands.",
  },
];

export default function ChatScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const barClearance = useComposerClearance();
  const {
    state,
    ready,
    storageIssue,
    createConversation,
    startTurn,
    updateAssistant,
    saveKaggleJob,
    updateKaggleJob,
    applyKaggleStatus,
    addKaggleArtifacts,
    setComposerSettings,
    setProvider,
    saveDraft,
  } = useEmptyFaceState();
  const [sending, setSending] = useState(false);
  const [sendIssue, setSendIssue] = useState<string | null>(null);
  const [startingServer, setStartingServer] = useState(false);
  const [stoppingServer, setStoppingServer] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [modelPicker, setModelPicker] = useState(false);
  const [modePicker, setModePicker] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const conversation =
    state.conversations.find((item) => item.id === state.activeConversationId) ?? null;
  const messages = conversation?.messages ?? [];

  // The draft follows the chat: leaving one keeps its text, and the sidebar closing over it changes nothing.
  const draftKey = conversation?.id ?? NEW_CHAT_DRAFT_KEY;
  const [draft, setDraft] = useState(() => draftFor(state.drafts, draftKey));
  const draftsRef = useRef(state.drafts);
  draftsRef.current = state.drafts;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const draftKeyRef = useRef(draftKey);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (draftKeyRef.current === draftKey) return;
    if (draftTimer.current) clearTimeout(draftTimer.current);
    saveDraft(draftKeyRef.current, draftRef.current);
    draftKeyRef.current = draftKey;
    setDraft(draftFor(draftsRef.current, draftKey));
  }, [draftKey, saveDraft]);

  const changeDraft = (text: string) => {
    setDraft(text);
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(() => saveDraft(draftKeyRef.current, text), 600);
  };

  // Leaving Home for another screen keeps whatever was typed, not just what the debounce reached.
  useEffect(() => {
    return () => {
      if (draftTimer.current) clearTimeout(draftTimer.current);
      saveDraft(draftKeyRef.current, draftRef.current);
    };
  }, [saveDraft]);

  const lastMessageId = messages[messages.length - 1]?.id;
  const canSend = ready && !!state.provider && !!draft.trim() && !sending;
  const kaggle = state.kaggle;
  const composer = state.composer;
  const providerModelId = state.provider?.modelId ?? null;
  const compute = useMemo(() => summarizeCompute(kaggle.jobs), [kaggle.jobs]);

  // The agent reads the live Kaggle state through this ref, so a run it starts is visible to the next command.
  const kaggleRef = useRef(kaggle);
  kaggleRef.current = kaggle;

  const snapshot = useMemo(() => kaggleSnapshotOf(kaggle), [kaggle]);
  const choice = useMemo(
    () => describeForAgent(composer, state.provider?.modelId ?? null),
    [composer, state.provider?.modelId],
  );
  const systemPrompt = useMemo(() => buildComposedPrompt(snapshot, choice), [snapshot, choice]);
  const runtime = useMemo(
    () =>
      createKaggleAgentRuntime({
        getKaggleState: () => kaggleRef.current,
        saveJob: saveKaggleJob,
        updateJob: updateKaggleJob,
        applyStatus: applyKaggleStatus,
        addArtifacts: addKaggleArtifacts,
      }),
    [saveKaggleJob, updateKaggleJob, applyKaggleStatus, addKaggleArtifacts],
  );

  const defaultChatPreset = useMemo(() => modelsForTask("chat")[0] ?? null, []);
  // The catalog chat model picked in the model sheet (Auto/null keeps the default). Starting a
  // server runs this preset; a pick made while another server is connected stays pending for
  // the next start and never replaces the connected model's alias on replies.
  const selectedChatPreset = useMemo(() => {
    const picked = findModel(composer.modelId);
    return picked?.taskType === "chat" ? picked : defaultChatPreset;
  }, [composer.modelId, defaultChatPreset]);
  const chatSendModelId =
    composer.modelId &&
    providerModelId &&
    composer.modelId !== providerModelId &&
    findModel(composer.modelId)?.taskType === "chat"
      ? providerModelId
      : (composer.modelId ?? providerModelId);
  const activeChatJob = useMemo(
    () =>
      kaggle.jobs.find((job) => job.task?.kind === "chat" && isActiveStatus(job.status)) ?? null,
    [kaggle.jobs],
  );
  const activeChatProgress = useMemo(
    () => (activeChatJob ? latestProgress(activeChatJob.log ?? null) : null),
    [activeChatJob],
  );
  const unconfirmedStoppedCount = useMemo(
    () =>
      kaggle.jobs.filter((job) => job.task?.kind === "chat" && isUnconfirmedLocalStop(job)).length,
    [kaggle.jobs],
  );
  const autoConnectedRef = useRef<string | null>(null);
  const [providerKeyPresent, setProviderKeyPresent] = useState<boolean | null>(null);
  const [queueNow, setQueueNow] = useState(() => Date.now());
  const activeQueueWait = useMemo(
    () => (activeChatJob ? queueWaitState(activeChatJob, queueNow) : null),
    [activeChatJob, queueNow],
  );
  const [stopFailedLocallyDismissable, setStopFailedLocallyDismissable] = useState(false);

  // Tick every 5s only while a chat server sits in `queued` so wait-time hints stay live without idle timers.
  useEffect(() => {
    if (!activeChatJob || activeChatJob.status !== "queued") {
      setStopFailedLocallyDismissable(false);
      return;
    }
    setQueueNow(Date.now());
    const id = setInterval(() => setQueueNow(Date.now()), 5_000);
    return () => clearInterval(id);
  }, [activeChatJob?.jobId, activeChatJob?.status]);

  // On web, the provider key lives only in memory while state.provider persists in localStorage.
  // Checking it lets the top status strip warn instead of showing a stale green "Live server" dot.
  useEffect(() => {
    if (!ready || !state.provider) {
      setProviderKeyPresent(null);
      return;
    }
    let active = true;
    readProviderKey()
      .then((key) => {
        if (active) setProviderKeyPresent(Boolean(key));
      })
      .catch(() => {
        if (active) setProviderKeyPresent(false);
      });
    return () => {
      active = false;
    };
  }, [ready, state.provider]);

  // While a chat server notebook is booting on Kaggle, poll its log and auto-connect the chat box when ready.
  useEffect(() => {
    if (!ready || !activeChatJob || state.provider) return;
    const live = latestEndpoint(activeChatJob.log ?? null);
    if (live && autoConnectedRef.current !== activeChatJob.jobId) {
      autoConnectedRef.current = activeChatJob.jobId;
      void (async () => {
        try {
          const sessionKey = (await readChatSessionKey(activeChatJob.jobId)) ?? "kaggle-local";
          await saveProviderKey(sessionKey);
          setProvider({
            baseUrl: live.endpoint,
            modelId: live.model ?? activeChatJob.task?.preset ?? "qwen4-35b-a3b-iq3",
          });
        } catch {
          autoConnectedRef.current = null;
          setServerError("Server is ready, but saving the connection failed. Open the run to connect.");
        }
      })();
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      try {
        const credential = await readKaggleCredential();
        if (cancelled || !credential) return;
        const target = {
          notebookRef: activeChatJob.notebookRef,
          versionLabel: activeChatJob.versionLabel,
        };
        const [status, logs] = await Promise.allSettled([
          fetchKaggleStatus(credential, target),
          fetchKaggleLogs(credential, target),
        ]);
        if (cancelled) return;
        if (status.status === "fulfilled") applyKaggleStatus(activeChatJob.jobId, status.value);
        if (logs.status === "fulfilled" && logs.value.log) {
          updateKaggleJob(activeChatJob.jobId, {
            log: logs.value.log,
            logFetchedAt: logs.value.fetchedAt,
          });
        }
      } catch {
        // Retry quietly on the next tick.
      }
      if (!cancelled) timer = setTimeout(() => void tick(), 10_000);
    };
    timer = setTimeout(() => void tick(), 2_000);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [ready, activeChatJob, state.provider, applyKaggleStatus, updateKaggleJob, setProvider]);

  const startChatServer = async () => {
    if (startingServer || !selectedChatPreset) return;
    if (!kaggle.account) {
      openKaggleConnect();
      return;
    }
    setServerError(null);
    setStartingServer(true);
    try {
      const credential = await readKaggleCredential();
      if (!credential) {
        openKaggleConnect();
        return;
      }
      const sessionKey = `cfk_${makeIdempotencyKey().replace(/[^A-Za-z0-9]/g, "")}`;
      const manifest = buildManifest({
        task: "chat",
        preset: selectedChatPreset.id,
        repository: selectedChatPreset.repository,
        prompt: "",
        params: chatParams(
          selectedChatPreset.quant ?? "",
          4096,
          sessionKey,
          selectedChatPreset.file,
        ),
      });
      if (!manifest) {
        setServerError("Could not build the chat server manifest.");
        return;
      }
      const target = uniquePresetRunTarget(
        kaggle.account.username,
        `${selectedChatPreset.label} chat server`,
      );
      const run: KaggleRunConfig = {
        notebookRef: target.notebookRef,
        title: target.title,
        code: presetNotebook(manifest),
        language: "python",
        kernelType: "script",
        accelerator: selectedChatPreset.accelerator,
        internet: true,
        sessionTimeoutSeconds: 120 * 60,
        datasetSources: [],
      };
      const result = await submitKaggleRun(credential, run, makeIdempotencyKey());
      await saveChatSessionKey(result.jobId, sessionKey);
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
          task: { kind: "chat", preset: selectedChatPreset.id, prompt: manifest.prompt },
        },
        run,
      );
    } catch (thrown) {
      setServerError(describeKaggleFailure(thrown));
    } finally {
      setStartingServer(false);
    }
  };

  const stopServer = async () => {
    if (stoppingServer) return;
    setStoppingServer(true);
    setServerError(null);
    abortRef.current?.abort();
    try {
      const provider = state.provider;
      if (provider?.baseUrl) {
        const key = await readProviderKey();
        if (key) {
          // Best effort only: the local agent may already be gone. Stopping the Kaggle run below is
          // the authoritative half, and its answer decides what the strip shows.
          await fetch(`${provider.baseUrl.replace(/\/+$/, "")}/stop`, {
            method: "POST",
            headers: { Authorization: `Bearer ${key}` },
          }).catch(() => {});
        }
      }
      if (activeChatJob) {
        if (activeChatJob.status === "queued" && !activeChatJob.sessionId) {
          applyKaggleStatus(activeChatJob.jobId, {
            status: "cancelAcknowledged",
            failureMessage: null,
            sessionId: null,
            checkedAt: Date.now(),
          });
          updateKaggleJob(activeChatJob.jobId, {
            cancelMessage:
              "This queued run had no live Kaggle session id yet, so it was dismissed on this device. Open it on Kaggle if it starts later.",
          });
          setStopFailedLocallyDismissable(false);
          await removeProviderKey().catch(() => {});
          setProvider(null);
          return;
        }
        const credential = await readKaggleCredential();
        if (!credential) {
          setStopFailedLocallyDismissable(true);
          setServerError(
            "Kaggle credentials are missing on this device, so the run could not be stopped on Kaggle. Reconnect Kaggle or tap Dismiss to clear it here.",
          );
          return;
        }
        try {
          const result = await stopKaggleRun(credential, {
            notebookRef: activeChatJob.notebookRef,
            versionLabel: activeChatJob.versionLabel,
            sessionId: activeChatJob.sessionId,
          });
          // Only now, with Kaggle's answer in hand, does the run read as stopping — and with the
          // status Kaggle reported for it, not one assumed here. A failed stop changes nothing.
          applyKaggleStatus(activeChatJob.jobId, {
            status: result.status,
            failureMessage: null,
            sessionId: activeChatJob.sessionId,
            checkedAt: Date.now(),
          });
          if (result.message) {
            updateKaggleJob(activeChatJob.jobId, { cancelMessage: result.message });
          }
          setStopFailedLocallyDismissable(false);
        } catch (issue) {
          if (issue instanceof ApiError && issue.status === 404) {
            // Kaggle confirms the notebook is gone, so it is stopped everywhere that matters: close
            // the local record with it instead of leaving the strip stuck on a run that is not there.
            applyKaggleStatus(activeChatJob.jobId, {
              status: "cancelAcknowledged",
              failureMessage: null,
              sessionId: activeChatJob.sessionId,
              checkedAt: Date.now(),
            });
            updateKaggleJob(activeChatJob.jobId, {
              cancelMessage:
                "Kaggle no longer lists this notebook, so it was marked stopped on this device.",
            });
            setStopFailedLocallyDismissable(false);
          } else {
            setStopFailedLocallyDismissable(true);
            setServerError(
              `${describeKaggleFailure(issue)} Tap Dismiss to clear it here, or stop it on kaggle.com.`,
            );
            return;
          }
        }
      }
      await removeProviderKey().catch(() => {});
      setProvider(null);
    } finally {
      setStoppingServer(false);
    }
  };

  /**
   * Kaggle accepted a cancel but never acknowledged it, stuck in queue, or no longer lists the run.
   * Closing the local record is the way out: the strip must never leave a person stuck.
   */
  const dismissStoppedServer = () => {
    if (!activeChatJob) return;
    applyKaggleStatus(activeChatJob.jobId, {
      status: "cancelAcknowledged",
      failureMessage: null,
      sessionId: activeChatJob.sessionId,
      checkedAt: Date.now(),
    });
    updateKaggleJob(activeChatJob.jobId, {
      cancelMessage: "Marked stopped on this device. Open Kaggle if you need to stop it there.",
    });
    setStopFailedLocallyDismissable(false);
    setServerError(null);
  };

  useEffect(() => {
    setSendIssue(null);
  }, [conversation?.id]);

  const stopGenerating = () => {
    abortRef.current?.abort();
  };

  const runReply = async (
    conversationId: string,
    assistantId: string,
    requestMessages: Array<Pick<ChatMessage, "role" | "content">>,
  ) => {
    const controller = new AbortController();
    abortRef.current = controller;
    setSending(true);
    setSendIssue(null);
    let content = "";
    let lastFlush = 0;
    const cards: ChatEvent[] = [];
    const show = (status: ChatMessage["status"]) =>
      updateAssistant(
        conversationId,
        assistantId,
        content,
        status,
        cards.length ? [...cards] : undefined,
      );
    const addCard = (event: AgentEvent) => {
      cards.push(makeChatEvent(event));
      show("streaming");
    };

    try {
      const provider = state.provider;
      if (!provider) {
        updateAssistant(conversationId, assistantId, "", "complete");
        router.push("/provider");
        return;
      }
      const apiKey = await readProviderKey();
      if (!apiKey) {
        updateAssistant(conversationId, assistantId, "", "complete");
        router.push("/provider");
        return;
      }

      const turn = await runAgentTurn({
        systemPrompt,
        messages: requestMessages.map(({ role, content: text }) => ({ role, content: text })),
        runtime,
        stream: ({ messages: request, tools }) =>
          streamCompletion({
            baseUrl: provider.baseUrl,
            modelId: chatSendModelId ?? provider.modelId,
            apiKey,
            messages: request,
            thinking: composer.thinking,
            signal: controller.signal,
            ...(tools.length > 0 ? { tools } : {}),
          }),
        onText: (text) => {
          content = text;
          if (Date.now() - lastFlush >= 80) {
            lastFlush = Date.now();
            show("streaming");
          }
        },
        onToolStart: (label) => setWorking(label),
        onEvent: (event) => {
          setWorking(null);
          addCard(event);
        },
        onNotice: (text) =>
          addCard({ tone: "warning", title: "Kaggle commands unavailable", detail: text }),
      });

      content = turn.text;
      setWorking(null);
      if (!content.trim() && cards.length === 0) {
        throw new ChatConnectionError("The model finished without returning a text reply.");
      }
      show("complete");
    } catch (error) {
      if (controller.signal.aborted || (error instanceof Error && error.name === "AbortError")) {
        show("complete");
        return;
      }
      const message =
        error instanceof ChatConnectionError
          ? error.message
          : "The reply could not be completed. Your prompt and any partial reply are saved.";
      updateAssistant(
        conversationId,
        assistantId,
        content,
        "failed",
        cards.length ? [...cards] : undefined,
      );
      setSendIssue(message);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setSending(false);
      setWorking(null);
    }
  };

  const send = () => {
    const prompt = draft.trim();
    if (!ready || !state.provider || sending || !prompt) return;
    const turn = startTurn(prompt);
    if (draftTimer.current) clearTimeout(draftTimer.current);
    saveDraft(draftKey, "");
    setDraft("");
    void runReply(turn.conversationId, turn.assistantId, turn.messages);
  };

  const retry = (failed: ChatMessage) => {
    if (!conversation || sending || !state.provider) return;
    const requestMessages = conversation.messages
      .filter(
        (message) =>
          message.id !== failed.id && (message.role === "user" || message.status === "complete"),
      )
      .map(({ role, content }) => ({ role, content }));
    // A retry starts the reply over: the cards from the failed attempt belong to that attempt.
    updateAssistant(conversation.id, failed.id, "", "streaming", []);
    void runReply(conversation.id, failed.id, requestMessages);
  };

  const renderMessage = ({ item }: ListRenderItemInfo<ChatMessage>) => (
    <MessageRow
      message={item}
      onRetry={() => retry(item)}
      retryEnabled={!sending && !!state.provider && item.id === lastMessageId}
    />
  );

  const emptyConversation = !ready ? (
    <View className="items-center px-6 pt-16">
      <View className="h-12 w-12 rounded-full bg-muted" />
      <View className="mt-5 h-5 w-40 rounded-control bg-muted" />
      <View className="mt-3 h-4 w-56 rounded-control bg-muted" />
    </View>
  ) : (
    <View className="flex-1 items-center justify-center px-7 pb-10">
      <CloudFreeMark size={48} />
      <Text className="mt-5 text-center text-[22px] font-semibold">How can I help you today?</Text>
      <Text className="mt-2 max-w-[340px] text-center text-[15px] leading-5 text-muted-foreground">
        {state.provider
          ? kaggle.account
            ? "Ask a question, or let the agent run a notebook on your Kaggle account."
            : "Your new conversation is ready."
          : activeChatJob
            ? "Your Kaggle server is booting. Tap the status card to follow its log."
            : kaggle.account
              ? "Start the server to begin chatting."
              : "Connect your Kaggle API token to start chatting — no Hugging Face key needed."}
      </Text>
      {state.provider ? (
        <Text className="mt-3 rounded-full bg-secondary px-3 py-1.5 text-[12px] font-medium text-muted-foreground">
          {chatSendModelId ?? state.provider.modelId}
        </Text>
      ) : null}
      {!state.provider ? (
        <View className="mt-5 w-full max-w-[320px] gap-2.5">
          {activeChatJob ? (
            <View className="gap-2">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open Kaggle server run"
                accessibilityHint="Follow the boot log on Kaggle"
                className="min-h-[56px] flex-row items-center gap-3 rounded-card border border-border bg-card px-4 py-3 active:bg-secondary"
                onPress={() =>
                  router.push(`/kaggle-job?jobId=${encodeURIComponent(activeChatJob.jobId)}`)
                }
              >
                <ActivityIndicator
                  size="small"
                  color={activeQueueWait?.stuck ? colors.warning : colors.primary}
                />
                <View className="flex-1">
                  <Text className="font-semibold text-foreground" numberOfLines={2}>
                    {activeChatProgress?.note ??
                      (activeChatJob.status === "queued"
                        ? activeQueueWait?.slow
                          ? `Kaggle queue · ${activeQueueWait.elapsedLabel}`
                          : "Going to start…"
                        : "One moment…")}
                  </Text>
                  <Text className="mt-0.5 text-[12px] text-muted-foreground">
                    {activeQueueWait?.stuck
                      ? "Busy queue, GPU quota reached, or another run active."
                      : "Tap to follow the log"}
                  </Text>
                </View>
                <SymbolView
                  {...symbolProps("chevron.right")}
                  size={16}
                  tintColor={colors.mutedForeground}
                />
              </Pressable>
              {activeQueueWait?.slow || canDismissLocally(activeChatJob, queueNow) ? (
                <View className="flex-row gap-2">
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Open on Kaggle"
                    className="min-h-[40px] flex-1 flex-row items-center justify-center gap-1.5 rounded-control bg-secondary px-3 active:opacity-70"
                    onPress={() => void WebBrowser.openBrowserAsync(activeChatJob.notebookUrl)}
                  >
                    <Text className="text-[13px] font-medium text-foreground">Open on Kaggle</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Dismiss stuck server"
                    className="min-h-[40px] flex-1 flex-row items-center justify-center gap-1.5 rounded-control bg-destructive/10 px-3 active:opacity-70"
                    onPress={dismissStoppedServer}
                  >
                    <Text className="text-[13px] font-semibold text-destructive">
                      Dismiss here
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ) : kaggle.account && defaultChatPreset ? (
            <Button
              className="min-h-[50px]"
              disabled={startingServer}
              onPress={() => void startChatServer()}
            >
              {startingServer
                ? "Going to start…"
                : composer.modelId &&
                    selectedChatPreset &&
                    selectedChatPreset.id === composer.modelId
                  ? `Start ${selectedChatPreset.label} server`
                  : "Start Server"}
            </Button>
          ) : (
            <Button className="min-h-[50px]" onPress={openKaggleConnect}>
              Connect Kaggle API
            </Button>
          )}
          {!activeChatJob && unconfirmedStoppedCount > 0 && !serverError ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Check dismissed runs on Kaggle"
              className="min-h-[36px] items-center justify-center rounded-control bg-warning/10 px-3 py-1.5 active:opacity-70"
              onPress={() => void WebBrowser.openBrowserAsync(KAGGLE_ACTIVE_EVENTS_URL)}
            >
              <Text className="text-center text-[12px] leading-4 text-muted-foreground">
                {unconfirmedStoppedCount === 1
                  ? "1 run dismissed here may still use a Kaggle GPU slot · Check Active Events"
                  : `${unconfirmedStoppedCount} runs dismissed here may still use Kaggle GPU slots · Check Active Events`}
              </Text>
            </Pressable>
          ) : null}
          {serverError ? (
            <View className="gap-2">
              <Text accessibilityRole="alert" className="text-center text-[13px] text-destructive">
                {serverError}
              </Text>
              {/batch gpu session count|session count of \d+ reached/i.test(serverError) ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open Kaggle Active Events"
                  className="min-h-[40px] items-center justify-center rounded-control bg-secondary px-3 active:opacity-70"
                  onPress={() => void WebBrowser.openBrowserAsync(KAGGLE_ACTIVE_EVENTS_URL)}
                >
                  <Text className="text-[13px] font-medium text-foreground">
                    Open Kaggle to stop old runs
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}
      {state.provider && kaggle.account ? (
        <View className="mt-5 w-full max-w-[360px] gap-2">
          {PROMPT_IDEAS.map((idea) => (
            <Pressable
              key={idea.label}
              accessibilityRole="button"
              className="min-h-[44px] flex-row items-center gap-2 rounded-control border border-border bg-card px-3 py-2 active:bg-secondary"
              onPress={() => changeDraft(idea.prompt)}
            >
              <SymbolView
                {...symbolProps("sparkles", { android: "auto_awesome" })}
                size={16}
                tintColor={colors.primary}
              />
              <Text className="flex-1 text-[14px] text-foreground">{idea.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-background"
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <View className="flex-1 bg-background">
        <AppBar
          title="CloudFree-Compute"
          action={{
            label: "New chat",
            icon: "square.and.pencil",
            android: "edit_note",
            onPress: createConversation,
          }}
        />

        {state.provider || activeChatJob ? (
          <>
            <View className="min-h-[44px] flex-row items-center justify-between border-b-hairline border-border/60 bg-background px-4">
              <View className="flex-row items-center gap-2">
                {state.provider && providerKeyPresent === false ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Provider key needed, tap to reconnect"
                    className="min-h-[44px] flex-row items-center gap-2 active:opacity-70"
                    onPress={() => router.push("/provider")}
                  >
                    <View className="h-2 w-2 rounded-full bg-warning" />
                    <Text className="text-[12px] font-medium text-warning">
                      Key needed · Reconnect
                    </Text>
                  </Pressable>
                ) : (
                  <>
                    <View
                      className={`h-2 w-2 rounded-full ${state.provider ? "bg-success" : "bg-warning"}`}
                    />
                    <Text className="text-[12px] font-medium text-muted-foreground">
                      {state.provider
                        ? "Live server"
                        : stoppingServer || activeChatJob?.status === "cancelRequested"
                          ? "Stopping…"
                          : "Starting…"}
                    </Text>
                  </>
                )}
              </View>
              {stoppingServer ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Stopping server"
                  accessibilityState={{ disabled: true }}
                  disabled
                  className="min-h-[44px] flex-row items-center gap-1 rounded-full bg-destructive/10 px-3 opacity-50"
                >
                  <SymbolView
                    {...symbolProps("pause.fill", { android: "pause" })}
                    size={11}
                    tintColor={colors.destructive}
                  />
                  <Text className="text-[12px] font-semibold text-destructive">Stopping…</Text>
                </Pressable>
              ) : !state.provider &&
                activeChatJob &&
                (stopFailedLocallyDismissable ||
                  activeChatJob.status === "cancelRequested" ||
                  canDismissLocally(activeChatJob, queueNow)) ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Mark stopped and dismiss"
                  accessibilityHint="Use when Kaggle has not started or confirmed this run stopped"
                  className="min-h-[44px] flex-row items-center gap-1 rounded-full bg-secondary px-3 active:opacity-70"
                  onPress={dismissStoppedServer}
                >
                  <SymbolView
                    {...symbolProps("xmark")}
                    size={11}
                    tintColor={colors.foreground}
                  />
                  <Text className="text-[12px] font-semibold text-foreground">Dismiss</Text>
                </Pressable>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Stop Server"
                  className="min-h-[44px] flex-row items-center gap-1 rounded-full bg-destructive/10 px-3 active:opacity-70"
                  onPress={() => void stopServer()}
                >
                  <SymbolView
                    {...symbolProps("pause.fill", { android: "pause" })}
                    size={11}
                    tintColor={colors.destructive}
                  />
                  <Text className="text-[12px] font-semibold text-destructive">Stop Server</Text>
                </Pressable>
              )}
            </View>
            {serverError && messages.length > 0 ? (
              <Text
                accessibilityRole="alert"
                className="px-4 pb-2 text-[13px] leading-5 text-destructive"
              >
                {serverError}
              </Text>
            ) : null}
          </>
        ) : null}

        {storageIssue ? (
          <Text accessibilityRole="alert" className="px-5 pb-2 text-sm text-destructive">
            Conversation history could not be saved on this device.
          </Text>
        ) : null}

        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          ListEmptyComponent={emptyConversation}
          contentContainerStyle={{
            flexGrow: 1,
            paddingHorizontal: 20,
            paddingTop: 16,
            paddingBottom: 16,
          }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          onContentSizeChange={() => {
            if (messages.length) listRef.current?.scrollToEnd({ animated: true });
          }}
        />

        {/* The ChatBAR: one line, one row of choices. The queue line appears only when a run is moving. */}
        <View
          style={{
            paddingBottom: Platform.OS === "web" ? barClearance : Math.max(insets.bottom, 8),
          }}
          className="bg-background px-4 pt-2"
        >
          <QueueStrip active={compute.active} onView={() => router.push("/compute")} />
          <Composer
            draft={draft}
            onChangeDraft={changeDraft}
            settings={composer}
            providerModelId={state.provider?.modelId ?? null}
            providerConnected={!!state.provider}
            sending={sending}
            canSend={canSend}
            onSend={send}
            onStop={stopGenerating}
            onToggleThinking={() => setComposerSettings({ thinking: !composer.thinking })}
            onOpenModelPicker={() => setModelPicker(true)}
            onOpenModePicker={() => setModePicker(true)}
            hint={null}
            issue={sendIssue}
            working={working}
          />
        </View>

        {modePicker ? (
          <PickerSheet
            title="Mode"
            onClose={() => setModePicker(false)}
            options={(["chat", "image", "video"] as ComposerMode[]).map((mode) => ({
              key: mode,
              label: modeLabel(mode),
              detail:
                mode === "chat"
                  ? "Answer in the conversation"
                  : `Run a ${modeLabel(mode).toLowerCase()} preset on Kaggle`,
              selected: composer.mode === mode,
              onPress: () => {
                setComposerSettings({ mode });
                setModePicker(false);
              },
            }))}
          />
        ) : null}

        {modelPicker && composer.mode !== "chat" ? (
          <PickerSheet
            title={`${modeLabel(composer.mode)} preset`}
            onClose={() => setModelPicker(false)}
            options={[
              {
                key: "auto",
                label: "Auto",
                detail: `The first ${modeLabel(composer.mode).toLowerCase()} preset`,
                selected: composer.presetId === null,
                onPress: () => {
                  setComposerSettings({ presetId: null });
                  setModelPicker(false);
                },
              },
              ...modelsForTask(composer.mode === "image" ? "image" : "video").map((preset) => ({
                key: preset.id,
                label: preset.label,
                detail: `${preset.status} · ${preset.license}`,
                selected: composer.presetId === preset.id,
                onPress: () => {
                  setComposerSettings({ presetId: preset.id });
                  setModelPicker(false);
                },
              })),
            ]}
            footer={{
              label: "Manage models",
              onPress: () => {
                setModelPicker(false);
                router.push("/models");
              },
            }}
          />
        ) : null}

        {modelPicker && composer.mode === "chat" ? (
          <PickerSheet
            title="Model"
            onClose={() => setModelPicker(false)}
            options={[
              {
                key: "auto",
                label: "Auto",
                detail: state.provider
                  ? `Uses ${state.provider.modelId}`
                  : `Starts ${defaultChatPreset?.label ?? "the default"} server`,
                selected: composer.modelId === null,
                onPress: () => {
                  setComposerSettings({ modelId: null });
                  setModelPicker(false);
                },
              },
              ...modelsForTask("chat").map((preset) => ({
                key: preset.id,
                label: preset.label,
                detail:
                  providerModelId === preset.id
                    ? "Connected now"
                    : `${preset.quant ?? "GGUF"} · ${preset.repository}`,
                selected: composer.modelId === preset.id,
                onPress: () => {
                  setComposerSettings({ modelId: preset.id });
                  setModelPicker(false);
                },
              })),
              ...(state.provider &&
              !modelsForTask("chat").some((preset) => preset.id === providerModelId)
                ? [
                    {
                      key: providerModelId ?? "provider",
                      label: providerModelId ?? "Provider model",
                      detail: "Your provider's model",
                      selected: composer.modelId === providerModelId,
                      onPress: () => {
                        setComposerSettings({ modelId: providerModelId });
                        setModelPicker(false);
                      },
                    },
                  ]
                : []),
            ]}
            footer={{
              label: "Manage models",
              onPress: () => {
                setModelPicker(false);
                router.push("/models");
              },
            }}
          />
        ) : null}
      </View>
    </KeyboardAvoidingView>
  );
}

function toneColor(tone: ChatEvent["tone"], colors: ReturnType<typeof useThemeColors>): string {
  if (tone === "error") return colors.destructive;
  if (tone === "warning") return colors.mutedForeground;
  return colors.primary;
}

function toneSymbol(tone: ChatEvent["tone"]) {
  if (tone === "error") return symbolProps("xmark.circle", { android: "cancel" });
  if (tone === "warning") return symbolProps("exclamationmark.triangle", { android: "warning" });
  if (tone === "success") return symbolProps("checkmark.circle", { android: "check_circle" });
  return symbolProps("bolt", { android: "bolt" });
}

function EventCard({ event }: { event: ChatEvent }) {
  const colors = useThemeColors();
  const tint = toneColor(event.tone, colors);
  const href = event.href;
  return (
    <View
      accessibilityRole="summary"
      className="mb-2 rounded-card border border-border bg-card px-3 py-2"
    >
      <View className="flex-row items-center gap-2">
        <SymbolView {...toneSymbol(event.tone)} size={15} tintColor={tint} />
        <Text className="flex-1 text-[13px] font-semibold text-foreground">{event.title}</Text>
        {href ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open ${event.title}`}
            className="min-h-[44px] justify-center px-1 active:opacity-65"
            onPress={() => router.push(href)}
          >
            <Text className="text-[12px] font-semibold text-primary">Open</Text>
          </Pressable>
        ) : null}
      </View>
      {event.detail ? (
        <Text className="mt-1 text-[12px] leading-4 text-muted-foreground" numberOfLines={4}>
          {event.detail}
        </Text>
      ) : null}
    </View>
  );
}

function StreamingCursor({ color }: { color: string }) {
  const opacity = useRef(new Animated.Value(0.3)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 480, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.25, duration: 480, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return (
    <Animated.View
      accessibilityLabel="Streaming"
      style={{
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: color,
        opacity,
        marginTop: 4,
      }}
    />
  );
}

function MessageRow({
  message,
  onRetry,
  retryEnabled,
}: {
  message: ChatMessage;
  onRetry: () => void;
  retryEnabled: boolean;
}) {
  const user = message.role === "user";
  const colors = useThemeColors();
  const [copied, setCopied] = useState(false);

  const onCopy = () => {
    if (!message.content) return;
    void copyPlainText(message.content).then((ok) => {
      if (!ok) return;
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <View className={`mb-4 w-full ${user ? "items-end" : "items-start"}`}>
      <View
        className={`${user ? "max-w-[88%] rounded-card bg-primary px-4 py-3" : "w-full max-w-[640px] py-1"}`}
      >
        {!user && message.events && message.events.length > 0 ? (
          <View className="mb-2">
            {message.events.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </View>
        ) : null}
        {message.content ? (
          user ? (
            <Text selectable className="text-[16px] leading-6 text-primary-foreground">
              {message.content}
            </Text>
          ) : (
            <MarkdownMessage content={message.content} />
          )
        ) : null}
        {!user && message.status === "streaming" ? (
          <StreamingCursor color={colors.primary} />
        ) : null}
        {!user && message.status === "complete" && message.content ? (
          <View className="mt-1.5 flex-row items-center gap-1">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={copied ? "Copied" : "Copy reply"}
              className="min-h-[44px] flex-row items-center gap-1 rounded px-1.5 active:bg-secondary"
              onPress={onCopy}
            >
              <SymbolView
                {...symbolProps(copied ? "checkmark" : "doc.on.doc", {
                  android: copied ? "check" : "content_copy",
                })}
                size={13}
                tintColor={copied ? colors.primary : colors.mutedForeground}
              />
              <Text
                className={`text-[12px] ${copied ? "text-primary" : "text-muted-foreground"}`}
              >
                {copied ? "Copied" : "Copy"}
              </Text>
            </Pressable>
            {retryEnabled ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Regenerate reply"
                className="min-h-[44px] flex-row items-center gap-1 rounded px-1.5 active:bg-secondary"
                onPress={onRetry}
              >
                <SymbolView
                  {...symbolProps("arrow.clockwise", { android: "refresh" })}
                  size={13}
                  tintColor={colors.mutedForeground}
                />
                <Text className="text-[12px] text-muted-foreground">Regenerate</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {!user && message.status === "failed" ? (
          <View className="mt-1.5 flex-row items-center gap-1">
            <Text className="text-[14px] text-muted-foreground">Response incomplete</Text>
            {retryEnabled ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Retry reply"
                className="min-h-[44px] flex-row items-center gap-1 rounded px-1.5 active:bg-secondary"
                onPress={onRetry}
              >
                <SymbolView
                  {...symbolProps("arrow.clockwise", { android: "refresh" })}
                  size={13}
                  tintColor={colors.primary}
                />
                <Text className="text-[12px] font-medium text-primary">Retry</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}
