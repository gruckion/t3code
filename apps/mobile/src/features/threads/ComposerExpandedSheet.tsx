import { HeaderHeightContext } from "@react-navigation/elements";
import { useGT } from "gt-react-native";
import type { ReactNode } from "react";
import { Platform, View } from "react-native";
import { useSharedValue } from "react-native-reanimated";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";

import { ComposerEditor, type ComposerEditorProps } from "../../components/ComposerEditor";
import { KeyboardSheetBody } from "../../components/ui/KeyboardSheetBody";
import { PaneSheet } from "../../components/ui/PaneSheet";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { ComposerPopoverHost } from "./ComposerPopoverHost";

const DETENTS = Platform.OS === "ios" ? [1] : [0.95];

/** The composer's draft in a full-height editor, for writing a long message. */
export function ComposerExpandedSheet(props: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onMinimize: () => void;
  readonly onDismiss: () => void;
  readonly onNativeDismiss: () => void;
  readonly editor: ComposerEditorProps;
  /** Attachments and notices above the editor. */
  readonly accessory?: ReactNode;
  readonly toolbar: ReactNode;
  /** Modals presented over the sheet. */
  readonly children?: ReactNode;
}) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const popoverHeight = useSharedValue(0);
  return (
    <PaneSheet
      isOpen={props.open}
      detents={DETENTS}
      onDismiss={props.onDismiss}
      onNativeDismiss={props.onNativeDismiss}
    >
      {/* The sheet starts below the status bar, and its header sits above the body, not over it. */}
      <SafeAreaInsetsContext value={{ ...insets, top: 0 }}>
        <HeaderHeightContext value={0}>
          <SheetHeader
            presentation="inline"
            title={gt`Message`}
            onClose={props.onClose}
            actions={[
              {
                accessibilityLabel: gt`Minimize message`,
                icon: "arrow.down.right.and.arrow.up.left",
                onPress: props.onMinimize,
              },
            ]}
          />
          <View className="flex-1">
            {/* The thread screen's popover host sits under this sheet. */}
            <ComposerPopoverHost hidden={false} popoverHeight={popoverHeight}>
              <KeyboardSheetBody toolbar={props.toolbar}>
                {props.accessory}
                <ComposerEditor {...props.editor} />
              </KeyboardSheetBody>
            </ComposerPopoverHost>
          </View>
          {props.children}
        </HeaderHeightContext>
      </SafeAreaInsetsContext>
    </PaneSheet>
  );
}
