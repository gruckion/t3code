import { projectPanelPath } from "@t3tools/client-runtime/project-entry-path";
import { Button } from "../../components/ui/Button";
import { QuestionAttachments } from "./QuestionAttachments";
import type { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadUserInputQuestion } from "@t3tools/client-runtime/state/thread-requests";
import {
  markdownFieldsDirection,
  markdownProseDirection,
  textDirection,
  type TextDirection,
} from "@t3tools/shared/textDirection";
import { useNavigation } from "@react-navigation/native";
import { T, useGT, plural, part } from "gt-react-native";
import { useRef, type ReactNode, type ComponentProps } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  View,
  Text as NativeText,
  type LayoutChangeEvent,
  type ViewInstance,
  type ScrollViewInstance,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  type DerivedValue,
  type SharedValue,
} from "react-native-reanimated";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Chip } from "../../components/ui/Chip";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { ControlPill } from "../../components/ui/ControlPill";
import { ListSection } from "../../components/ui/ListSection";
import { cn } from "../../lib/cn";
import { resolveMarkdownLinkPresentation } from "../../lib/markdownLinks";
import { ReadAloudMarkdownText, READ_ALOUD_TINT } from "../read-aloud/ReadAloudMarkdownText";
import { readAloudHighlightIn } from "@t3tools/client-runtime/read-aloud";
import { readAloudFollowDelta, type ReadAloudSpan } from "../read-aloud/readAloudFollow";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { SelectableMarkdownText } from "../../native/SelectableMarkdownText";
import type { SelectableMarkdownTextProps } from "../../native/SelectableMarkdownText.types";
import { useOpenPullRequest } from "../../native/useOpenPullRequest";
import { useMarkdownPreviewStyles } from "../files/FileMarkdownPreview";
import {
  fileRoutePathSegments,
  resolveFileLinkPath,
  resolveWorkspaceRelativeFilePath,
} from "../files/filePath";
import { appAtomRegistry } from "../../state/atom-registry";
import { useLiveThreadLinkLabels } from "./useLiveThreadLinkLabels";
import { useAtomValue } from "@effect/atom-react";
import { ReadAloudButton, useReadAloudHighlight } from "../read-aloud/ReadAloudButton";
import { serverEnvironment } from "../../state/server";
import {
  isPendingUserInputOptionSelected,
  questionReadAloud,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import type { PendingUserInput } from "@t3tools/client-runtime/work-log/thread-feed";
import { deriveQuestionTextMaxHeight } from "./pendingUserInputLayout";

interface PendingUserInputBodyProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly workspaceRoot: string | null;
  readonly canOperateThread: boolean;
  readonly pendingUserInput: PendingUserInput;
  /** The most room the card around the questions may take. */
  readonly maxHeight: DerivedValue<number>;
  readonly onInputFocusChange?: (focused: boolean) => void;
  readonly drafts: Record<string, PendingUserInputDraftAnswer>;
  readonly answers: Record<string, string | ReadonlyArray<string>> | null;
  readonly respondingUserInputId: RuntimeRequestId | null;
  readonly onSelectOption: (
    requestId: RuntimeRequestId,
    question: ThreadUserInputQuestion,
    value: string,
  ) => void;
  readonly onChangeCustomAnswer: (
    requestId: RuntimeRequestId,
    questionId: string,
    customAnswer: string,
  ) => void;
  readonly onSubmit: () => Promise<unknown>;
  /** What to do about a question nobody can answer any more. */
  readonly staleNote?: string;
  /** False where a header above the questions already says whose they are. */
  readonly showHeaders?: boolean;
  /** Absent where a header above the questions already offers it. */
  readonly onDismiss?: () => Promise<unknown>;
}

export interface PendingUserInputCardProps extends PendingUserInputBodyProps {
  readonly collapsed: boolean;
  readonly onToggleCollapsed: () => void;
  readonly onStopThread?: () => void;
  readonly cardProgress: SharedValue<number>;
  readonly cardCoverage: SharedValue<number>;
  readonly onLayout?: (event: LayoutChangeEvent) => void;
}

function proseDirectionStyle(text: string, setDirection: TextDirection | undefined) {
  const direction = textDirection(text);
  return {
    ...(direction ? { direction, writingDirection: direction } : null),
    textAlign: (direction === "rtl") === (setDirection === "rtl") ? "left" : "right",
  } as const;
}

// A question and its answers scroll independently of the transcript behind the card.
function useQuestionScroll() {
  const ref = useRef<ScrollViewInstance>(null);
  const offset = useRef(0);
  const dragged = useRef<number | null>(null);
  return {
    scrollProps: {
      ref,
      scrollEventThrottle: 16,
      onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        offset.current = event.nativeEvent.contentOffset.y;
      },
      onScrollBeginDrag: () => {
        dragged.current = Date.now();
      },
    },
    follow(target: ReadAloudSpan) {
      ref.current?.measureInWindow((_x, top, _width, height) => {
        const next = readAloudFollowDelta({
          target,
          view: { top, height },
          userScrolledAt: dragged.current,
          now: Date.now(),
        });
        if (!next.resumed) return;
        dragged.current = null;
        if (Math.abs(next.delta) >= 1)
          ref.current?.scrollTo({ y: Math.max(0, offset.current + next.delta), animated: true });
      });
    },
  };
}

function AnswerText({
  id,
  start,
  children,
  follow,
  ...props
}: ComponentProps<typeof Text> & {
  id: string;
  start: number | undefined;
  children: string;
  follow: (target: ReadAloudSpan) => void;
}) {
  const row = useRef<ViewInstance>(null);
  const current = useReadAloudHighlight(id, start, children.length);
  const { themeAppearance } = useAppearancePreferences();
  const active = start === undefined ? null : readAloudHighlightIn(current, start, children.length);
  const tint = READ_ALOUD_TINT[themeAppearance === "dark" ? "dark" : "light"];
  if (!active) return <Text {...props}>{children}</Text>;
  const { block, word } = active;
  return (
    <View
      collapsable={false}
      ref={row}
      onLayout={() => {
        row.current?.measureInWindow((_x, top, _width, height) => follow({ top, height }));
      }}
    >
      <Text {...props}>
        {children.slice(0, block.start)}
        <NativeText style={{ backgroundColor: tint.block }}>
          {children.slice(block.start, word.start)}
          <NativeText style={{ backgroundColor: tint.word }}>
            {children.slice(word.start, word.end)}
          </NativeText>
          {children.slice(word.end, block.end)}
        </NativeText>
        {children.slice(block.end)}
      </Text>
    </View>
  );
}

export function QuestionText(props: {
  /** Absent where nothing reads the text aloud. */
  readonly readAloud?: {
    readonly id: string;
    readonly offset: number;
    readonly follow: (target: ReadAloudSpan) => void;
  };
  readonly markdown: string;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly workspaceRoot: string | null;
  readonly setDirection: TextDirection | undefined;
  readonly preserveSoftBreaks?: boolean;
}) {
  const styles = useMarkdownPreviewStyles();
  const markdown = useLiveThreadLinkLabels(props.markdown, props.environmentId);
  const navigation = useNavigation();
  const openPullRequest = useOpenPullRequest();
  const openLink = (href: string) => {
    const link = resolveMarkdownLinkPresentation(href);
    if (link.kind !== "file") {
      void openPullRequest(href);
      return;
    }
    const path = resolveFileLinkPath(
      props.workspaceRoot,
      link.path,
      appAtomRegistry.get(serverEnvironment.configValueAtom(props.environmentId))?.homeDirectory,
    );
    if (path === null) return;
    navigation.navigate("ThreadFile", {
      environmentId: String(props.environmentId),
      threadId: String(props.threadId),
      path: fileRoutePathSegments(
        projectPanelPath(resolveWorkspaceRelativeFilePath(props.workspaceRoot, path) ?? path),
      ),
      ...(link.line ? { line: String(link.line) } : {}),
    });
  };
  const textProps = {
    markdown,
    textStyle: styles.nativeTextStyle,
    writingDirection: markdownProseDirection(markdown),
    // Android's renderer aligns relative to each paragraph's direction.
    textAlign:
      Platform.OS === "android" ? undefined : props.setDirection === "rtl" ? "right" : "left",
    onLinkPress: openLink,
    preserveSoftBreaks: props.preserveSoftBreaks,
  } satisfies SelectableMarkdownTextProps;
  const { readAloud } = props;
  if (!readAloud) return <SelectableMarkdownText {...textProps} />;
  return (
    <ReadAloudMarkdownText
      {...textProps}
      readAloud={{
        id: readAloud.id,
        markdown: props.markdown,
        readable: false,
        offset: readAloud.offset,
        onFollow: readAloud.follow,
      }}
    />
  );
}

function QuestionLayout(props: {
  readonly renderText: (follow: (target: ReadAloudSpan) => void) => ReactNode;
  readonly cardMaxHeight: DerivedValue<number>;
  readonly footerHeight: SharedValue<number>;
  readonly hasNext: boolean;
  readonly children: ReactNode;
}) {
  const { cardMaxHeight, footerHeight, hasNext } = props;
  const scroll = useQuestionScroll();
  const answersHeight = useSharedValue(0);
  const textStyle = useAnimatedStyle(() => ({
    maxHeight: deriveQuestionTextMaxHeight({
      cardMaxHeight: cardMaxHeight.value,
      footerHeight: footerHeight.value,
      answersHeight: answersHeight.value,
      hasNext,
    }),
  }));
  return (
    <View className="gap-2 pt-1">
      <Animated.ScrollView
        {...scroll.scrollProps}
        bounces={false}
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
        style={[{ flexGrow: 0 }, textStyle]}
      >
        {props.renderText(scroll.follow)}
      </Animated.ScrollView>
      <View
        className="gap-2"
        onLayout={(event) => answersHeight.set(event.nativeEvent.layout.height)}
      >
        {props.children}
      </View>
    </View>
  );
}

/** The questions with their options and answer boxes, and the buttons that send or dismiss them. */
export function PendingUserInputBody(
  props: PendingUserInputBodyProps & {
    readonly leading?: ReactNode;
    readonly trailing?: ReactNode;
  },
) {
  const gt = useGT();
  const footerHeight = useSharedValue(0);
  const canRespond = props.pendingUserInput.responseCapability !== "not_resumable";
  const isResponding = props.respondingUserInputId === props.pendingUserInput.requestId;
  const responseDisabled = !canRespond || isResponding;
  const windowsDrivePaths = useAtomValue(
    serverEnvironment.configValueAtom(props.environmentId),
    (config) => config?.environment.capabilities.windowsDrivePaths,
  );
  const setDirection = markdownFieldsDirection(
    props.pendingUserInput.questions.flatMap((question) => [
      question.header,
      question.question,
      ...question.options.flatMap((option) => [option.label, option.description ?? ""]),
    ]),
  );
  const cardScroll = useQuestionScroll();
  return (
    <>
      <ScrollView
        {...cardScroll.scrollProps}
        bounces={false}
        className="min-h-0"
        contentContainerClassName="gap-2.5 pb-1"
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
        showsVerticalScrollIndicator
        style={{ flexShrink: 1 }}
      >
        {!canRespond ? (
          <Text className="font-sans text-sm leading-5 text-foreground-muted">
            {props.staleNote ??
              gt`The provider process for this request is no longer available. Interrupt or restart the run to continue.`}
          </Text>
        ) : null}
        {props.pendingUserInput.questions.map((question, index) => {
          const draft = props.drafts[question.id];
          const speech = questionReadAloud(
            props.environmentId,
            props.threadId,
            props.pendingUserInput.requestId,
            question,
          );
          return (
            <QuestionLayout
              key={question.id}
              cardMaxHeight={props.maxHeight}
              footerHeight={footerHeight}
              hasNext={index < props.pendingUserInput.questions.length - 1}
              renderText={(follow) => (
                <View className="flex-row items-start">
                  <View className="min-w-0 flex-1">
                    <QuestionText
                      readAloud={{ id: speech.id, offset: 0, follow }}
                      markdown={question.question}
                      environmentId={props.environmentId}
                      threadId={props.threadId}
                      workspaceRoot={props.workspaceRoot}
                      setDirection={setDirection}
                      preserveSoftBreaks
                    />
                  </View>
                  <ReadAloudButton
                    id={speech.id}
                    text={speech.text}
                    buttonSize={48}
                    iconSize={17}
                    windowsDrivePaths={windowsDrivePaths}
                  />
                </View>
              )}
            >
              {props.showHeaders !== false &&
              question.header.trim() &&
              question.header.trim() !== question.question.trim() ? (
                <Text
                  textRole="footnote"
                  className="font-t3-medium text-foreground-secondary"
                  style={proseDirectionStyle(question.header, setDirection)}
                >
                  {question.header}
                </Text>
              ) : null}
              {question.multiSelect ? (
                <Text textRole="footnote" className="text-foreground-secondary">
                  <T>Select all that apply</T>
                </Text>
              ) : null}
              <ListSection>
                {question.options.map((option, index) => {
                  const range = speech.options[index];
                  const optionValue = option.value ?? option.label.trim();
                  const selected = isPendingUserInputOptionSelected(question, draft, optionValue);
                  const description =
                    option.description !== option.label ? option.description : undefined;
                  return (
                    <View
                      key={optionValue}
                      className={index > 0 ? "border-t border-border-subtle" : undefined}
                    >
                      <Pressable
                        accessibilityRole={question.multiSelect ? "checkbox" : "radio"}
                        accessibilityState={{ checked: selected, disabled: responseDisabled }}
                        disabled={responseDisabled}
                        className={cn(
                          "min-h-14 flex-row items-center gap-3 px-4 py-3 active:bg-subtle",
                          responseDisabled && "opacity-45",
                        )}
                        onPress={() =>
                          props.onSelectOption(
                            props.pendingUserInput.requestId,
                            question,
                            optionValue,
                          )
                        }
                      >
                        <View className="min-w-0 flex-1 gap-0.5">
                          <AnswerText
                            id={speech.id}
                            start={range?.label.start}
                            follow={cardScroll.follow}
                            textRole="body"
                            style={proseDirectionStyle(option.label, setDirection)}
                          >
                            {option.label}
                          </AnswerText>
                          {description ? (
                            <AnswerText
                              id={speech.id}
                              start={range?.description?.start}
                              follow={cardScroll.follow}
                              textRole="footnote"
                              className="text-foreground-secondary"
                              style={proseDirectionStyle(description, setDirection)}
                            >
                              {description}
                            </AnswerText>
                          ) : null}
                        </View>
                        <View
                          accessibilityElementsHidden
                          importantForAccessibility="no-hide-descendants"
                          className="size-6 items-center justify-center"
                        >
                          {selected ? (
                            <SymbolView
                              name="checkmark"
                              size={18}
                              tintColorClassName="accent-primary-text"
                              type="monochrome"
                              weight="semibold"
                            />
                          ) : null}
                        </View>
                      </Pressable>
                      {option.preview ? (
                        <View className="px-4 pb-3">
                          <QuestionText
                            readAloud={{
                              id: speech.id,
                              offset: range?.preview?.start ?? 0,
                              follow: cardScroll.follow,
                            }}
                            markdown={option.preview}
                            environmentId={props.environmentId}
                            threadId={props.threadId}
                            workspaceRoot={props.workspaceRoot}
                            setDirection={setDirection}
                            preserveSoftBreaks
                          />
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </ListSection>
              {question.allowCustomAnswer !== false ? (
                <QuestionAttachments
                  key={`${props.pendingUserInput.requestId}:${question.id}`}
                  environmentId={props.environmentId}
                  threadId={props.threadId}
                  requestId={props.pendingUserInput.requestId}
                  question={question}
                  questions={props.pendingUserInput.questions}
                  disabled={responseDisabled}
                  value={draft?.customAnswer ?? ""}
                  onChangeText={(value) =>
                    props.onChangeCustomAnswer(props.pendingUserInput.requestId, question.id, value)
                  }
                  onInputFocusChange={props.onInputFocusChange}
                />
              ) : null}
            </QuestionLayout>
          );
        })}
      </ScrollView>
      <View
        className="gap-2.5"
        onLayout={(event) => footerHeight.set(event.nativeEvent.layout.height)}
      >
        <View className="flex-row items-center gap-3">
          {props.leading}
          <View className="min-w-0 flex-1">
            <Button
              label={
                props.pendingUserInput.questions.length === 1
                  ? gt`Submit answer`
                  : gt`Submit answers`
              }
              fullWidth
              tone={props.answers ? "primary" : "secondary"}
              disabled={!props.canOperateThread || responseDisabled || props.answers === null}
              onPress={() => void props.onSubmit()}
            />
          </View>
          {props.trailing}
        </View>
        {props.pendingUserInput.dismissible && props.onDismiss ? (
          <Button
            label={gt`Dismiss without answering`}
            tone="text"
            disabled={isResponding}
            onPress={() => void props.onDismiss?.()}
          />
        ) : null}
        {!props.canOperateThread ? (
          <Text className="font-sans text-xs text-foreground-tertiary">
            <T>This connection cannot submit answers.</T>
          </Text>
        ) : null}
      </View>
    </>
  );
}

export function PendingUserInputCard(props: PendingUserInputCardProps) {
  const gt = useGT();
  const { colorScheme } = useControlTheme();
  const count = props.pendingUserInput.questions.length;

  const { cardCoverage, cardProgress, maxHeight } = props;
  const barHeightRef = useRef(0);
  const cardHeightRef = useRef(0);
  const cardHeight = useSharedValue(0);
  const notifyCoverage = () => {
    // The card resizes with the keyboard every frame, so easing each sample would leave the
    // feed inset and floating controls trailing it.
    cardCoverage.set(Math.max(0, cardHeightRef.current - barHeightRef.current));
  };
  const handleBarLayout = (event: LayoutChangeEvent) => {
    barHeightRef.current = event.nativeEvent.layout.height;
    notifyCoverage();
  };
  const handleCardLayout = (event: LayoutChangeEvent) => {
    cardHeightRef.current = event.nativeEvent.layout.height;
    cardHeight.set(event.nativeEvent.layout.height);
    notifyCoverage();
  };
  const cardAnimatedStyle = useAnimatedStyle(() => {
    const progress = cardProgress.value;
    const travel = Platform.OS === "android" ? cardCoverage.value : cardHeight.value;
    return {
      maxHeight: maxHeight.value,
      opacity:
        Platform.OS === "android"
          ? Math.min(1, (progress * cardHeight.value) / Math.max(1, cardHeight.value - travel))
          : 1,
      transform: [{ translateY: (1 - progress) * travel }],
    };
  });
  // Android hit-tests inside the parent; its height is also the space the card takes below the feed.
  const androidBoundsStyle = useAnimatedStyle(() => ({
    paddingTop: cardCoverage.value * cardProgress.value,
  }));
  const overlayHeightStyle = useAnimatedStyle(() => ({ height: maxHeight.value }));

  const stopButton = (compact: boolean) =>
    props.onStopThread ? (
      <ControlPill
        accessibilityLabel={gt({ context: "verb, stops the thread" })`Stop`}
        icon="stop.fill"
        iconNode={
          compact ? (
            <SymbolView name="stop.fill" size={13} tintColorClassName="accent-danger-foreground" />
          ) : undefined
        }
        variant="danger"
        className={compact ? "bg-transparent" : undefined}
        disabled={!props.canOperateThread}
        onPress={props.onStopThread}
      />
    ) : null;
  const bar = (
    <View
      onLayout={handleBarLayout}
      pointerEvents={props.collapsed ? "auto" : "none"}
      accessibilityElementsHidden={!props.collapsed}
      importantForAccessibility={props.collapsed ? "auto" : "no-hide-descendants"}
      className="flex-row items-center justify-center gap-2"
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={gt`${plural(
          { count },
          {
            one: part`Expand user input, ${{ count }} question`,
            other: part`Expand user input, ${{ count }} questions`,
          },
        )}`}
        onPress={props.onToggleCollapsed}
        className="min-h-[44px] shrink justify-center active:opacity-70"
      >
        <Chip
          glass
          colorScheme={colorScheme}
          label={gt`${plural({ count }, { one: part`${{ count }} question`, other: part`${{ count }} questions` })}`}
          trailingIcon="chevron.up"
        />
      </Pressable>
      {stopButton(true)}
    </View>
  );
  const card = (
    <Animated.View
      onLayout={handleCardLayout}
      pointerEvents={props.collapsed ? "none" : "auto"}
      accessibilityElementsHidden={props.collapsed}
      importantForAccessibility={props.collapsed ? "no-hide-descendants" : "auto"}
      className="overflow-hidden gap-2.5 rounded-[20px] border border-border bg-card-alt p-4"
      style={cardAnimatedStyle}
    >
      <PendingUserInputBody
        {...props}
        leading={
          <ControlPill
            accessibilityLabel={gt`Collapse user input`}
            icon="chevron.down"
            onPress={props.onToggleCollapsed}
          />
        }
        trailing={stopButton(false)}
      />
    </Animated.View>
  );
  return (
    <Animated.View
      className="relative"
      style={Platform.OS === "android" ? androidBoundsStyle : undefined}
      onLayout={props.onLayout}
    >
      {bar}
      <Animated.View
        pointerEvents={props.collapsed ? "none" : "box-none"}
        className="absolute inset-x-0 bottom-0 justify-end overflow-hidden"
        style={overlayHeightStyle}
      >
        {card}
      </Animated.View>
    </Animated.View>
  );
}
