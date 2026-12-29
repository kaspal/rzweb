import { Check } from '@/components/ui';
import { useStorageRefused } from '@/hooks/useStorageRefused';

const desktop = Boolean(import.meta.env.VITE_RZWEB_DESKTOP);

interface Props {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  large?: boolean;
}

export function PrivateChoice({ checked, onChange, disabled, large }: Props) {
  const refused = useStorageRefused();
  const inMemory = checked || refused;
  return (
    <Check label={`Private workspace: keep nothing when the ${desktop ? 'window' : 'tab'} closes`} checked={inMemory} disabled={disabled || refused}
      hint={(refused ? 'This browser saves nothing for this site. Files stay in memory until you close this page. Export what you want to keep.'
        : checked ? 'Files, commands and scripts stay in memory. Export to keep a copy.' : desktop ? 'Projects are saved on this computer.' : 'Projects are saved in this browser.')
        + (inMemory && large ? ' This file is read from the disk while it is open. Do not move or change it.' : '')}
      onChange={event => onChange(event.target.checked)} />
  );
}
