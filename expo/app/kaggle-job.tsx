import { router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ApiError } from "@/lib/api.gen";
import { copyPlainText } from "@/components/chat/MarkdownMessage";
import { StatusPill } from "@/components/kaggle/StatusPill";
import { Preview } from "@/components/media/Preview";
import { SubHeader } from "@/components/navigation/SubHeader";
import { TaskCard } from "@/components/kaggle/TaskCard";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { useEmptyFaceState } from "@/lib/app-state";
import {
  describeKaggleFailure,
  fetchKaggleLogs,
  fetchKaggleOutputs,
  fetchKaggleStatus,
  stopKaggleRun,
} from "@/lib/kaggle-api";
import {
  readChatSessionKey,
  readKaggleCredential,
  type KaggleCredential,
} from "@/lib/kaggle-credential";
import { ArtifactSaveError, openArtifact, saveArtifactFile } from "@/lib/kaggle-files";
import {
  canDismissLocally,
  isActiveStatus,
  makeArtifactId,
  queueWaitState,
  relativeTime,
} from "@/lib/kaggle";
import { goBackOrHome, openKaggleConnect } from "@/lib/navigation";
import { saveProviderKey } from "@/lib/secure-provider-key";
import { latestEndpoint } from "@/lib/tasks/progress";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

const POLL_MS = 10_000;

/**
 * True when Kaggle, through our server, confirms this notebook is not there: a 404 — including the server's
 * "does not list … yet" answer for a notebook missing from the account listing. Anything else is transient
 * or a credential problem and keeps the normal retry behaviour.
 */
function isMissingJobError(error: unknown): boolean {
  if (error instanceof ApiError) return error.status === 404;
  return (
    error instanceof Error &&
    /does not list|no longer has that notebook|not found|unlisted/i.test(error.message)
  );
}

/** One run: its state, its log, and the files it produced. */
export default function KaggleJobScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const toast = useToast();
  const params = useLocalSearchParams<{ jobId?: string }>();
  const jobId = typeof params.jobId === "string" ? params.jobId : "";
  const {
    ready,
    state,
    applyKaggleStatus,
    updateKaggleJob,
    addKaggleArtifacts,
    setProvider,
  } = useEmptyFaceState();
  const job = state.kaggle.jobs.find((item) => item.jobId === jobId) ?? null;

  const [busy, setBusy] = useState<
    "refresh" | "logs" | "outputs" | "stop" | `save:${string}` | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);
  const [keyMissing, setKeyMissing] = useState(false);
  const [missingJob, setMissingJob] = useState(false);
  const [expandedLog, setExpandedLog] = useState(false);
  const [copiedLog, setCopiedLog] = useState(false);
  const [queueNow, setQueueNow] = useState(() => Date.now());
  const [stopFailedDismissable, setStopFailedDismissable] = useState(false);
  const logScrollRef = useRef<ScrollViewInstance>(null);
  const fullLogRef = useRef<ScrollViewInstance>(null);
  const missingKey = () => {
    setKeyMissing(true);
    openKaggleConnect();
  };

  const notebookRef = job?.notebookRef ?? "";
  const versionLabel = job?.versionLabel ?? "";
  const active = job ? isActiveStatus(job.status) : false;

  // The missing-notebook card belongs to the run that produced it, not to whatever run opens next.
  useEffect(() => {
    setMissingJob(false);
    setStopFailedDismissable(false);
  }, [jobId]);

  useEffect(() => {
    if (!job || job.status !== "queued") return;
    setQueueNow(Date.now());
    const id = setInterval(() => setQueueNow(Date.now()), 5_000);
    return () => clearInterval(id);
  }, [job?.jobId, job?.status]);

  /**
   * Status, log and output list in one pass; each piece is stored as soon as it arrives. The three calls are made
   * side by side because Kaggle answers them independently: a key that may not read the live log still lists
   * files, and a refused status must not leave the screen empty. The first failure is reported, not thrown.
   */
  const refreshAll = useCallback(
    async (credential: KaggleCredential): Promise<{ failure: unknown | null }> => {
      if (!jobId || !notebookRef || !versionLabel) return { failure: null };
      const target = { notebookRef, versionLabel };
      const [status, logs, outputs] = await Promise.allSettled([
        fetchKaggleStatus(credential, target),
        fetchKaggleLogs(credential, target),
        fetchKaggleOutputs(credential, target),
      ]);
      if (status.status === "fulfilled") applyKaggleStatus(jobId, status.value);
      if (logs.status === "fulfilled" && logs.value.log) {
        updateKaggleJob(jobId, { log: logs.value.log, logFetchedAt: logs.value.fetchedAt });
      }
      if (outputs.status === "fulfilled") {
        updateKaggleJob(jobId, {
          outputs: outputs.value.files,
          outputsFetchedAt: outputs.value.fetchedAt,
        });
      }
      const failed = [status, logs, outputs].find((result) => result.status === "rejected");
      const failure = failed && failed.status === "rejected" ? failed.reason : null;
      // A clean answer means Kaggle lists the run again (or never stopped listing it): the
      // missing-notebook card and its stopped polling no longer apply.
      if (!failure) setMissingJob(false);
      return { failure };
    },
    [jobId, notebookRef, versionLabel, applyKaggleStatus, updateKaggleJob],
  );

  // While Kaggle is still working on the run, keep the screen current; polling only reads. Once Kaggle
  // confirms the notebook is not listed, polling stops for good: asking again would only repeat the error.
  useEffect(() => {
    if (!ready || !jobId || !active || missingJob) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      try {
        const credential = await readKaggleCredential();
        if (cancelled || !credential) return;
        const { failure } = await refreshAll(credential);
        if (failure && isMissingJobError(failure)) {
          setMissingJob(true);
          return;
        }
      } catch {
        // A transient failure leaves the last known state on screen and tries again on the next tick.
      }
      if (!cancelled) timer = setTimeout(() => void tick(), POLL_MS);
    };
    timer = setTimeout(() => void tick(), 2_000);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [ready, jobId, active, missingJob, refreshAll]);

  // A run that finished arrives with a stored status but no log yet; fill it in when the screen opens, and say
  // why if Kaggle would not hand it over, so an empty log is never a dead end.
  useEffect(() => {
    if (!ready || !job || active || missingJob || job.log !== undefined) return;
    void (async () => {
      try {
        const credential = await readKaggleCredential();
        if (!credential) return;
        const { failure } = await refreshAll(credential);
        if (failure && isMissingJobError(failure)) setMissingJob(true);
        if (failure && job.log === undefined) setError(describeKaggleFailure(failure));
      } catch {
        // The screen still shows what it knows; Refresh retries.
      }
    })();
  }, [ready, job, active, missingJob, refreshAll]);

  const withCredential = async (action: (credential: KaggleCredential) => Promise<void>) => {
    setError(null);
    setKeyMissing(false);
    try {
      const credential = await readKaggleCredential();
      if (!credential) {
        missingKey();
        return;
      }
      await action(credential);
    } catch (issue) {
      if (isMissingJobError(issue)) setMissingJob(true);
      setError(describeKaggleFailure(issue));
    }
  };

  const refresh = async () => {
    if (busy) return;
    setBusy("refresh");
    setNote(null);
    await withCredential(async (credential) => {
      const { failure } = await refreshAll(credential);
      if (failure) throw failure;
      setNote("Checked with Kaggle just now.");
    });
    setBusy(null);
  };

  const loadLogs = async () => {
    if (busy || !job) return;
    setBusy("logs");
    await withCredential(async (credential) => {
      const logs = await fetchKaggleLogs(credential, job);
      updateKaggleJob(job.jobId, { log: logs.log, logFetchedAt: logs.fetchedAt });
      if (logs.truncated) setNote("The log is long; the newest part is shown.");
    });
    setBusy(null);
  };

  const copyLog = () => {
    if (!job?.log) return;
    void copyPlainText(job.log).then((ok) => {
      if (!ok) return;
      setCopiedLog(true);
      setTimeout(() => setCopiedLog(false), 1600);
    });
  };

  const saveFile = async (name: string) => {
    if (busy || !job) return;
    setBusy(`save:${name}`);
    setError(null);
    try {
      const credential = await readKaggleCredential();
      if (!credential) {
        missingKey();
        return;
      }
      // Kaggle's links expire quickly, so take a fresh one right before downloading.
      const fresh = await fetchKaggleOutputs(credential, job);
      updateKaggleJob(job.jobId, { outputs: fresh.files, outputsFetchedAt: fresh.fetchedAt });
      const file = fresh.files.find((item) => item.name === name);
      if (!file) {
        setError("Kaggle no longer lists that file for this run.");
        return;
      }
      const saved = await saveArtifactFile({
        url: file.url,
        fileName: file.name,
        folder: `${job.notebookRef}-${job.versionLabel}`,
      });
      // Recorded only after the bytes are on the device, so Library never lists a missing file.
      addKaggleArtifacts([
        {
          id: makeArtifactId(job.jobId, file.name),
          jobId: job.jobId,
          notebookRef: job.notebookRef,
          versionLabel: job.versionLabel,
          name: file.name,
          uri: saved.uri,
          bytes: saved.bytes,
          savedAt: Date.now(),
        },
      ]);
      toast.show({ message: `${file.name} saved to Library`, symbol: "checkmark.circle" });
    } catch (issue) {
      setError(issue instanceof ArtifactSaveError ? issue.message : describeKaggleFailure(issue));
    } finally {
      setBusy(null);
    }
  };

  const stopRun = async () => {
    if (busy || !job) return;
    setBusy("stop");
    setError(null);
    try {
      if (job.status === "queued" && !job.sessionId) {
        updateKaggleJob(job.jobId, {
          status: "cancelAcknowledged",
          completedAt: Date.now(),
          cancelMessage:
            "This queued run had no live Kaggle session id yet, so it was dismissed on this device. Open it on Kaggle if it starts later.",
        });
        setNote("Dismissed on this device. Open Kaggle if you need to stop it there.");
        setConfirmStop(false);
        setStopFailedDismissable(false);
        return;
      }
      const credential = await readKaggleCredential();
      if (!credential) {
        missingKey();
        return;
      }
      const result = await stopKaggleRun(credential, job);
      updateKaggleJob(job.jobId, { status: result.status, cancelMessage: result.message });
      setNote(result.message);
      setConfirmStop(false);
      setStopFailedDismissable(false);
    } catch (issue) {
      setStopFailedDismissable(true);
      setError(`${describeKaggleFailure(issue)} You can also dismiss it on this device below.`);
    } finally {
      setBusy(null);
    }
  };

  /** Closes the local record so a stuck/queued/cancelled run never traps the user. */
  const dismissLocally = () => {
    if (!job) return;
    updateKaggleJob(job.jobId, {
      status: "cancelAcknowledged",
      completedAt: Date.now(),
      cancelMessage: "Marked stopped on this device. Open Kaggle if you need to stop it there.",
    });
    setMissingJob(false);
    setConfirmStop(false);
    setStopFailedDismissable(false);
    setError(null);
    setNote("Marked stopped on this device.");
  };

  /** Kaggle does not list this notebook: close the local record so it leaves the active lists for good. */
  const markMissingStopped = dismissLocally;

  if (!ready) {
    return <View className="flex-1 bg-background" />;
  }

  if (!job) {
    return (
      <View className="flex-1 bg-background">
        <SubHeader title="Run" onBack={goBackOrHome} />
        <View className="flex-1 items-center justify-center px-8">
          <Text className="text-center text-[15px] leading-5 text-muted-foreground">
            This run is not on this device. Its history may have been cleared, or it was started on
            another device.
          </Text>
          <Button variant="tinted" className="mt-4" onPress={() => router.replace("/kaggle")}>
            Open Kaggle compute
          </Button>
        </View>
      </View>
    );
  }

  const savedById = new Map(state.kaggle.artifacts.map((artifact) => [artifact.id, artifact]));
  const savedHere = state.kaggle.artifacts.some((artifact) => artifact.jobId === job.jobId);

  const openSaved = async (id: string) => {
    const artifact = savedById.get(id);
    if (!artifact) return;
    setError(null);
    try {
      await openArtifact(artifact.uri, artifact.name);
    } catch {
      setError(`${artifact.name} could not be opened on this device.`);
    }
  };
  const outputs = job.outputs ?? [];

  return (
    <View className="flex-1 bg-background">
      <SubHeader
        title={job.title || job.notebookRef}
        onBack={goBackOrHome}
        action={{
          label: "Refresh from Kaggle",
          icon: "arrow.clockwise",
          onPress: () => void refresh(),
        }}
      />

      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 16,
          paddingBottom: insets.bottom + 40,
        }}
      >
        <View className="rounded-card bg-card p-4">
          <View className="flex-row items-center gap-3">
            <StatusPill status={job.status} />
            <Text className="flex-1 text-sm text-muted-foreground" numberOfLines={1}>
              {job.versionLabel} · checked {relativeTime(job.lastCheckedAt)}
            </Text>
            {busy === "refresh" ? <ActivityIndicator color={colors.primary} /> : null}
          </View>
          <Text className="mt-3 font-medium" numberOfLines={1}>
            {job.notebookRef}
          </Text>
          <Text className="mt-1 text-sm text-muted-foreground">
            Submitted {relativeTime(job.submittedAt)}
            {job.completedAt ? ` · finished ${relativeTime(job.completedAt)}` : ""}
          </Text>
          <Pressable
            accessibilityRole="button"
            className="mt-3 min-h-[44px] flex-row items-center gap-2 self-start rounded-control bg-primary/15 px-3 active:bg-primary/20"
            onPress={() => void WebBrowser.openBrowserAsync(job.notebookUrl)}
          >
            <SymbolView
              {...symbolProps("arrow.up.right.square", { android: "open_in_new" })}
              size={16}
              tintColor={colors.primary}
            />
            <Text className="text-sm font-semibold text-primary">Open on Kaggle</Text>
          </Pressable>
        </View>

        <TaskCard job={job} />

        {job.failureMessage ? (
          <View className="mt-4 rounded-card bg-destructive/10 p-4">
            <Text className="font-medium text-destructive">Kaggle reported a failure</Text>
            <Text className="mt-1 text-[14px] leading-5 text-destructive">
              {job.failureMessage}
            </Text>
          </View>
        ) : null}

        {active && job.status === "queued" && queueWaitState(job, queueNow).slow ? (
          <View className="mt-4 rounded-card bg-warning/10 p-4">
            <Text className="font-semibold text-foreground">
              Waiting in Kaggle queue · {queueWaitState(job, queueNow).elapsedLabel}
            </Text>
            <Text className="mt-1 text-[14px] leading-5 text-muted-foreground">
              {queueWaitState(job, queueNow).stuck
                ? "Kaggle has not started this run yet. Free queues can stall, your weekly GPU quota may be reached, or another session may be active on kaggle.com."
                : "Kaggle is taking a little longer than usual to assign a worker."}
            </Text>
            <View className="mt-3 flex-row gap-2">
              <Pressable
                accessibilityRole="button"
                className="min-h-[44px] flex-1 items-center justify-center rounded-control bg-secondary px-3 active:opacity-70"
                onPress={() => void WebBrowser.openBrowserAsync(job.notebookUrl)}
              >
                <Text className="text-sm font-medium text-foreground">Open on Kaggle</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                className="min-h-[44px] flex-1 items-center justify-center rounded-control bg-destructive/10 px-3 active:opacity-70"
                onPress={dismissLocally}
              >
                <Text className="text-sm font-semibold text-destructive">Dismiss & retry</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {active ? (
          <View className="mt-4">
            {confirmStop ? (
              <View className="rounded-control bg-muted p-4">
                <Text className="font-medium">Stop this run?</Text>
                <Text className="mt-1 text-sm leading-5 text-muted-foreground">
                  {job.sessionId
                    ? "Kaggle stops the session it is running now."
                    : "Kaggle has not given this run a live session id yet. CloudFree-Compute can dismiss it on this device now, and you can also check it on kaggle.com."}
                </Text>
                <View className="mt-3 flex-row gap-2">
                  <Pressable
                    accessibilityRole="button"
                    className="min-h-[44px] flex-1 items-center justify-center rounded-control bg-secondary"
                    onPress={() => setConfirmStop(false)}
                  >
                    <Text className="font-medium">Keep running</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    className="min-h-[44px] flex-1 items-center justify-center rounded-control bg-destructive"
                    onPress={stopRun}
                  >
                    <Text className="font-medium text-destructive-foreground">
                      {job.status === "queued" && !job.sessionId ? "Dismiss" : "Stop run"}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                className="min-h-[44px] items-center justify-center rounded-control active:bg-secondary"
                onPress={() => setConfirmStop(true)}
              >
                <Text className="font-medium text-destructive">
                  {job.status === "queued" && !job.sessionId ? "Dismiss queued run" : "Stop run"}
                </Text>
              </Pressable>
            )}
            {stopFailedDismissable || canDismissLocally(job, queueNow) ? (
              <Pressable
                accessibilityRole="button"
                className="mt-2 min-h-[44px] items-center justify-center rounded-control bg-secondary active:opacity-70"
                onPress={dismissLocally}
              >
                <Text className="text-sm font-medium text-foreground">
                  Mark stopped on this device
                </Text>
              </Pressable>
            ) : null}
            {job.cancelMessage ? (
              <Text className="mt-2 text-sm text-muted-foreground">{job.cancelMessage}</Text>
            ) : null}
          </View>
        ) : null}

        {!active ? (
          <Button
            variant="tinted"
            className="mt-4 min-h-[52px]"
            onPress={() => router.push(`/kaggle-run?from=${encodeURIComponent(job.jobId)}`)}
          >
            {job.status === "error" ? "Edit and run again" : "Run a new version"}
          </Button>
        ) : null}

        {job.task?.kind === "chat" && latestEndpoint(job.log) ? (
          <View className="mt-4 rounded-card bg-primary/10 p-4">
            <Text className="font-semibold text-foreground">Chat server is ready</Text>
            <Text className="mt-1 font-mono text-[12px] text-muted-foreground" numberOfLines={2}>
              {latestEndpoint(job.log)?.endpoint}
            </Text>
            <Button
              className="mt-3 min-h-[48px]"
              onPress={() => {
                const live = latestEndpoint(job.log);
                if (!live) return;
                void (async () => {
                  try {
                    const sessionKey = (await readChatSessionKey(job.jobId)) ?? "kaggle-local";
                    const modelId = live.model ?? job.task?.preset ?? "qwen4-35b-a3b-iq3";
                    await saveProviderKey(sessionKey);
                    setProvider({
                      baseUrl: live.endpoint,
                      modelId,
                    });
                    toast.show({
                      message: `Connected chat to ${modelId}`,
                      symbol: "checkmark.circle",
                    });
                    router.push("/");
                  } catch {
                    setError("Could not save the chat connection on this device.");
                  }
                })();
              }}
            >
              Connect & open Chat
            </Button>
          </View>
        ) : null}

        <SavedResult jobId={job.jobId} />

        <View className="mt-6">
          <View className="flex-row items-center justify-between pb-2">
            <Text className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
              Logs
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Load logs"
              className="min-h-[44px] min-w-[44px] items-end justify-center px-2"
              onPress={loadLogs}
            >
              <Text className="text-sm font-medium text-primary">
                {busy === "logs" ? "Loading…" : job.log ? "Reload" : "Load logs"}
              </Text>
            </Pressable>
          </View>
          {job.log ? (
            <View>
              <View className="flex-row items-center justify-end gap-1 pb-1">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={copiedLog ? "Log copied" : "Copy log"}
                  className="min-h-[44px] flex-row items-center gap-1.5 rounded-control px-2.5 active:bg-secondary"
                  onPress={copyLog}
                >
                  <SymbolView
                    {...symbolProps(copiedLog ? "checkmark" : "doc.on.doc", {
                      android: copiedLog ? "check" : "content_copy",
                    })}
                    size={15}
                    tintColor={copiedLog ? colors.primary : colors.mutedForeground}
                  />
                  <Text
                    className={`text-[13px] font-medium ${
                      copiedLog ? "text-primary" : "text-muted-foreground"
                    }`}
                  >
                    {copiedLog ? "Copied" : "Copy log"}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Jump to end of log"
                  className="min-h-[44px] flex-row items-center gap-1.5 rounded-control px-2.5 active:bg-secondary"
                  onPress={() => logScrollRef.current?.scrollToEnd({ animated: true })}
                >
                  <SymbolView
                    {...symbolProps("arrow.down", { android: "arrow_downward" })}
                    size={15}
                    tintColor={colors.mutedForeground}
                  />
                  <Text className="text-[13px] font-medium text-muted-foreground">Bottom</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Expand log"
                  className="min-h-[44px] flex-row items-center gap-1.5 rounded-control px-2.5 active:bg-secondary"
                  onPress={() => setExpandedLog(true)}
                >
                  <SymbolView
                    {...symbolProps("arrow.up.right.square", { android: "open_in_new" })}
                    size={15}
                    tintColor={colors.primary}
                  />
                  <Text className="text-[13px] font-medium text-primary">Expand</Text>
                </Pressable>
              </View>
              <View className="rounded-card bg-muted p-3">
                <ScrollView ref={logScrollRef} style={{ maxHeight: 280 }} nestedScrollEnabled>
                  <Text className="font-mono text-[12px] leading-5 text-foreground">{job.log}</Text>
                </ScrollView>
                <Text className="mt-2 text-[12px] text-muted-foreground">
                  Fetched {job.logFetchedAt ? relativeTime(job.logFetchedAt) : "earlier"}
                </Text>
              </View>
            </View>
          ) : (
            <Text className="text-sm leading-5 text-muted-foreground">
              {active
                ? "Kaggle starts writing the log once the run is assigned to a machine."
                : "Load the log to see how the run went."}
            </Text>
          )}
        </View>

        <View className="mt-6">
          <View className="flex-row items-center justify-between pb-2">
            <Text className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
              Output files
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Refresh output files"
              className="min-h-[44px] min-w-[44px] items-end justify-center px-2"
              onPress={refresh}
            >
              <Text className="text-sm font-medium text-primary">Refresh</Text>
            </Pressable>
          </View>
          {outputs.length === 0 ? (
            <Text className="text-sm leading-5 text-muted-foreground">
              {active
                ? "Files appear here once the run finishes."
                : "Kaggle is not listing any files for this run yet."}
            </Text>
          ) : (
            <View className="overflow-hidden rounded-card bg-card">
              {outputs.map((file, index) => {
                const artifactId = makeArtifactId(job.jobId, file.name);
                const saved = savedById.has(artifactId);
                const saving = busy === `save:${file.name}`;
                return (
                  <View key={file.name}>
                    {index > 0 ? <View className="mx-4 h-hairline bg-border" /> : null}
                    <View className="flex-row items-center gap-3 px-4 py-3">
                      <Preview name={file.name} uri={file.url} size={40} />
                      <Text className="flex-1 text-[14px] text-foreground" numberOfLines={1}>
                        {file.name}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={
                          saved ? `Open ${file.name}` : `Save ${file.name} to Library`
                        }
                        className={`min-h-[44px] min-w-[72px] items-center justify-center rounded-control px-3 ${saved ? "bg-secondary active:opacity-70" : "bg-primary/15 active:bg-primary/20"}`}
                        onPress={() =>
                          saved ? void openSaved(artifactId) : void saveFile(file.name)
                        }
                      >
                        <Text
                          className={`text-[13px] font-semibold ${saved ? "text-foreground" : "text-primary"}`}
                        >
                          {saved ? "Open" : saving ? "Saving…" : "Save"}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
          <Text className="mt-3 text-[13px] leading-5 text-muted-foreground">
            Files download straight from Kaggle to this device. A file is added to Library only
            after it is written and checked.
          </Text>
          {savedHere ? (
            <Button variant="ghost" className="mt-2" onPress={() => router.navigate("/library")}>
              View saved files in Library
            </Button>
          ) : null}
        </View>

        {note ? <Text className="mt-4 text-sm text-muted-foreground">{note}</Text> : null}
        {error ? (
          <Text accessibilityRole="alert" className="mt-4 text-[14px] leading-5 text-destructive">
            {error}
          </Text>
        ) : null}
        {missingJob ? (
          <View className="mt-4 rounded-card bg-muted p-4">
            <Text className="font-medium">Kaggle does not list this notebook</Text>
            <Text className="mt-1 text-[14px] leading-5 text-muted-foreground">
              It may not be listed yet, or it may have been renamed, moved or deleted. Open it on
              kaggle.com to check, start a new run, or mark this run stopped on this device.
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open on kaggle.com"
              className="mt-3 min-h-[44px] flex-row items-center gap-2 rounded-control bg-primary/15 px-3 active:bg-primary/20"
              onPress={() => void WebBrowser.openBrowserAsync(job.notebookUrl)}
            >
              <SymbolView
                {...symbolProps("arrow.up.right.square", { android: "open_in_new" })}
                size={15}
                tintColor={colors.primary}
              />
              <Text className="text-[14px] font-semibold text-primary">Open on kaggle.com</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Start a new run"
              className="mt-2 min-h-[44px] flex-row items-center gap-2 rounded-control bg-primary/15 px-3 active:bg-primary/20"
              onPress={() => router.push(`/kaggle-run?from=${encodeURIComponent(job.jobId)}`)}
            >
              <SymbolView
                {...symbolProps("plus.circle", { android: "add_circle" })}
                size={15}
                tintColor={colors.primary}
              />
              <Text className="text-[14px] font-semibold text-primary">Start a new run</Text>
            </Pressable>
            {active ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Mark cancelled and remove from active"
                className="mt-2 min-h-[44px] flex-row items-center gap-2 rounded-control bg-destructive/10 px-3 active:opacity-70"
                onPress={markMissingStopped}
              >
                <SymbolView
                  {...symbolProps("xmark.circle", { android: "cancel" })}
                  size={15}
                  tintColor={colors.destructive}
                />
                <Text className="text-[14px] font-semibold text-destructive">
                  Mark cancelled / remove from active
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {keyMissing ? (
          <Button variant="tinted" className="mt-3" onPress={() => router.navigate("/kaggle")}>
            Reconnect Kaggle
          </Button>
        ) : null}
      </ScrollView>

      {expandedLog && job.log ? (
        <View style={[StyleSheet.absoluteFill, { zIndex: 100, elevation: 20 }]} className="bg-background">
          <SubHeader
            title="Logs"
            onBack={() => setExpandedLog(false)}
            action={{
              label: "Copy log",
              icon: "doc.on.doc",
              android: "content_copy",
              onPress: copyLog,
            }}
          />
          <ScrollView ref={fullLogRef} contentContainerStyle={{ padding: 16, paddingBottom: 24 }}>
            <Text className="font-mono text-[12px] leading-5 text-foreground">{job.log}</Text>
          </ScrollView>
          <View
            className="flex-row items-center justify-between border-t-hairline border-border px-4 pt-2"
            style={{ paddingBottom: Math.max(insets.bottom, 8) }}
          >
            <Text className="text-[12px] text-muted-foreground">
              {copiedLog ? "Log copied" : "Full run log"}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Jump to end of log"
              className="min-h-[44px] flex-row items-center gap-1.5 rounded-control px-3 active:bg-secondary"
              onPress={() => fullLogRef.current?.scrollToEnd({ animated: true })}
            >
              <SymbolView
                {...symbolProps("arrow.down", { android: "arrow_downward" })}
                size={15}
                tintColor={colors.primary}
              />
              <Text className="text-[13px] font-medium text-primary">Jump to bottom</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** The picture or clip this run saved, shown at the size the screen allows. */
function SavedResult({ jobId }: { jobId: string }) {
  const { state } = useEmptyFaceState();
  const saved = state.kaggle.artifacts
    .filter((artifact) => artifact.jobId === jobId && artifact.uri)
    .sort((a, b) => b.savedAt - a.savedAt);
  const image = saved.find((artifact) => /\.(png|jpe?g|webp|gif)$/i.test(artifact.name));
  if (!image) return null;

  return (
    <View className="mt-4 overflow-hidden rounded-card bg-card">
      <Preview name={image.name} uri={image.uri} size={220} fill />
      <Text className="px-4 py-2 text-[13px] text-muted-foreground" numberOfLines={1}>
        {image.name} · saved to Library
      </Text>
    </View>
  );
}
