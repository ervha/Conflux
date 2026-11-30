import { NativeSelect } from '@/components/ui/native-select';
import { isValidThemePreference, type ThemePreference } from '@/data/localUserPreferences';

const themeLabels = {
  light: 'ライト',
  dark: 'ダーク',
  system: '端末に合わせる',
} satisfies Record<ThemePreference, string>;

export function ThemeSelect({ value, onChange, className }: {
  value: ThemePreference;
  onChange: (value: ThemePreference) => void;
  className: string;
}) {
  return (
    <NativeSelect
      aria-label="外観テーマ"
      className={className}
      value={value}
      onChange={(event) => {
        const next = event.currentTarget.value;
        if (isValidThemePreference(next)) onChange(next);
      }}
    >
      {Object.entries(themeLabels).map(([theme, label]) => (
        <option key={theme} value={theme}>{label}</option>
      ))}
    </NativeSelect>
  );
}
