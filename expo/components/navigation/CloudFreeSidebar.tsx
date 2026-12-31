// The only global navigation surface: every destination, the pinned shortlist, and the chronological history.
// Rows lead to screens that exist — a destination appears here when its screen lands, never before.
import { router } from "expo-router";
import { SymbolView, type AndroidSymbol, type SFSymbol } from "expo-symbols";
import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  Animated,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/ui/Text";
import { useEmptyFaceState } from "@/lib/app-state";
import type { Conversation } from "@/lib/conversation";
import { relativeTime } from "@/lib/kaggle";
import { useReduceMotion } from "@/lib/motion";
import { historySections, pinnedConversations } from "@/lib/pins";
import {
  buildSearchIndex,
  querySearchIndex,
  type SearchCategory,
  type SearchHit,
} from "@/lib/search";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

import { useSidebar } from "./SidebarProvider";
import { useSidebarDismiss } from "./use-sidebar-dismiss";

const PANEL_MAX_WIDTH = 320;
/** Share of the screen the drawer takes; the rest shows the screen it was opened over. */
const PANEL_WIDTH_SHARE = 0.8;

const SEARCH_CATEGORY_LABELS: Record<SearchCategory, string> = {
  chats: "Chats",
  tasks: "Tasks",
  files: "Files",
  models: "Models",
};

const SEARCH_ICONS: Record<
  SearchCategory,
  { icon: "bubble.left" | "cpu" | "doc.text" | "cube"; android: string }
> = {
  chats: { icon: "bubble.left", android: "chat_bubble" },
  tasks: { icon: "cpu", android: "memory" },
  files: { icon: "doc.text", android: "description" },
  models: { icon: "cube", android: "deployed_code" },
};

type SearchResultRow =
  | { kind: "header"; category: SearchCategory }
  | { kind: "hit"; hit: SearchHit };

interface Row {
  key: string;
  label: string;
  icon: SFSymbol;
  /** The Material Symbol Android and web draw, when the table has no entry for the SF name. */
  android?: AndroidSymbol;
  onPress(): void;
}

function Row({ row }: { row: Row }) {
  const colors = useThemeColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={row.label}
      accessibilityHint="Opens full screen"
      className="min-h-[48px] flex-row items-center gap-3 rounded-control px-3 active:bg-secondary"
      onPress={row.onPress}
    >
      <SymbolView
        {...symbolProps(row.icon, { android: row.android })}
        size={20}
        tintColor={colors.foreground}
      />
      <Text className="flex-1 text-[15px] text-foreground">{row.label}</Text>
      <SymbolView {...symbolProps("chevron.right")} size={14} tintColor={colors.mutedForeground} />
    </Pressable>
  );
}

/** A plain section label, the way the drawer the reference shows groups its list. */
function SectionLabel({ label }: { label: string }) {
  return <Text className="px-3 pb-1 pt-4 text-[15px] text-foreground">{label}</Text>;
}

function ConversationRow({
  conversation,
  pinned,
  active,
  onOpen,
  onTogglePin,
}: {
  conversation: Conversation;
  pinned: boolean;
  active: boolean;
  onOpen(): void;
  onTogglePin(): void;
}) {
  const colors = useThemeColors();
  return (
    <View className={`flex-row items-center rounded-full ${active ? "bg-secondary" : ""}`}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${conversation.title}`}
        accessibilityState={{ selected: active }}
        className="min-h-[44px] flex-1 justify-center rounded-full px-3 active:bg-secondary"
        onPress={onOpen}
      >
        <Text
          className={`text-[15px] ${active ? "font-medium text-primary" : "text-foreground"}`}
          numberOfLines={1}
        >
          {conversation.title}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={pinned ? `Unpin ${conversation.title}` : `Pin ${conversation.title}`}
        className="min-h-[44px] min-w-[44px] items-center justify-center active:opacity-65"
        onPress={onTogglePin}
      >
        <SymbolView
          {...symbolProps(pinned ? "pin.fill" : "pin")}
          size={16}
          tintColor={pinned ? colors.primary : colors.mutedForeground}
        />
      </Pressable>
    </View>
  );
}

export function CloudFreeSidebar() {
  const { isOpen, close } = useSidebar();
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const { width } = useWindowDimensions();
  const {
    ready,
    state,
    accountEmail,
    createConversation,
    selectConversation,
    togglePinnedConversation,
  } = useEmptyFaceState();

  const reduceMotion = useReduceMotion();
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const searchInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const searchActive = searchFocused || query.length > 0;

  const exitSearch = () => {
    setQuery("");
    setSearchFocused(false);
    searchInputRef.current?.blur();
  };

  // Closing the drawer always resets the search, so reopening lands on the normal rows.
  useEffect(() => {
    if (!isOpen) {
      setQuery("");
      setSearchFocused(false);
    }
  }, [isOpen]);

  const slide = useRef(new Animated.Value(-1)).current;
  const [mounted, setMounted] = useState(isOpen);
  const panelWidth = Math.min(PANEL_MAX_WIDTH, Math.round(width * PANEL_WIDTH_SHARE));

  // Animate both in and out with a damped spring, unmounting only after the slide-out finishes;
  // under Reduce Motion the drawer is simply there, with no travel to speak of.
  useEffect(() => {
    if (isOpen) setMounted(true);
    const animation = reduceMotion
      ? Animated.timing(slide, { toValue: isOpen ? 0 : -1, duration: 0, useNativeDriver: true })
      : Animated.spring(slide, {
          toValue: isOpen ? 0 : -1,
          useNativeDriver: true,
          stiffness: 170,
          damping: 22,
          mass: 0.9,
        });
    animation.start(({ finished }) => {
      if (finished && !isOpen) setMounted(false);
    });
    return () => animation.stop();
  }, [isOpen, slide, reduceMotion]);

  // Back or Escape first leaves search (restoring the rows); only then does it close the drawer.
  useSidebarDismiss(isOpen, searchActive ? exitSearch : close);

  const pinned = useMemo(
    () => pinnedConversations(state.conversations, state.pinnedConversationIds),
    [state.conversations, state.pinnedConversationIds],
  );
  const pinnedIds = useMemo(
    () => new Set(state.pinnedConversationIds),
    [state.pinnedConversationIds],
  );
  const sections = useMemo(
    () => historySections(state.conversations.filter((item) => !pinnedIds.has(item.id))),
    [state.conversations, pinnedIds],
  );
  const activeJobs = state.kaggle.jobs.filter(
    (job) =>
      job.status === "queued" || job.status === "running" || job.status === "cancelRequested",
  );

  const searchIndex = useMemo(
    () =>
      buildSearchIndex({
        conversations: state.conversations,
        jobs: state.kaggle.jobs,
        artifacts: state.kaggle.artifacts,
      }),
    [state.conversations, state.kaggle.jobs, state.kaggle.artifacts],
  );
  const searchHits = useMemo(
    () => querySearchIndex(searchIndex, query),
    [searchIndex, query],
  );
  const searchRows = useMemo<SearchResultRow[]>(() => {
    const rows: SearchResultRow[] = [];
    let lastCategory: SearchCategory | null = null;
    for (const hit of searchHits) {
      if (hit.category !== lastCategory) {
        rows.push({ kind: "header", category: hit.category });
        lastCategory = hit.category;
      }
      rows.push({ kind: "hit", hit });
    }
    return rows;
  }, [searchHits]);

  const openHit = (hit: SearchHit) => {
    searchInputRef.current?.blur();
    switch (hit.target.type) {
      case "chats":
        selectConversation(hit.target.id);
        close();
        router.navigate("/");
        return;
      case "tasks":
        close();
        router.push(`/kaggle-job?jobId=${encodeURIComponent(hit.target.id)}`);
        return;
      case "files":
        close();
        router.navigate("/library");
        return;
      case "models":
        close();
        router.navigate("/models");
        return;
    }
  };

  const go = (
    path:
      | "/"
      | "/projects"
      | "/compute"
      | "/plugins"
      | "/library"
      | "/models"
      | "/settings"
      | "/account",
  ) => {
    close();
    router.navigate(path);
  };

  const openConversation = (id: string) => {
    selectConversation(id);
    close();
    router.navigate("/");
  };

  const rows: Row[] = [
    {
      key: "new",
      label: "New chat",
      icon: "square.and.pencil",
      android: "edit_square",
      onPress: () => {
        createConversation();
        close();
        router.navigate("/");
      },
    },
    {
      key: "projects",
      label: "Projects",
      icon: "folder",
      android: "folder",
      onPress: () => go("/projects"),
    },
    {
      key: "compute",
      label: "Compute",
      icon: "cpu",
      android: "memory",
      onPress: () => go("/compute"),
    },
    {
      key: "plugins",
      label: "Plugins",
      icon: "puzzlepiece",
      android: "extension",
      onPress: () => go("/plugins"),
    },
    {
      key: "library",
      label: "Your Library",
      icon: "square.stack",
      android: "inventory_2",
      onPress: () => go("/library"),
    },
    {
      key: "models",
      label: "Models",
      icon: "cube",
      android: "deployed_code",
      onPress: () => go("/models"),
    },
  ];

  const accountName =
    accountEmail ?? (state.kaggle.account ? `@${state.kaggle.account.username}` : "This device");

  if (!mounted) return null;

  return (
    // A sibling overlay painted after the navigator, not a modal: a modal's own window can end up beneath the
    // screens it is meant to cover, which is exactly what a drawer must not do.
    <View
      style={[StyleSheet.absoluteFill, { zIndex: 100, elevation: 24 }]}
      accessibilityViewIsModal
    >
      <View className="flex-1 flex-row">
        <Animated.View
          style={{
            width: panelWidth,
            // An explicit surface colour keeps the panel opaque whatever platform resolves the class to.
            backgroundColor: colors.background,
            paddingTop: insets.top,
            paddingBottom: insets.bottom,
            transform: [
              {
                translateX: slide.interpolate({
                  inputRange: [-1, 0],
                  outputRange: [-panelWidth, 0],
                }),
              },
            ],
          }}
          className="h-full bg-background"
        >
          {/* A shortlist, never a full screen: every row here opens a screen of its own. */}
          <View className="flex-row items-center gap-1 px-3 pb-1 pt-2">
            <View
              className={`min-h-[44px] min-w-0 flex-1 flex-row items-center gap-2 overflow-hidden rounded-full bg-secondary px-3 ${
                searchFocused ? "border-hairline border-primary" : "border-hairline border-transparent"
              }`}
            >
              <SymbolView
                {...symbolProps("magnifyingglass")}
                size={17}
                tintColor={colors.mutedForeground}
              />
              <TextInput
                ref={searchInputRef}
                accessibilityLabel="Search chats, runs, files and models"
                className="min-h-[44px] min-w-0 flex-1 text-[15px] text-foreground outline-none"
                placeholder="Search for chats"
                placeholderTextColor={colors.mutedForeground}
                value={query}
                onChangeText={setQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setSearchFocused(false)}
                onKeyPress={(event) => {
                  // Escape leaves search here, where the key was pressed; the drawer's own dismiss
                  // listener then gets the second press and closes it.
                  if (event.nativeEvent.key === "Escape") {
                    event.preventDefault();
                    exitSearch();
                  }
                }}
                autoCorrect={false}
                autoCapitalize="none"
                returnKeyType="search"
              />
              {query.length > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  className="min-h-[44px] min-w-[44px] items-center justify-center active:opacity-65"
                  onPress={exitSearch}
                >
                  <SymbolView
                    {...symbolProps("xmark.circle.fill")}
                    size={17}
                    tintColor={colors.mutedForeground}
                  />
                </Pressable>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close menu"
              className="min-h-[44px] min-w-[44px] items-center justify-center active:opacity-65"
              onPress={close}
            >
              <SymbolView {...symbolProps("xmark")} size={17} tintColor={colors.mutedForeground} />
            </Pressable>
          </View>

          {searchActive ? (
            <FlatList
              className="flex-1"
              data={searchRows}
              keyExtractor={(row) =>
                row.kind === "header" ? `header-${row.category}` : row.hit.id
              }
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 16 }}
              ListEmptyComponent={
                <Text className="px-3 py-4 text-sm leading-5 text-muted-foreground">
                  {query.trim()
                    ? `No matches for "${query.trim()}".`
                    : "Search chats, runs, saved files and models on this device."}
                </Text>
              }
              renderItem={({ item }) =>
                item.kind === "header" ? (
                  <Text className="px-3 pb-1 pt-4 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {SEARCH_CATEGORY_LABELS[item.category]}
                  </Text>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${item.hit.title}`}
                    accessibilityHint={item.hit.snippet ?? undefined}
                    className="min-h-[56px] flex-row items-center gap-3 rounded-control px-3 py-2 active:bg-secondary"
                    onPress={() => openHit(item.hit)}
                  >
                    <SymbolView
                      {...symbolProps(SEARCH_ICONS[item.hit.category].icon)}
                      size={20}
                      tintColor={colors.primary}
                    />
                    <View className="flex-1">
                      <Text className="text-[15px] font-medium text-foreground" numberOfLines={1}>
                        {item.hit.title}
                      </Text>
                      <Text className="mt-0.5 text-sm text-muted-foreground" numberOfLines={2}>
                        {item.hit.snippet ?? SEARCH_CATEGORY_LABELS[item.hit.category]}
                      </Text>
                    </View>
                    <Text className="text-[12px] text-muted-foreground">
                      {item.hit.at > 0
                        ? relativeTime(item.hit.at)
                        : SEARCH_CATEGORY_LABELS[item.hit.category]}
                    </Text>
                  </Pressable>
                )
              }
            />
          ) : (
          <ScrollView
            className="flex-1"
            contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 16 }}
            showsVerticalScrollIndicator={false}
          >
            <View className="gap-0.5">
              {rows.map((row) => (
                <Row key={row.key} row={row} />
              ))}
            </View>

            {activeJobs.length > 0 ? (
              <>
                <Text className="px-3 pb-1 pt-4 text-[15px] text-foreground">Running</Text>
                {activeJobs.map((job) => (
                  <Pressable
                    key={job.jobId}
                    accessibilityRole="button"
                    accessibilityLabel={`Open run ${job.title || job.notebookRef}`}
                    accessibilityHint="Opens the run full screen"
                    className="min-h-[44px] flex-row items-center gap-2 rounded-full px-3 active:bg-secondary"
                    onPress={() => {
                      close();
                      router.push(`/kaggle-job?jobId=${encodeURIComponent(job.jobId)}`);
                    }}
                  >
                    <SymbolView
                      {...symbolProps("shippingbox")}
                      size={15}
                      tintColor={colors.primary}
                    />
                    <Text className="flex-1 text-[15px] text-foreground" numberOfLines={1}>
                      {job.title || job.notebookRef}
                    </Text>
                    <Text className="text-[12px] text-muted-foreground">
                      {job.status === "queued" ? "Queued" : "Running"}
                    </Text>
                  </Pressable>
                ))}
              </>
            ) : null}

            <Text className="px-3 pb-1 pt-4 text-[15px] text-foreground">Chats</Text>

            {ready && pinned.length === 0 && sections.length === 0 ? (
              <Text className="px-3 py-1 text-[13px] leading-5 text-muted-foreground">
                Chats you start appear here.
              </Text>
            ) : null}

            {pinned.map((conversation) => (
              <ConversationRow
                key={conversation.id}
                conversation={conversation}
                pinned
                active={conversation.id === state.activeConversationId}
                onOpen={() => openConversation(conversation.id)}
                onTogglePin={() => togglePinnedConversation(conversation.id)}
              />
            ))}

            {sections.map((section) => (
              <View key={section.key}>
                <Text className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  {section.label}
                </Text>
                {section.items.map((conversation) => (
                  <ConversationRow
                    key={conversation.id}
                    conversation={conversation}
                    pinned={false}
                    active={conversation.id === state.activeConversationId}
                    onOpen={() => openConversation(conversation.id)}
                    onTogglePin={() => togglePinnedConversation(conversation.id)}
                  />
                ))}
              </View>
            ))}
          </ScrollView>
          )}

          <View className="border-t border-border px-3 pb-2 pt-2">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open account"
              className="min-h-[48px] flex-row items-center gap-3 rounded-control px-2 active:bg-secondary"
              onPress={() => go("/account")}
            >
              <View className="h-8 w-8 items-center justify-center rounded-full bg-secondary">
                {accountEmail || state.kaggle.account ? (
                  <Text className="text-[13px] font-semibold text-foreground">
                    {accountName.slice(0, 1).toUpperCase()}
                  </Text>
                ) : (
                  <SymbolView
                    {...symbolProps("person.crop.circle", { android: "account_circle" })}
                    size={22}
                    tintColor={colors.mutedForeground}
                  />
                )}
              </View>
              <Text className="flex-1 text-[14px] text-foreground" numberOfLines={1}>
                {accountName}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open settings"
              className="min-h-[44px] flex-row items-center gap-3 rounded-control px-2 active:bg-secondary"
              onPress={() => go("/settings")}
            >
              <SymbolView
                {...symbolProps("gearshape")}
                size={18}
                tintColor={colors.mutedForeground}
              />
              <Text className="flex-1 text-[15px] text-foreground">Settings</Text>
            </Pressable>
            <Text className="mt-1 px-2 text-[11px] text-muted-foreground">
              {activeJobs.length > 0
                ? `${activeJobs.length} run${activeJobs.length === 1 ? "" : "s"} in progress on Kaggle`
                : "No run in progress"}
            </Text>
          </View>
        </Animated.View>

        <Animated.View
          style={{
            flex: 1,
            opacity: slide.interpolate({ inputRange: [-1, 0], outputRange: [0, 1] }),
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close menu"
            className="flex-1 bg-scrim/40"
            onPress={close}
          />
        </Animated.View>
      </View>
    </View>
  );
}
