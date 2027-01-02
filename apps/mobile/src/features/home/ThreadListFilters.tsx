import { useGT, useMessages } from "gt-react-native";
import { Pressable, ScrollView, View } from "react-native";
import { SymbolView } from "../../components/ui/AppSymbol";
import { Chip } from "../../components/ui/Chip";
import { Menu } from "../../components/ui/Menu";
import {
  findAppBarMenuItem,
  menuActionsFromAppBarItems,
} from "../../components/ui/menuActionItems";
import { ListFilterMenu } from "../layout/workspace/ListFilterMenu";
import type { ThreadListDisplayMenuItem } from "../threads/thread-list-display";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProjectThreadCounts } from "@t3tools/client-runtime/state/thread-list";
import {
  projectFilterSubtitle,
  projectThreadCountsLabel,
  type HomeListFilterMenuEnvironment,
  type HomeListFilterMenuProject,
} from "./home-list-filter-menu";

export function ThreadListFilters(props: {
  readonly environments: ReadonlyArray<HomeListFilterMenuEnvironment>;
  readonly projects: ReadonlyArray<HomeListFilterMenuProject>;
  readonly allCounts: ProjectThreadCounts;
  readonly selectedEnvironmentId: EnvironmentId | null;
  readonly selectedProjectKey: string | null;
  readonly onEnvironmentChange: (environmentId: EnvironmentId | null) => void;
  readonly onProjectChange: (projectKey: string | null) => void;
  readonly selectionActive?: boolean;
  readonly onToggleSelectionMode?: () => void;
  /** The list's Display options, behind a ⋯ button. */
  readonly displayMenuItem?: ThreadListDisplayMenuItem;
  /** List padding the scroller bleeds through so pills start where row content does. */
  readonly gutter: number;
}) {
  const gt = useGT();
  const messages = useMessages();
  const countsSubtitle = (counts: ProjectThreadCounts) => {
    const label = projectThreadCountsLabel(counts, messages);
    return label === null ? {} : { subtitle: label };
  };
  const projectSubtitle = (project: HomeListFilterMenuProject) => {
    const label = projectFilterSubtitle(project, messages);
    return label === null ? {} : { subtitle: label };
  };
  const { themeAppearance } = useAppearancePreferences();
  const { displayMenuItem } = props;
  const selectedEnvironment = props.environments.find(
    (environment) => environment.environmentId === props.selectedEnvironmentId,
  );
  const selectedProject = props.projects.find(
    (project) => project.key === props.selectedProjectKey,
  );
  return (
    <View className="flex-row items-start" style={{ marginHorizontal: -props.gutter }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="min-w-0 flex-1"
        contentContainerStyle={{
          paddingLeft: 20,
          paddingRight: 8,
          paddingTop: 2,
          paddingBottom: 10,
          gap: 8,
        }}
      >
        <ListFilterMenu
          label={selectedEnvironment?.label ?? gt`All environments`}
          selectionIcon={selectedEnvironment?.icon}
          accessibilityLabel={gt`Filter threads by environment`}
          active={selectedEnvironment !== undefined}
          actions={[
            {
              id: "all",
              title: gt`All environments`,
              state: props.selectedEnvironmentId === null ? "on" : "off",
            },
            ...props.environments.map((environment) => ({
              id: JSON.stringify(environment.environmentId),
              title: environment.label,
              image: environment.icon,
              state:
                environment.environmentId === props.selectedEnvironmentId
                  ? ("on" as const)
                  : ("off" as const),
            })),
          ]}
          onSelect={(id) => {
            if (id === "all") props.onEnvironmentChange(null);
            else {
              const environment = props.environments.find(
                (candidate) => JSON.stringify(candidate.environmentId) === id,
              );
              if (environment) props.onEnvironmentChange(environment.environmentId);
            }
          }}
        />
        <ListFilterMenu
          label={selectedProject?.label ?? gt`All projects`}
          accessibilityLabel={gt`Filter threads by project`}
          active={selectedProject !== undefined}
          actions={[
            {
              id: "all",
              title: gt`All projects`,
              ...countsSubtitle(props.allCounts),
              state: props.selectedProjectKey === null ? "on" : "off",
            },
            ...props.projects.map((project) => ({
              id: JSON.stringify(project.key),
              title: project.label,
              ...projectSubtitle(project),
              state: project.key === props.selectedProjectKey ? ("on" as const) : ("off" as const),
            })),
          ]}
          onSelect={(id) => {
            if (id === "all") props.onProjectChange(null);
            else {
              const project = props.projects.find(
                (candidate) => JSON.stringify(candidate.key) === id,
              );
              if (project) props.onProjectChange(project.key);
            }
          }}
        />
        {props.selectedEnvironmentId !== null || props.selectedProjectKey !== null ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt`Reset thread filters`}
            className="h-8 w-8 items-center justify-center"
            onPress={() => {
              props.onEnvironmentChange(null);
              props.onProjectChange(null);
            }}
          >
            <SymbolView name="xmark.circle.fill" size={18} tintColorClassName="accent-icon-muted" />
          </Pressable>
        ) : null}
        {props.onToggleSelectionMode ? (
          <Chip
            label={gt({ context: "verb, enters multi-select mode for threads" })`Select`}
            accessibilityLabel={props.selectionActive ? gt`Cancel selection` : gt`Select threads`}
            icon="checkmark.circle"
            selected={props.selectionActive}
            glass
            colorScheme={themeAppearance}
            onPress={props.onToggleSelectionMode}
          />
        ) : null}
      </ScrollView>
      {displayMenuItem ? (
        <Menu
          title={displayMenuItem.title}
          actions={menuActionsFromAppBarItems(displayMenuItem.items)}
          onPressAction={({ nativeEvent }) =>
            findAppBarMenuItem(displayMenuItem.items, nativeEvent.event)?.onPress()
          }
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt`Thread list display options`}
            className="mr-3 min-h-11 w-11 items-center justify-center"
          >
            <SymbolView name="ellipsis.circle" size={20} tintColorClassName="accent-icon-muted" />
          </Pressable>
        </Menu>
      ) : null}
    </View>
  );
}
