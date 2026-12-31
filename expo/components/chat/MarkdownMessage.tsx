// Lightweight cross-platform Markdown renderer for assistant replies (no extra npm dependency).
// Handles headings, bold/italic, inline code, links, lists, blockquotes, tables, and fenced code blocks with Copy.
import { useState } from "react";
import { Linking, Pressable, ScrollView, View } from "react-native";
import { SymbolView } from "expo-symbols";

import { Text } from "@/components/ui/Text";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

export async function copyPlainText(value: string): Promise<boolean> {
  try {
    const nav = (
      globalThis as { navigator?: { clipboard?: { writeText(text: string): Promise<void> } } }
    ).navigator;
    if (nav?.clipboard) {
      await nav.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Unavailable on this runtime.
  }
  return false;
}

type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "code"; lang: string; code: string }
  | { kind: "blockquote"; text: string }
  | { kind: "bullet"; items: string[] }
  | { kind: "ordered"; items: string[] }
  | { kind: "table"; headers: string[]; rows: string[][] }
  | { kind: "hr" }
  | { kind: "paragraph"; text: string };

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|") && !trimmed.includes("-")) return false;
  return /^\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(trimmed);
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function parseBlocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i] ?? "";
    const trimmed = raw.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block (also supports still-streaming unclosed fence cleanly).
    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[i] ?? "");
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ kind: "code", lang, code: codeLines.join("\n") });
      continue;
    }

    // Horizontal rule.
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ kind: "hr" });
      i += 1;
      continue;
    }

    // Heading.
    const headingMatch = /^(#{1,4})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      blocks.push({
        kind: "heading",
        level: headingMatch[1]!.length,
        text: headingMatch[2] ?? "",
      });
      i += 1;
      continue;
    }

    // Table.
    if (trimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? "")) {
      const headers = splitTableRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? "").trim().includes("|")) {
        rows.push(splitTableRow(lines[i] ?? ""));
        i += 1;
      }
      blocks.push({ kind: "table", headers, rows });
      continue;
    }

    // Blockquote.
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith(">")) {
        quoteLines.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({ kind: "blockquote", text: quoteLines.join("\n") });
      continue;
    }

    // Unordered list.
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i] ?? "")) {
        items.push((lines[i] ?? "").replace(/^\s*[-*+]\s+/, ""));
        i += 1;
      }
      blocks.push({ kind: "bullet", items });
      continue;
    }

    // Ordered list.
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i] ?? "")) {
        items.push((lines[i] ?? "").replace(/^\s*\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push({ kind: "ordered", items });
      continue;
    }

    // Paragraph.
    const paraLines: string[] = [raw];
    i += 1;
    while (i < lines.length) {
      const next = lines[i] ?? "";
      const nextTrimmed = next.trim();
      if (
        !nextTrimmed ||
        nextTrimmed.startsWith("```") ||
        nextTrimmed.startsWith(">") ||
        /^#{1,4}\s+/.test(nextTrimmed) ||
        /^[-*+]\s+/.test(nextTrimmed) ||
        /^\d+\.\s+/.test(nextTrimmed) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(nextTrimmed) ||
        (nextTrimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? ""))
      ) {
        break;
      }
      paraLines.push(next);
      i += 1;
    }
    blocks.push({ kind: "paragraph", text: paraLines.join("\n") });
  }

  return blocks;
}

const INLINE_RE =
  /(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|`[^`]+`|\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|__[^_]+__|(?<!\*)\*[^*\n]+\*(?!\*))/g;

function InlineText({ text, className = "" }: { text: string; className?: string }) {
  const parts = text.split(INLINE_RE);
  return (
    <Text selectable className={`text-[15.5px] leading-6 text-foreground ${className}`}>
      {parts.map((part, index) => {
        if (!part) return null;
        const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
        if (linkMatch) {
          const url = linkMatch[2]!;
          return (
            <Text
              key={index}
              className="text-primary underline"
              onPress={() => void Linking.openURL(url)}
            >
              {linkMatch[1]}
            </Text>
          );
        }
        if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
          return (
            <Text key={index} className="rounded bg-muted px-1 font-mono text-[13.5px] text-foreground">
              {part.slice(1, -1)}
            </Text>
          );
        }
        if (part.startsWith("***") && part.endsWith("***") && part.length >= 6) {
          return (
            <Text key={index} className="font-semibold italic text-foreground">
              {part.slice(3, -3)}
            </Text>
          );
        }
        if (
          ((part.startsWith("**") && part.endsWith("**")) ||
            (part.startsWith("__") && part.endsWith("__"))) &&
          part.length >= 4
        ) {
          return (
            <Text key={index} className="font-semibold text-foreground">
              {part.slice(2, -2)}
            </Text>
          );
        }
        if (part.startsWith("*") && part.endsWith("*") && part.length >= 2) {
          return (
            <Text key={index} className="italic text-foreground">
              {part.slice(1, -1)}
            </Text>
          );
        }
        return part;
      })}
    </Text>
  );
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const colors = useThemeColors();
  const [copied, setCopied] = useState(false);

  const onCopy = () => {
    void copyPlainText(code).then((ok) => {
      if (!ok) return;
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <View className="my-2 overflow-hidden rounded-control border border-border bg-muted">
      <View className="flex-row items-center justify-between border-b border-border bg-secondary/70 px-3 py-1.5">
        <Text className="font-mono text-[11px] uppercase tracking-wide text-muted-foreground">
          {lang || "code"}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={copied ? "Code copied" : "Copy code"}
          className="flex-row items-center gap-1 rounded px-1.5 py-0.5 active:opacity-70"
          onPress={onCopy}
        >
          <SymbolView
            {...symbolProps(copied ? "checkmark" : "doc.on.doc", {
              android: copied ? "check" : "content_copy",
            })}
            size={12}
            tintColor={copied ? colors.primary : colors.mutedForeground}
          />
          <Text
            className={`text-[11px] font-medium ${copied ? "text-primary" : "text-muted-foreground"}`}
          >
            {copied ? "Copied" : "Copy"}
          </Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <Text selectable className="p-3 font-mono text-[13px] leading-5 text-foreground">
          {code}
        </Text>
      </ScrollView>
    </View>
  );
}

export function MarkdownMessage({ content }: { content: string }) {
  const blocks = parseBlocks(content);
  return (
    <View className="gap-2">
      {blocks.map((block, index) => {
        switch (block.kind) {
          case "heading": {
            const size =
              block.level === 1
                ? "text-[20px] leading-7 font-semibold mt-1"
                : block.level === 2
                  ? "text-[18px] leading-6 font-semibold mt-1"
                  : "text-[16px] leading-6 font-semibold mt-0.5";
            return <InlineText key={index} text={block.text} className={size} />;
          }
          case "code":
            return <CodeBlock key={index} lang={block.lang} code={block.code} />;
          case "hr":
            return <View key={index} className="my-1 h-hairline bg-border" />;
          case "blockquote":
            return (
              <View key={index} className="border-l-2 border-primary/60 pl-3">
                <InlineText text={block.text} className="text-muted-foreground" />
              </View>
            );
          case "bullet":
            return (
              <View key={index} className="gap-1 pl-1">
                {block.items.map((item, idx) => (
                  <View key={idx} className="flex-row items-start gap-2">
                    <Text className="mt-0.5 text-[15px] leading-6 text-muted-foreground">•</Text>
                    <View className="flex-1">
                      <InlineText text={item} />
                    </View>
                  </View>
                ))}
              </View>
            );
          case "ordered":
            return (
              <View key={index} className="gap-1 pl-1">
                {block.items.map((item, idx) => (
                  <View key={idx} className="flex-row items-start gap-2">
                    <Text className="min-w-[18px] text-[15px] leading-6 text-muted-foreground">
                      {idx + 1}.
                    </Text>
                    <View className="flex-1">
                      <InlineText text={item} />
                    </View>
                  </View>
                ))}
              </View>
            );
          case "table":
            return (
              <ScrollView key={index} horizontal showsHorizontalScrollIndicator={false}>
                <View className="overflow-hidden rounded-control border border-border">
                  <View className="flex-row border-b border-border bg-muted">
                    {block.headers.map((header, cIdx) => (
                      <View key={cIdx} className="min-w-[96px] px-3 py-1.5">
                        <InlineText text={header} className="text-[13px] font-semibold" />
                      </View>
                    ))}
                  </View>
                  {block.rows.map((row, rIdx) => (
                    <View
                      key={rIdx}
                      className={`flex-row ${rIdx > 0 ? "border-t border-border" : ""}`}
                    >
                      {block.headers.map((_, cIdx) => (
                        <View key={cIdx} className="min-w-[96px] px-3 py-1.5">
                          <InlineText text={row[cIdx] ?? ""} className="text-[13px]" />
                        </View>
                      ))}
                    </View>
                  ))}
                </View>
              </ScrollView>
            );
          case "paragraph":
            return <InlineText key={index} text={block.text} />;
        }
      })}
    </View>
  );
}
