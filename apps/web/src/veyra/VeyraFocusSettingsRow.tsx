/* oxlint-disable t3code/no-untranslated-copy -- local rebase-friendly integration kept out of upstream locale catalogs */
import { Switch } from "../components/ui/switch";
import { SettingsRow } from "../components/settings/settingsLayout";
import { setVeyraFocusSyncEnabled, useVeyraFocusSyncEnabled } from "./veyraFocusClient";

export function VeyraFocusSettingsRow() {
  const enabled = useVeyraFocusSyncEnabled();

  return (
    <SettingsRow
      id="veyra-focus-mode"
      title="Veyra Focus Mode"
      description="Automatically filter the sidebar to the active Veyra focus project on 127.0.0.1:4173."
      devicePreference
      control={
        <Switch
          checked={enabled}
          onCheckedChange={(checked) => setVeyraFocusSyncEnabled(Boolean(checked))}
          aria-label="Veyra Focus Mode"
        />
      }
    />
  );
}
