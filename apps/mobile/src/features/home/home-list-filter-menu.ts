import type { HomeProjectScope } from "@t3tools/client-runtime/state/home-project-scopes";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { orderPinnedEnvironmentsFirst } from "@t3tools/client-runtime/state/presentation";
import {
  countThreadsByProject,
  sumProjectThreadCounts,
  type ProjectThreadCounts,
} from "@t3tools/client-runtime/state/thread-list";
import type { EnvironmentId } from "@t3tools/contracts";
import * as Arr from "effect/Array";
import * as Order from "effect/Order";

import { msg } from "gt-react-native";

import type { AppBarMenuItem } from "../../components/ui/AppBar.types";
import { m, type MessageResolver } from "../../i18n/messages";
import type { WorkspaceEnvironment } from "../../state/workspaceModel";

export interface HomeListFilterMenuEnvironment {
  readonly environmentId: EnvironmentId;
  readonly label: string;
}

export function homeListFilterEnvironments(environments: ReadonlyArray<WorkspaceEnvironment>) {
  return orderPinnedEnvironmentsFirst(
    Arr.sort(
      environments
        .filter((environment) => environment.isEnabled)
        .map((environment) => ({
          environmentId: environment.environmentId,
          label: environment.environmentLabel,
          connectionState: environment.connectionState,
          isPinned: environment.isPinned,
        })),
      Order.mapInput(Order.String, (environment: { readonly label: string }) => environment.label),
    ),
    (environment) => environment.isPinned,
  );
}

export interface HomeListFilterMenuProject {
  readonly key: string;
  readonly label: string;
  readonly counts: ProjectThreadCounts;
}

export function homeListFilterProjects(input: {
  readonly scopes: ReadonlyArray<HomeProjectScope>;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly now: string;
}): { readonly projects: HomeListFilterMenuProject[]; readonly allCounts: ProjectThreadCounts } {
  const counts = countThreadsByProject(input);
  return {
    projects: input.scopes.map((scope) => ({
      key: scope.key,
      label: scope.title,
      counts: sumProjectThreadCounts(
        counts,
        scope.projectRefs.map((ref) => `${ref.environmentId}:${ref.projectId}`),
      ),
    })),
    allCounts: sumProjectThreadCounts(counts, null),
  };
}

export function projectThreadCountsLabel(
  counts: ProjectThreadCounts,
  resolve: MessageResolver = m,
): string | null {
  if (counts.working + counts.unsettled === 0) return null;
  return resolve(
    msg`${{ working: counts.working }} working, ${{ unsettled: counts.unsettled }} unsettled`,
  );
}

export function buildHomeListFilterMenuItems(
  props: {
    readonly environments: ReadonlyArray<HomeListFilterMenuEnvironment>;
    readonly projects: ReadonlyArray<HomeListFilterMenuProject>;
    readonly allProjectCounts: ProjectThreadCounts;
    readonly selectedEnvironmentId: EnvironmentId | null;
    readonly selectedProjectKey: string | null;
    readonly onEnvironmentChange: (environmentId: EnvironmentId | null) => void;
    readonly onProjectChange: (projectKey: string | null) => void;
    readonly onSelectThreads?: () => void;
  },
  resolve: MessageResolver = m,
): AppBarMenuItem[] {
  const items: AppBarMenuItem[] = [
    ...(props.onSelectThreads
      ? [
          {
            id: "select-threads",
            title: resolve(msg("Select threads")),
            icon: "checkmark.circle",
            onPress: props.onSelectThreads,
          },
        ]
      : []),
    {
      id: "environment",
      title: resolve(msg({ context: "filter menu heading" })`Environment`),
      items: [
        {
          id: "all-environments",
          title: resolve(msg("All environments")),
          subtitle: resolve(msg("Show threads from every environment")),
          selected: props.selectedEnvironmentId === null,
          onPress: () => props.onEnvironmentChange(null),
        },
        ...props.environments.map((environment) => ({
          id: `environment:${environment.environmentId}`,
          title: environment.label,
          selected: props.selectedEnvironmentId === environment.environmentId,
          onPress: () => props.onEnvironmentChange(environment.environmentId),
        })),
      ],
    },
  ];

  if (props.projects.length > 0) {
    items.push({
      id: "project",
      title: resolve(msg({ context: "filter menu heading" })`Project`),
      items: [
        {
          id: "project:all",
          title: resolve(msg("All projects")),
          subtitle:
            projectThreadCountsLabel(props.allProjectCounts, resolve) ??
            resolve(msg("Show threads from every project")),
          selected: props.selectedProjectKey === null,
          onPress: () => props.onProjectChange(null),
        },
        ...props.projects.map((project) => {
          const countsLabel = projectThreadCountsLabel(project.counts, resolve);
          return {
            id: `project:${project.key}`,
            title: project.label,
            ...(countsLabel === null ? {} : { subtitle: countsLabel }),
            selected: props.selectedProjectKey === project.key,
            onPress: () => props.onProjectChange(project.key),
          };
        }),
      ],
    });
  }

  return items;
}
