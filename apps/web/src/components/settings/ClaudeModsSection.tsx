import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  ClaudeModEntry,
  ClaudeModOptionSchema,
  ClaudeModsList,
} from "@t3tools/contracts/claudeMods";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { T, useGT, useMessages, Var } from "gt-react";
import { useState } from "react";

import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { Switch } from "../ui/switch";
import { ManagedNotice } from "../ManagedPolicy";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import {
  changedClaudeModValues,
  claudeModDefaultText,
  claudeModOptionProblem,
  type ClaudeModOptionProblem,
} from "./ClaudeModsSection.logic";

type ClaudeModOffReason = NonNullable<ClaudeModsList["offReason"]>;

/** The mods this Claude instance's Claude Code installed: on or off, their options, and installs. */
export function ClaudeModsSection({
  environmentId,
  instanceId,
  readOnly,
}: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly readOnly: boolean;
}) {
  const gt = useGT();
  const query = useEnvironmentQuery(
    serverEnvironment.claudeMods({ environmentId, input: { instanceId } }),
    useMessages(),
  );
  const setEnabled = useAtomCommand(serverEnvironment.setClaudeModEnabled);
  const [editing, setEditing] = useState<ClaudeModEntry | null>(null);
  // The CLI takes seconds, so a switch shows its new state until a newer list arrives.
  const [toggling, setToggling] = useState<
    Readonly<Record<string, { readonly enabled: boolean; readonly listedAt: number }>>
  >({});
  const offReasons: Record<ClaudeModOffReason, string> = {
    disableAllHooks: gt`Mods are off: your Claude settings set disableAllHooks.`,
    bare: gt`Mods are off: the launch arguments start Claude with --bare.`,
  };

  const toggle = async (mod: ClaudeModEntry, enabled: boolean) => {
    setToggling((current) => ({
      ...current,
      [mod.id]: { enabled, listedAt: query.dataUpdatedAt },
    }));
    await setEnabled({ environmentId, input: { instanceId, pluginId: mod.id, enabled } });
    query.refresh();
  };

  return (
    <SettingsSection
      id={`provider-instance-${instanceId}-mods`}
      title={gt`Mods`}
      headerAction={query.isPending ? <Spinner size="sm" tone="muted" /> : undefined}
    >
      {query.data?.offReason === undefined ? null : (
        <ManagedNotice>{offReasons[query.data.offReason]}</ManagedNotice>
      )}
      {query.data === null ? (
        <SettingsRow
          title={query.error ?? <T>Reading Claude's plugins…</T>}
          role="status"
          aria-live="polite"
        />
      ) : query.data.mods.length === 0 ? (
        <SettingsRow title={<T>No mods installed</T>} />
      ) : (
        query.data.mods.map((mod) => {
          const pending = toggling[mod.id];
          const isToggling = pending !== undefined && query.dataUpdatedAt <= pending.listedAt;
          return (
            <SettingsRow
              key={mod.id}
              title={
                <span className="inline-flex items-center gap-2">
                  {mod.name}
                  {mod.version === undefined ? null : (
                    <Badge variant="outline" size="sm">
                      {mod.version}
                    </Badge>
                  )}
                </span>
              }
              description={mod.description}
              control={
                <span className="inline-flex items-center gap-2">
                  {mod.config === undefined ? null : (
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={readOnly}
                      onClick={() => setEditing(mod)}
                    >
                      <T>Options</T>
                    </Button>
                  )}
                  <Switch
                    checked={isToggling ? pending.enabled : mod.enabled}
                    disabled={readOnly || isToggling}
                    aria-label={gt`Turn on ${{ name: mod.name }}`}
                    onCheckedChange={(checked) => void toggle(mod, Boolean(checked))}
                  />
                </span>
              }
            />
          );
        })
      )}
      {readOnly ? null : (
        <ClaudeModInstallRows
          environmentId={environmentId}
          instanceId={instanceId}
          onDone={query.refresh}
        />
      )}
      {editing?.config === undefined ? null : (
        <ClaudeModOptionsDialog
          environmentId={environmentId}
          instanceId={instanceId}
          mod={editing}
          config={editing.config}
          onClose={(saved) => {
            setEditing(null);
            if (saved) query.refresh();
          }}
        />
      )}
    </SettingsSection>
  );
}

function ClaudeModInstallRows({
  environmentId,
  instanceId,
  onDone,
}: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly onDone: () => void;
}) {
  const gt = useGT();
  const install = useAtomCommand(serverEnvironment.installClaudeMod);
  const addMarketplace = useAtomCommand(serverEnvironment.addClaudeModMarketplace);
  const [plugin, setPlugin] = useState("");
  const [source, setSource] = useState("");
  const [running, setRunning] = useState<"install" | "marketplace" | null>(null);

  const run = async (kind: "install" | "marketplace") => {
    setRunning(kind);
    const result =
      kind === "install"
        ? await install({ environmentId, input: { instanceId, plugin: plugin.trim() } })
        : await addMarketplace({ environmentId, input: { instanceId, source: source.trim() } });
    setRunning(null);
    if (result._tag !== "Success") return;
    if (kind === "install") setPlugin("");
    else setSource("");
    onDone();
  };

  return (
    <>
      <SettingsRow
        title={<T>Add marketplace</T>}
        control={
          <span className="flex items-center gap-2">
            <Input
              size="sm"
              className="w-56"
              value={source}
              placeholder="owner/repo"
              aria-label={gt`Marketplace source`}
              onChange={(event) => setSource(event.target.value)}
            />
            <Button
              size="xs"
              variant="outline"
              disabled={source.trim().length === 0 || running !== null}
              onClick={() => void run("marketplace")}
            >
              {running === "marketplace" ? <Spinner size="sm" /> : <T>Add</T>}
            </Button>
          </span>
        }
      />
      <SettingsRow
        title={<T>Install plugin</T>}
        control={
          <span className="flex items-center gap-2">
            <Input
              size="sm"
              className="w-56"
              value={plugin}
              placeholder="name@marketplace"
              aria-label={gt`Plugin to install`}
              onChange={(event) => setPlugin(event.target.value)}
            />
            <Button
              size="xs"
              variant="outline"
              disabled={plugin.trim().length === 0 || running !== null}
              onClick={() => void run("install")}
            >
              {running === "install" ? <Spinner size="sm" /> : <T>Install</T>}
            </Button>
          </span>
        }
      />
    </>
  );
}

function ClaudeModOptionsDialog({
  environmentId,
  instanceId,
  mod,
  config,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly mod: ClaudeModEntry;
  readonly config: NonNullable<ClaudeModEntry["config"]>;
  readonly onClose: (saved: boolean) => void;
}) {
  const gt = useGT();
  const configure = useAtomCommand(serverEnvironment.configureClaudeMod);
  // Sensitive values never come back from secure storage, so their fields start empty.
  const [drafts, setDrafts] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(config.schema).map(([key, field]) => {
        const current = config.inputs[key];
        return [key, field.sensitive === true || current === undefined ? "" : current];
      }),
    ),
  );
  const [saving, setSaving] = useState(false);
  const problemText = (problem: ClaudeModOptionProblem) =>
    problem.kind === "required"
      ? gt`Required`
      : problem.kind === "number"
        ? gt`Enter a number`
        : problem.kind === "min"
          ? gt`At least ${{ min: problem.min }}`
          : gt`At most ${{ max: problem.max }}`;
  const problems = Object.entries(config.schema).flatMap(([key, field]) => {
    const draft = drafts[key];
    // A sensitive field left empty keeps its stored value.
    if (draft === undefined || (field.sensitive === true && draft.length === 0)) return [];
    const problem = claudeModOptionProblem(field, draft);
    if (problem === null) return [];
    const entry: readonly [string, ClaudeModOptionProblem] = [key, problem];
    return [entry];
  });
  const problemByKey = new Map(problems);

  const save = async () => {
    setSaving(true);
    const result = await configure({
      environmentId,
      input: { instanceId, pluginId: mod.id, values: changedClaudeModValues(config, drafts) },
    });
    setSaving(false);
    if (result._tag === "Success") onClose(true);
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose(false))}>
      <DialogPopup className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            <T>
              Options for <Var>{mod.name}</Var>
            </T>
          </DialogTitle>
          {mod.description === undefined ? null : (
            <DialogDescription>{mod.description}</DialogDescription>
          )}
        </DialogHeader>
        <DialogPanel>
          <div className="flex flex-col gap-4">
            {Object.entries(config.schema).map(([key, field]) => {
              const draft = drafts[key];
              if (draft === undefined) return null;
              const problem = problemByKey.get(key);
              return (
                <div key={key} className="space-y-1.5">
                  <Label htmlFor={`claude-mod-option-${key}`}>{field.title ?? key}</Label>
                  <ClaudeModOptionInput
                    id={`claude-mod-option-${key}`}
                    field={field}
                    value={draft}
                    stored={config.configured.includes(key)}
                    onChange={(value) => setDrafts((current) => ({ ...current, [key]: value }))}
                  />
                  {problem === undefined ? (
                    field.description === undefined ? null : (
                      <p className="text-xs text-muted-foreground">{field.description}</p>
                    )
                  ) : (
                    <p className="text-xs text-destructive">{problemText(problem)}</p>
                  )}
                </div>
              );
            })}
          </div>
        </DialogPanel>
        <DialogFooter variant="bare">
          <Button variant="outline" onClick={() => onClose(false)}>
            <T>Cancel</T>
          </Button>
          <Button disabled={saving || problems.length > 0} onClick={() => void save()}>
            {saving ? <Spinner size="sm" /> : <T>Save</T>}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

function ClaudeModOptionInput({
  id,
  field,
  value,
  stored,
  onChange,
}: {
  readonly id: string;
  readonly field: ClaudeModOptionSchema;
  readonly value: string;
  readonly stored: boolean;
  readonly onChange: (value: string) => void;
}) {
  const gt = useGT();
  if (field.type === "boolean") {
    return (
      <Switch
        id={id}
        checked={value === "true"}
        onCheckedChange={(checked) => onChange(checked ? "true" : "false")}
      />
    );
  }
  if (field.options !== undefined && field.options.length > 0) {
    return (
      <Select
        value={value}
        onValueChange={(next) => {
          if (typeof next === "string") onChange(next);
        }}
      >
        <SelectTrigger id={id} size="sm">
          <SelectValue>{value}</SelectValue>
        </SelectTrigger>
        <SelectPopup align="start" alignItemWithTrigger={false}>
          {field.options.map((option) => (
            <SelectItem key={option} value={option}>
              {option}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    );
  }
  return (
    <Input
      id={id}
      size="sm"
      value={value}
      type={field.sensitive === true ? "password" : field.type === "number" ? "number" : "text"}
      autoComplete="off"
      placeholder={
        field.sensitive === true && stored
          ? gt`Saved. Type to replace it.`
          : claudeModDefaultText(field)
      }
      {...(field.min === undefined ? {} : { min: field.min })}
      {...(field.max === undefined ? {} : { max: field.max })}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}
